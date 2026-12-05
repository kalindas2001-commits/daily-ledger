import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Loader2, MessageSquareText, RefreshCw, ShieldCheck, Smartphone, Square } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/hooks/useAuth';
import { useMoneyCapture } from '@/hooks/useMoneyCapture';
import { nativeSmsAvailable, PhoneMessages } from '@/lib/capture/nativeSms';
import { SMS_SYNC_INTERVAL_MS } from '@/lib/capture/sms';
import { restoreSmsCursor, syncCarrierMessages } from '@/lib/capture/sync';
import { reconcilePendingMessages } from '@/lib/capture/pending';

type Stats = { checked: number; adverts: number; unrelated: number; queued: number; duplicates: number; skipped: number; lastRun: string | null };
const empty: Stats = { checked: 0, adverts: 0, unrelated: 0, queued: 0, duplicates: 0, skipped: 0, lastRun: null };

export default function PhoneSmsSync({ onImportSelected }: { onImportSelected: () => void }) {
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
  const cancelled = useRef(false);
  const bulkRequested = useRef(false);
  const consented = !!sources.data?.some(s => s.kind === 'sms' && s.enabled && s.consented_at);
  const allowed = native && !!user && enabled && permission === 'granted' && consented;
  const ready = allowed && collectionReady;
  active.current = ready;
  const registerMessage = register.mutateAsync;

  useEffect(() => {
    setEnabled(localStorage.getItem(`${storeKey}_enabled`) === 'true');
    setStats(empty); setCollectionReady(false); setPendingCount(0); setError('');
    bulkRequested.current = false;
    return () => { active.current = false; cancelled.current = true; };
  }, [storeKey]);

  useEffect(() => {
    if (!native || sources.isPending) return;
    let disposed = false;
    setCollectionReady(false);
    PhoneMessages.setCollection({ enabled: allowed, owner: user?.id }).then(() => {
      if (!disposed) setCollectionReady(allowed);
    }).catch(() => { if (!disposed) setError(d('smsNativeError', 'Update the Android app to enable phone-message collection.')); });
    return () => { disposed = true; };
  }, [native, allowed, user?.id, sources.isPending]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (native) PhoneMessages.checkPermissions().then(r => setPermission(r.sms)).catch(() => setPermission('denied')); }, [native]);

  const sync = useCallback(async (bulk = false) => {
    if (!ready || !user || busy.current) return;
    busy.current = true; cancelled.current = false; setRunning(true); setError('');
    if (bulk) setStats(empty);
    try {
      const permissions = await PhoneMessages.checkPermissions();
      setPermission(permissions.sms);
      if (permissions.sms !== 'granted') throw new Error(d('smsDenied', 'Message access was refused. Enable SMS permission for CungaCash in Android settings.'));
      const knownRecords = await loadPhoneRecords();
      const pending = await PhoneMessages.readPending({ owner: user.id });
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
          const current = restoreSmsCursor(localStorage.getItem(`${storeKey}_cursor`));
          if (cursor.after > current.after || cursor.after === current.after && BigInt(cursor.afterId) > BigInt(current.afterId)) {
            localStorage.setItem(`${storeKey}_cursor`, JSON.stringify(cursor));
          }
        },
        active: () => active.current && !cancelled.current,
        progress: progress => { if (bulk) setStats(previous => ({ ...previous, ...progress })); },
      });
      const reconciled = await reconcilePendingMessages({ messages: pending.messages, processed: next.processed,
        save: (sms, text, record) => registerMessage({ kind: 'sms', name: `SMS ${sms.sender}`.slice(0, 120), text, records: [record], quiet: true }),
        acknowledge: sms => PhoneMessages.acknowledge({ owner: user.id, id: sms.id }),
        active: () => active.current && !cancelled.current,
      });
      if (!active.current || cancelled.current) return;
      if (bulk && !next.hasMore) localStorage.removeItem(bulkKey);
      setPendingCount(pending.messages.length - reconciled.acknowledged);
      next.queued += reconciled.queued;
      setStats(previous => ({ checked: (bulk ? 0 : previous.checked) + next.checked, adverts: (bulk ? 0 : previous.adverts) + next.adverts,
        unrelated: (bulk ? 0 : previous.unrelated) + next.unrelated, queued: (bulk ? 0 : previous.queued) + next.queued,
        duplicates: (bulk ? 0 : previous.duplicates) + next.duplicates, skipped: (bulk ? 0 : previous.skipped) + next.skipped, lastRun: new Date().toISOString() }));
      if (bulk) toast.success(d('smsBulkDone', 'Phone-message import completed. Payments are ready for review.'));
      else if (next.queued) toast.success(d('smsQueued', 'Payment messages saved to your review inbox.'));
    } catch (e) {
      if (active.current && !cancelled.current) setError(e instanceof Error ? e.message : d('error', 'Could not complete this action.'));
    } finally { busy.current = false; setRunning(false); if (active.current) void refresh(); }
  }, [ready, user, storeKey, range, registerMessage, loadPhoneRecords]); // eslint-disable-line react-hooks/exhaustive-deps

  const syncRef = useRef(sync);
  syncRef.current = sync;
  useEffect(() => {
    if (!ready) return;
    const bulk = bulkRequested.current;
    bulkRequested.current = false;
    void syncRef.current(bulk);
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

  const importPhone = async () => {
    if (ready) { void sync(true); return; }
    setPreparing(true); setError('');
    try {
      const r = await PhoneMessages.requestPermissions(); setPermission(r.sms);
      if (r.sms === 'granted') {
        if (!consented) await consent.mutateAsync({ kind: 'sms', enabled: true });
        bulkRequested.current = true;
        localStorage.setItem(`${storeKey}_enabled`, 'true'); setEnabled(true);
      }
    } catch { setError(d('error', 'Could not complete this action.')); }
    finally { setPreparing(false); }
  };
  const stop = async () => {
    active.current = false; cancelled.current = true; bulkRequested.current = false;
    setEnabled(false); localStorage.removeItem(`${storeKey}_enabled`);
    try { await PhoneMessages.setCollection({ enabled: false }); setPendingCount(0); await consent.mutateAsync({ kind: 'sms', enabled: false }); }
    catch { setError(d('error', 'Could not complete this action.')); }
  };

  return <section className="space-y-4 border-y bg-card py-4 text-card-foreground">
    <div className="flex items-center gap-3"><Smartphone className="size-6 shrink-0 text-primary" /><div className="min-w-0"><h3 className="font-semibold">{d('smsTitle', 'Phone payment messages')}</h3><p className="text-sm text-muted-foreground">{d('smsIntro', 'Carrier SMS · MTN MoMo, Airtel Money and banks')}</p></div></div>
    {!native ? <div className="space-y-3"><p role="note" className="border-l-4 border-primary bg-muted p-3 text-sm">{d('smsWebOnly', 'A browser cannot access SIM/carrier SMS. Open the CungaCash Android app to import messages from this phone, or paste selected messages in Import.')}</p><Button variant="outline" className="min-h-11" onClick={onImportSelected}><MessageSquareText />{d('paste', 'Paste messages')}</Button></div> : <>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-end">
        <div className="space-y-2"><Label htmlFor="sms-range">{d('smsRange', 'Phone message history')}</Label><Select value={range} onValueChange={setRange} disabled={running || preparing}><SelectTrigger id="sms-range" className="min-h-11"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">{d('smsAllHistory', 'All messages on this phone')}</SelectItem><SelectItem value="30">{d('sms30Days', 'Last 30 days')}</SelectItem><SelectItem value="7">{d('sms7Days', 'Last 7 days')}</SelectItem></SelectContent></Select></div>
        <Button className="min-h-11 w-full whitespace-normal" onClick={importPhone} disabled={running || preparing || sources.isPending || sources.isError || consent.isPending || !user}>{running || preparing ? <Loader2 className="shrink-0 animate-spin" /> : permission === 'granted' ? <Download className="shrink-0" /> : <ShieldCheck className="shrink-0" />}{d('smsImportAll', 'Import phone messages')}</Button>
      </div>
      <p className="text-sm text-foreground">{d('smsPhoneSource', 'Source: SMS received through this phone’s SIM cards, not CungaCash accounts. Choose a financial account later when confirming a payment.')}</p>
      <p className="text-sm text-muted-foreground">{d('smsPrivacy', 'Allow access to carrier payment SMS on this phone and privately save payment evidence for review? Other conversations stay on your phone.')}</p>
      {sources.isError && <div role="alert" className="space-y-2"><p className="text-sm text-destructive">{d('permissionsError', 'Source permissions could not be loaded.')}</p><Button variant="outline" onClick={() => sources.refetch()}>{d('retry', 'Retry')}</Button></div>}
      {running && <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 border-y py-3"><p className="text-sm">{d('smsScanning', 'Reading phone messages…')} {stats.checked.toLocaleString()}</p><Button variant="outline" className="min-h-11" onClick={() => { cancelled.current = true; }}><Square className="size-4" />{d('smsPause', 'Pause import')}</Button></div>}
      {enabled && <div className="flex flex-wrap items-center gap-3"><p className="flex-1 text-sm">{ready ? d('smsBackground', 'Background collection enabled · uploads resume in Money Capture. Android may delay delivery. Payments still require review.') : d('smsWaiting', 'Waiting for phone message permission.')}{pendingCount > 0 && ` (${pendingCount})`}</p><Button variant="outline" className="min-h-11" onClick={() => sync()} disabled={!ready || running}><RefreshCw className="size-4" />{d('smsSyncNow', 'Check now')}</Button><Button variant="outline" className="min-h-11" onClick={stop}>{d('smsStop', 'Stop message access')}</Button></div>}
      {permission === 'denied' && <p role="alert" className="text-sm text-destructive">{d('smsDenied', 'Message access was refused. Enable SMS permission for CungaCash in Android settings.')}</p>}
      {(enabled || stats.checked > 0) && <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">{([['checked', 'Checked'], ['queued', 'To review'], ['skipped', 'Already imported'], ['duplicates', 'Possible duplicates'], ['adverts', 'Adverts skipped'], ['unrelated', 'Not payments']] as const).map(([key, label]) => <div key={key} className="min-w-0 border-l-2 border-border pl-3"><dt className="text-xs text-muted-foreground">{d(`sms_${key}`, label)}</dt><dd className="font-semibold tabular-nums">{stats[key].toLocaleString()}</dd></div>)}</dl>}
      {stats.lastRun && <p className="flex items-center gap-2 text-xs text-muted-foreground"><MessageSquareText className="size-3" />{d('smsLast', 'Last check')}: {new Date(stats.lastRun).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </>}
  </section>;
}
