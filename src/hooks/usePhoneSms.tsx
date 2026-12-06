import { createContext, useContext, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useMoneyCapture } from '@/hooks/useMoneyCapture';
import { nativeSmsAvailable, PhoneMessages } from '@/lib/capture/nativeSms';
import type { PhoneSms } from '@/lib/capture/sms';
import { SMS_SYNC_INTERVAL_MS } from '@/lib/capture/sms';
import { restoreSmsCursor, syncCarrierMessages } from '@/lib/capture/sync';
import { reconcilePendingMessages } from '@/lib/capture/pending';

type Stats = { checked: number; adverts: number; unrelated: number; queued: number; duplicates: number; skipped: number; lastRun: string | null };
const empty: Stats = { checked: 0, adverts: 0, unrelated: 0, queued: 0, duplicates: 0, skipped: 0, lastRun: null };

function usePhoneSmsController() {
  const { t } = useTranslation();
  const d = (key: string, fallback: string) => t(`capture.${key}`, { defaultValue: fallback });
  const { user } = useAuth();
  const { sources, consent, register, loadPhoneRecords, refresh } = useMoneyCapture('needs_review');
  const native = nativeSmsAvailable();
  const storeKey = `cungacash_sms_${user?.id ?? 'anon'}`;
  const [range, setRange] = useState('all');
  const [permission, setPermission] = useState('unknown');
  const [running, setRunning] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [stats, setStats] = useState<Stats>(empty);
  const [error, setError] = useState('');
  const [enabled, setEnabled] = useState(() => localStorage.getItem(`${storeKey}_enabled`) === 'true');
  const [collectionReady, setCollectionReady] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const busy = useRef(false);
  const active = useRef(false);
  const owner = useRef(user?.id);
  owner.current = user?.id;
  const cancelled = useRef(false);
  const [bulkRequested, setBulkRequested] = useState(false);
  const consented = !!sources.data?.some(s => s.kind === 'sms' && s.enabled && s.consented_at);
  const allowed = native && !!user && enabled && permission === 'granted' && consented && !sources.isError;
  const ready = allowed && collectionReady;
  active.current = native && !!user && permission === 'granted' && consented && !sources.isError;
  const registerMessage = register.mutateAsync;

  useEffect(() => {
    setEnabled(localStorage.getItem(`${storeKey}_enabled`) === 'true');
    setStats(empty); setCollectionReady(false); setPendingCount(0); setError('');
    setBulkRequested(false);
    return () => { active.current = false; cancelled.current = true; };
  }, [storeKey]);

  useEffect(() => {
    // Do not clear background evidence while the initial Android permission check is still in flight.
    if (!native || sources.isPending || permission === 'unknown') return;
    let disposed = false;
    setCollectionReady(false);
    PhoneMessages.setCollection({ enabled: allowed, owner: user?.id }).then(() => {
      if (!disposed) setCollectionReady(allowed);
    }).catch(() => { if (!disposed) setError(d('smsNativeError', 'Update the Android app to enable phone-message collection.')); });
    return () => { disposed = true; };
  }, [native, allowed, user?.id, sources.isPending, permission]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (native) PhoneMessages.checkPermissions().then(r => setPermission(r.sms)).catch(() => setPermission('denied')); }, [native]);

  const sync = useCallback(async (bulk = false) => {
    if ((!bulk && !ready) || !active.current || !user || busy.current) return;
    const currentOwner = user.id;
    const stillActive = () => active.current && !cancelled.current && owner.current === currentOwner;
    busy.current = true; cancelled.current = false; setRunning(true); setError('');
    if (bulk) setStats(empty);
    try {
      const permissions = await PhoneMessages.checkPermissions();
      setPermission(permissions.sms);
      if (permissions.sms !== 'granted') throw new Error(d('smsDenied', 'Message access was refused. Enable SMS permission for CungaCash in Android settings.'));
      const knownRecords = await loadPhoneRecords();
      const pending = collectionReady ? await PhoneMessages.readPending({ owner: user.id }) : { messages: [] };
      setPendingCount(pending.messages.length);
      const savedCursor = restoreSmsCursor(localStorage.getItem(`${storeKey}_cursor`));
      const firstPending = pending.messages.reduce((first, sms) => Math.min(first, Math.max(0, sms.receivedAt - 86400000)), savedCursor.after);
      const bulkKey = `${storeKey}_bulk_${range}`;
      const start = range === 'all' ? 0 : Date.now() - Number(range) * 86400000;
      const bulkCursor = localStorage.getItem(bulkKey);
      const cursor = bulk ? bulkCursor ? restoreSmsCursor(bulkCursor) : { after: start, afterId: '0' }
        : firstPending < savedCursor.after ? { after: firstPending, afterId: '0' } : savedCursor;
      const next = await syncCarrierMessages({
        cursor, knownRecords, maxPages: bulk ? Number.POSITIVE_INFINITY : 10,
        read: cursor => PhoneMessages.readMessages({ ...cursor, limit: 100 }),
        save: (sms, text, record) => registerMessage({ kind: 'sms', name: `SMS ${sms.sender}`.slice(0, 120), text, records: [record], quiet: true }),
        checkpoint: cursor => {
          if (bulk) localStorage.setItem(bulkKey, JSON.stringify(cursor));
          if (bulk) return;
          const current = restoreSmsCursor(localStorage.getItem(`${storeKey}_cursor`));
          if (cursor.after > current.after || cursor.after === current.after && BigInt(cursor.afterId) > BigInt(current.afterId)) {
            localStorage.setItem(`${storeKey}_cursor`, JSON.stringify(cursor));
          }
        },
        active: stillActive,
        progress: progress => { if (bulk) setStats(previous => ({ ...previous, ...progress })); },
      });
      const reconciled = await reconcilePendingMessages({ messages: pending.messages, processed: next.processed,
        save: (sms, text, record) => registerMessage({ kind: 'sms', name: `SMS ${sms.sender}`.slice(0, 120), text, records: [record], quiet: true }),
        acknowledge: sms => PhoneMessages.acknowledge({ owner: user.id, id: sms.id }),
        active: stillActive,
      });
      if (!stillActive()) return;
      if (bulk && !next.hasMore) localStorage.removeItem(bulkKey);
      setPendingCount(pending.messages.length - reconciled.acknowledged);
      next.queued += reconciled.queued;
      setStats(previous => ({ checked: (bulk ? 0 : previous.checked) + next.checked, adverts: (bulk ? 0 : previous.adverts) + next.adverts,
        unrelated: (bulk ? 0 : previous.unrelated) + next.unrelated, queued: (bulk ? 0 : previous.queued) + next.queued,
        duplicates: (bulk ? 0 : previous.duplicates) + next.duplicates, skipped: (bulk ? 0 : previous.skipped) + next.skipped, lastRun: new Date().toISOString() }));
      if (bulk) toast.success(d('smsBulkDone', 'Phone-message import completed. Payments are ready for review.'));
      else if (next.queued) toast.success(d('smsQueued', 'Payment messages saved to your review inbox.'));
    } catch (e) {
      if (stillActive()) setError(e instanceof Error ? e.message : d('error', 'Could not complete this action.'));
    } finally { busy.current = false; setRunning(false); if (active.current) void refresh(); }
  }, [ready, collectionReady, user, storeKey, range, registerMessage, loadPhoneRecords]); // eslint-disable-line react-hooks/exhaustive-deps

  const syncRef = useRef(sync);
  syncRef.current = sync;
  useEffect(() => {
    if (!ready) return;
    void syncRef.current();
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void syncRef.current(); }, SMS_SYNC_INTERVAL_MS);
    const resume = () => {
      if (document.visibilityState === 'visible') PhoneMessages.checkPermissions().then(r => {
        setPermission(r.sms);
        if (r.sms === 'granted') void syncRef.current();
      }).catch(() => setPermission('denied'));
    };
    document.addEventListener('visibilitychange', resume); window.addEventListener('online', resume);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', resume); window.removeEventListener('online', resume); };
  }, [ready]);

  const prepareAccess = async () => {
    if (!native || !user) return false;
    setPreparing(true); setError('');
    try {
      const r = await PhoneMessages.requestPermissions(); setPermission(r.sms);
      if (r.sms !== 'granted') { setError(d('smsDenied', 'Message access was refused. Enable SMS permission for CungaCash in Android settings.')); return false; }
      if (!consented) await consent.mutateAsync({ kind: 'sms', enabled: true });
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : d('error', 'Could not complete this action.')); return false; }
    finally { setPreparing(false); }
  };
  const enableAutomatic = async () => {
    if (!user || !await prepareAccess()) return;
    // New-message automation starts now, not at the start of historical imports.
    if (!localStorage.getItem(`${storeKey}_cursor`)) localStorage.setItem(`${storeKey}_cursor`, JSON.stringify({ after: Date.now(), afterId: '0' }));
    localStorage.setItem(`${storeKey}_enabled`, 'true'); setEnabled(true);
  };
  const importPhone = async () => {
    if (active.current) { void sync(true); return; }
    if (await prepareAccess()) setBulkRequested(true);
  };
  useEffect(() => {
    if (consented && permission === 'granted' && bulkRequested) {
      setBulkRequested(false); void syncRef.current(true);
    }
  }, [consented, permission, bulkRequested]);
  const importSelected = async (messages: PhoneSms[]) => {
    if (!active.current || !user || busy.current || !messages.length) return false;
    const currentOwner = user.id;
    const stillActive = () => active.current && !cancelled.current && owner.current === currentOwner;
    busy.current = true; cancelled.current = false; setRunning(true); setError(''); setStats(empty);
    try {
      const knownRecords = await loadPhoneRecords();
      const sorted = [...messages].sort((a, b) => a.receivedAt - b.receivedAt || (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
      const next = await syncCarrierMessages({
        cursor: { after: 0, afterId: '0' }, knownRecords,
        read: async () => ({ messages: sorted, cursor: { after: 0, afterId: '0' }, hasMore: false }),
        save: (sms, text, record) => registerMessage({ kind: 'sms', name: `SMS ${sms.sender}`.slice(0, 120), text, records: [record], quiet: true }),
        checkpoint: () => {}, active: stillActive,
        progress: progress => setStats(previous => ({ ...previous, ...progress })),
      });
      if (!stillActive()) return false;
      setStats({ ...next, lastRun: new Date().toISOString() });
      toast.success(d('smsBulkDone', 'Phone-message import completed. Payments are ready for review.'));
      return true;
    } catch (e) { if (stillActive()) setError(e instanceof Error ? e.message : d('error', 'Could not complete this action.')); return false; }
    finally { busy.current = false; setRunning(false); void refresh(); }
  };
  const stop = async () => {
    active.current = false; cancelled.current = true; setBulkRequested(false);
    setEnabled(false); localStorage.removeItem(`${storeKey}_enabled`);
    try { await PhoneMessages.setCollection({ enabled: false }); setPendingCount(0);  }
    catch { setError(d('error', 'Could not complete this action.')); }
  };

  return { range, setRange, permission, running, preparing, stats, error, enabled, ready, pendingCount,
    native, sources, user, consent, prepareAccess, enableAutomatic, importPhone, importSelected, stop,
    sync: () => sync(), pause: () => { cancelled.current = true; }, setError };
}
const PhoneSmsContext = createContext<ReturnType<typeof usePhoneSmsController> | null>(null);
export function PhoneSmsProvider({ children }: { children: React.ReactNode }) {
  const controller = usePhoneSmsController();
  return <PhoneSmsContext.Provider value={controller}>{children}</PhoneSmsContext.Provider>;
}
export function usePhoneSms() {
  const value = useContext(PhoneSmsContext);
  if (!value) throw new Error('Phone SMS controls need the authenticated phone provider.');
  return value;
}
