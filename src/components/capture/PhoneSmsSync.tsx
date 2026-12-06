import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Loader2, ListChecks, RefreshCw, Smartphone, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { usePhoneSms } from '@/hooks/usePhoneSms';
import PhoneSmsPicker from './PhoneSmsPicker';

export default function PhoneSmsSync() {
  const { t } = useTranslation();
  const d = (key: string) => t(`capture.${key}`);
  const phone = usePhoneSms();
  const { native, range, setRange, permission, running, preparing, stats, error, enabled, ready, sources, user } = phone;
  const [picker, setPicker] = useState(false);
  const disabled = running || preparing || sources.isPending || sources.isError || !user;
  const selectPhone = async () => { if (await phone.prepareAccess()) setPicker(true); };
  return <section className="space-y-4 border-y bg-card py-4 text-card-foreground">
    <div className="flex items-center gap-3"><Smartphone className="size-6 shrink-0 text-primary" /><div className="min-w-0"><h3 className="font-semibold">{d('smsTitle')}</h3><p className="text-sm text-muted-foreground">{d('smsIntro')}</p></div></div>
    {!native ? <p role="note" className="border-l-4 border-primary bg-muted p-3 text-sm">{d('smsWebOnly')}</p> : <>
      <div className="flex items-center justify-between gap-4 border-y py-4">
        <div className="min-w-0 space-y-1"><Label htmlFor="sms-automatic" className="text-base font-semibold">{d('smsAutomatic')}</Label><p className="text-sm text-muted-foreground">{d('smsAutomaticDetail')}</p></div>
        <Switch id="sms-automatic" checked={enabled} disabled={disabled} onCheckedChange={checked => { if (checked) void phone.enableAutomatic(); else void phone.stop(); }} />
      </div>
      {enabled && <div role="status" className="flex flex-wrap items-center justify-between gap-3"><p className="min-w-0 flex-1 text-sm">{ready ? d('smsBackground') : d('smsWaiting')}</p><Button variant="outline" className="min-h-11" onClick={phone.sync} disabled={!ready || running}><RefreshCw className="size-4" />{d('smsSyncNow')}</Button></div>}
      <div className="space-y-3">
        <div className="space-y-2"><Label htmlFor="sms-range">{d('smsRange')}</Label><Select value={range} onValueChange={setRange} disabled={disabled}><SelectTrigger id="sms-range" className="min-h-11"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">{d('smsAllHistory')}</SelectItem><SelectItem value="30">{d('sms30Days')}</SelectItem><SelectItem value="7">{d('sms7Days')}</SelectItem></SelectContent></Select></div>
        <div className="grid gap-3 sm:grid-cols-2"><Button className="min-h-11 whitespace-normal" onClick={selectPhone} disabled={disabled}><ListChecks className="shrink-0" />{d('smsSelect')}</Button><Button variant="outline" className="min-h-11 whitespace-normal" onClick={phone.importPhone} disabled={disabled}>{preparing ? <Loader2 className="shrink-0 animate-spin" /> : <Download className="shrink-0" />}{d('smsImportAll')}</Button></div>
      </div>
      <p className="text-sm text-muted-foreground">{d('smsPrivacy')}</p>
      {sources.isError && <div role="alert" className="space-y-2"><p className="text-sm text-destructive">{d('permissionsError')}</p><Button variant="outline" onClick={() => sources.refetch()}>{d('retry')}</Button></div>}
      {running && <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 border-y py-3"><p className="text-sm">{d('smsScanning')} {stats.checked.toLocaleString()}</p><Button variant="outline" className="min-h-11" onClick={phone.pause}><Square className="size-4" />{d('smsPause')}</Button></div>}
      {permission === 'denied' && <p role="alert" className="text-sm text-destructive">{d('smsDenied')}</p>}
      {(enabled || stats.checked > 0) && <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">{(['checked', 'queued', 'skipped', 'duplicates', 'adverts', 'unrelated'] as const).map(key => <div key={key} className="min-w-0 border-l-2 border-border pl-3"><dt className="text-xs text-muted-foreground">{d(`sms_${key}`)}</dt><dd className="font-semibold tabular-nums">{stats[key].toLocaleString()}</dd></div>)}</dl>}
      {stats.lastRun && <p className="text-xs text-muted-foreground">{d('smsLast')}: {new Date(stats.lastRun).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <PhoneSmsPicker open={picker} onOpenChange={setPicker} />
    </>}
  </section>;
}
