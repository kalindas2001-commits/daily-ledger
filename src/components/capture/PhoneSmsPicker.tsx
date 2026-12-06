import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { usePhoneSms } from '@/hooks/usePhoneSms';
import { useMoneyCapture } from '@/hooks/useMoneyCapture';
import { PhoneMessages } from '@/lib/capture/nativeSms';
import { phonePaymentChoices } from '@/lib/capture/selection';
import type { CaptureRecord } from '@/lib/capture/parser';
import type { SmsCursor } from '@/lib/capture/sync';

export default function PhoneSmsPicker({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const d = (key: string) => t(`capture.${key}`);
  const { range, running, importSelected, user, error: importError } = usePhoneSms();
  const { loadPhoneRecords } = useMoneyCapture('needs_review');
  const [choices, setChoices] = useState<ReturnType<typeof phonePaymentChoices>>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState('');
  const cursor = useRef<SmsCursor>({ after: 0, afterId: '0' });
  const known = useRef<CaptureRecord[]>([]);
  const generation = useRef(0);
  const load = async (initial = false) => {
    const current = generation.current;
    setLoading(true); setError('');
    try {
      if (initial) known.current = await loadPhoneRecords();
      if (current !== generation.current) return;
      const page = await PhoneMessages.readMessages({ ...cursor.current, limit: 100 });
      if (current !== generation.current) return;
      const added = phonePaymentChoices(page.messages, known.current);
      cursor.current = page.cursor;
      setHasMore(page.hasMore);
      setChoices(previous => [...previous, ...added.filter(choice => !previous.some(old => old.message.id === choice.message.id))]);
    } catch (e) { if (current === generation.current) setError(e instanceof Error ? e.message : d('error')); }
    finally { if (current === generation.current) setLoading(false); }
  };
  useEffect(() => {
    generation.current++;
    if (!open) return;
    cursor.current = { after: range === 'all' ? 0 : Date.now() - Number(range) * 86400000, afterId: '0' };
    setChoices([]); setSelected(new Set()); setHasMore(true);
    void load(true);
    return () => { generation.current++; };
  }, [open, range, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const available = choices.filter(choice => !choice.imported);
  const allSelected = available.length > 0 && available.every(choice => selected.has(choice.message.id));
  const save = async () => {
    const messages = choices.filter(choice => selected.has(choice.message.id) && !choice.imported).map(choice => choice.message);
    if (await importSelected(messages)) onOpenChange(false);
  };
  return <Dialog open={open} onOpenChange={value => { if (!running) onOpenChange(value); }}>
    <DialogContent className="flex max-h-[85dvh] max-w-2xl flex-col overflow-hidden">
      <DialogHeader><DialogTitle>{d('smsSelect')}</DialogTitle><DialogDescription>{d('smsSelectionPrivacy')}</DialogDescription></DialogHeader>
      <div className="flex shrink-0 items-center justify-between gap-3 border-y py-3">
        <label className="flex min-h-11 items-center gap-3 text-sm"><Checkbox checked={allSelected} disabled={!available.length || running} onCheckedChange={checked => setSelected(checked ? new Set(available.map(choice => choice.message.id)) : new Set())} />{d('smsSelectLoaded')}</label>
        <span className="text-sm tabular-nums">{selected.size} {d('smsSelected')}</span>
      </div>
      <div className="min-h-0 space-y-2 overflow-y-auto">
        {choices.map(({ message, record, imported }) => <label key={message.id} className="flex cursor-pointer items-start gap-3 rounded-lg border bg-card p-3 text-card-foreground">
          <Checkbox className="mt-1 shrink-0" aria-label={`${message.sender} ${message.id}`} checked={selected.has(message.id)} disabled={imported || running} onCheckedChange={checked => setSelected(previous => { const next = new Set(previous); if (checked) next.add(message.id); else next.delete(message.id); return next; })} />
          <span className="min-w-0 flex-1 space-y-1">
            <span className="flex flex-wrap justify-between gap-2"><span className="font-semibold">{message.sender}</span><span className="font-semibold tabular-nums">{record.amount_minor?.toLocaleString()} {record.currency}</span></span>
            <span className="block text-xs text-muted-foreground">{new Date(message.receivedAt).toLocaleString()} · {record.direction ? d(record.direction) : d('needs_review')}{imported && ` · ${d('sms_skipped')}`}</span>
            <span className="block break-words text-sm">{message.body}</span>
          </span>
        </label>)}
        {!choices.length && !loading && !error && <p role="status" className="py-6 text-center text-sm text-muted-foreground">{d('smsNoChoices')}</p>}
        {(error || importError) && <p role="alert" className="text-sm text-destructive">{error || importError}</p>}
        {(hasMore || error) && <Button variant="outline" className="min-h-11 w-full" disabled={loading || running} onClick={() => load(choices.length === 0)}>{loading ? <Loader2 className="animate-spin" /> : null}{d(error ? 'retry' : 'more')}</Button>}
      </div>
      <DialogFooter className="shrink-0 border-t pt-3"><Button variant="outline" disabled={running} onClick={() => onOpenChange(false)}>{d('cancel')}</Button><Button disabled={!selected.size || running || loading} onClick={save}>{running ? <Loader2 className="animate-spin" /> : <Download />}{d('smsImportSelected')} ({selected.size})</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}