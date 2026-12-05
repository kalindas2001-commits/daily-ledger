import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Camera, FileUp, Loader2, ShieldCheck, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useMoneyCapture, type CaptureKind } from '@/hooks/useMoneyCapture';
import { parseText } from '@/lib/capture/parser';
import type { CaptureProgress, CaptureReadResult } from '@/lib/capture/readers';
import CaptureSummary from './CaptureSummary';

export default function CaptureImport({ onImported }: { onImported: () => void }) {
  const { t } = useTranslation();
  const tr = (key: string) => t(`capture.${key}`);
  const { sources, consent, register } = useMoneyCapture('needs_review');
  const [kind, setKind] = useState<CaptureKind>('sms');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<CaptureReadResult | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<CaptureProgress | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const enabled = sources.data?.some(source => source.kind === kind && source.enabled && source.consented_at);
  const busy = processing || register.isPending || consent.isPending;
  async function chooseFile(selected: File | undefined) {
    if (busy || !selected) return;
    setPreview(null); setError('');
    try {
      const { validateCaptureFile } = await import('@/lib/capture/readers');
      validateCaptureFile(selected);
      setFile(selected);
    } catch (cause) { setFile(null); setError(cause instanceof Error ? cause.message : tr('error')); }
  }
  async function prepare() {
    if (!enabled || busy) return;
    setProcessing(true); setError(''); setPreview(null); setProgress({stage:'reading'});
    try {
      let result: CaptureReadResult;
      if (kind === 'sms') {
        if (new TextEncoder().encode(text).length > 1_000_000) throw new Error(tr('importLimit'));
        result = { text, records: parseText(text) };
      } else {
        if (!file) return;
        const { readCaptureFile } = await import('@/lib/capture/readers');
        result = await readCaptureFile(file, setProgress);
      }
      if (!result.records.length || result.records.length > 200) throw new Error(tr('importLimit'));
      setPreview(result);
    } catch (cause) { setError(cause instanceof Error ? cause.message : tr('error')); }
    finally { setProcessing(false); setProgress(null); }
  }
  async function save() {
    if (!preview || !enabled || busy) return;
    setError('');
    try {
      await register.mutateAsync({ kind, text: preview.text, records: preview.records, name: kind === 'sms' ? tr('sms') : file?.name ?? tr(kind) });
      setPreview(null); setText(''); setFile(null); if (fileInput.current) fileInput.current.value = '';
      toast.success(tr('imported')); onImported();
    } catch (cause) { setError(cause instanceof Error ? cause.message : tr('error')); }
  }
  return <div className="space-y-6 max-w-3xl">
    <fieldset disabled={busy} className="grid gap-5">
      <div className="space-y-2"><Label htmlFor="capture-source">{tr('source')}</Label><Select value={kind} onValueChange={value => { setKind(value as CaptureKind); setPreview(null); setFile(null); setError(''); if (fileInput.current) fileInput.current.value = ''; }}><SelectTrigger id="capture-source"><SelectValue /></SelectTrigger><SelectContent>{(['sms', 'document', 'statement'] as const).map(value => <SelectItem value={value} key={value}>{tr(value)}</SelectItem>)}</SelectContent></Select></div>
      <div className=" border-y py-4 space-y-3"><h3 className="font-medium flex items-center gap-2"><ShieldCheck className="size-4 text-primary" />{tr('sources')}</h3>
        {sources.isPending ? <p role="status">{tr('loading')}</p> : sources.isError ? <div role="alert"><p>{tr('permissionsError')}</p><Button variant="outline" onClick={() => sources.refetch()}>{tr('retry')}</Button></div> : <label className="flex items-start gap-3 text-sm"><Checkbox checked={!!enabled} disabled={consent.isPending} onCheckedChange={async value => { try { await consent.mutateAsync({ kind, enabled: value === true }); toast.success(tr(value === true ? 'granted' : 'revoked')); } catch { setError(tr('error')); } }} /><span>{tr('consent')}</span></label>}
      </div>
      {kind === 'sms' ? <div className="space-y-2 "><Label htmlFor="capture-text">{tr('text')}</Label><Textarea id="capture-text" className="min-h-48" value={text} onChange={event => { setText(event.target.value); setPreview(null); }} /></div> : <div className="space-y-3 "><Label htmlFor="capture-file">{tr('file')}</Label>
        <input ref={fileInput} id="capture-file" type="file" accept=".txt,.csv,.xlsx,.pdf,.jpg,.jpeg,.png,.webp" className="sr-only" onChange={event => { void chooseFile(event.target.files?.[0]); event.target.value=''; }} />
        <input ref={cameraInput} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" aria-label={tr('camera')} className="sr-only" onChange={event => { void chooseFile(event.target.files?.[0]); event.target.value=''; }} />
        <div className={`rounded-md border-2 border-dashed p-6 space-y-4 ${dragging ? 'border-primary bg-muted' : 'border-border'}`} onDragOver={event => {event.preventDefault(); if(!busy) setDragging(true);}} onDragLeave={() => setDragging(false)} onDrop={event => {event.preventDefault();setDragging(false);if(busy)return;if(event.dataTransfer.files.length!==1){setError(tr('oneFile'));return;}void chooseFile(event.dataTransfer.files[0]);}}>
          <div className="flex flex-wrap gap-3"><Button variant="outline" className="min-h-11" onClick={() => fileInput.current?.click()}><FileUp />{tr('upload')}</Button>{kind==='document' && <Button variant="outline" className="min-h-11" onClick={() => cameraInput.current?.click()}><Camera />{tr('camera')}</Button>}</div>
          <p className="text-sm text-muted-foreground">{tr('dropFile')}</p><p className="text-xs text-muted-foreground">TXT · CSV · XLSX · PDF · JPG · PNG · WEBP · 10 MB</p>
          {file && <div className="flex items-center justify-between gap-3 border-t pt-3"><p className="text-sm font-medium break-all">{file.name}<span className="block text-xs font-normal text-muted-foreground">{(file.size/1024/1024).toFixed(2)} MB</span></p><Button variant="ghost" size="icon" aria-label={tr('removeFile')} title={tr('removeFile')} onClick={() => {setFile(null);setPreview(null);setError('');}}><X /></Button></div>}
        </div>
      </div>}
    </fieldset>
    {error && <p role="alert" className="text-sm text-destructive break-words">{error}</p>}
    {processing && progress && <div role="status" aria-live="polite" className="space-y-2 max-w-lg"><p className="text-sm text-muted-foreground">{tr(progress.stage==='ocr'?'readingReceipt':'readingFile')}{progress.page ? ` · ${progress.page} / ${progress.pages}` : ''}{progress.percent!==undefined ? ` · ${progress.percent}%` : ''}</p>{progress.percent!==undefined && <Progress value={progress.percent} className="h-2" />}</div>}
    <Button className="min-h-11" disabled={busy || !enabled || (kind === 'sms' ? !text.trim() : !file)} onClick={prepare}>{processing ? <Loader2 className="animate-spin" /> : <Upload />}{processing ? tr('importing') : tr('reviewImport')}</Button>
    {preview && <section className="border-t pt-5 space-y-4"><div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="font-semibold">{tr('preview')} ({preview.records.length})</h3><p className="text-sm text-muted-foreground">{tr('noPost')}</p></div><CaptureSummary records={preview.records} checks={preview.statementChecks} /><ul className="max-h-80 overflow-auto divide-y rounded-md border">{preview.records.map((record, index) => <li key={index} className="p-4 space-y-2"><div className="flex flex-wrap justify-between gap-2 text-sm"><span className="font-medium">{record.provider} · {record.direction ? tr(record.direction) : tr('unknown')}</span><span className="font-semibold tabular-nums">{record.amount_minor?.toLocaleString() ?? '—'} {record.currency}</span></div><p className="text-xs text-muted-foreground break-words">{record.occurred_on ?? tr('unknown')} · {record.occurred_time ?? tr('unknown')} · {record.reference ?? tr('unknown')}</p><p className="text-sm break-words line-clamp-2">{record.description}</p>{record.findings.length > 0 && <ul className="space-y-1 border-l-2 border-primary pl-3 text-xs text-muted-foreground">{record.findings.map((finding, i) => <li key={i} className="break-words">{finding}</li>)}</ul>}<span className="text-xs text-muted-foreground">{tr('needs_review')}</span></li>)}</ul><Button className="min-h-11 h-auto whitespace-normal" onClick={save} disabled={busy || !enabled}>{register.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />}{register.isPending ? tr('importing') : tr('register')}</Button></section>}
  </div>;
}