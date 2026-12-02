import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, CircleHelp } from 'lucide-react';
import type { CaptureRecord } from '@/lib/capture/parser';
import { summarizeCapture, type StatementCheck } from '@/lib/capture/statement';

export default function CaptureSummary({ records, checks = [] }: { records: CaptureRecord[]; checks?: StatementCheck[] }) {
  const { t } = useTranslation();
  const tr = (key: string) => t(`capture.${key}`);
  const totals = summarizeCapture(records);
  const money = (value: number | null) => value === null ? '—' : `${value.toLocaleString()} RWF`;
  return <div className="space-y-4">
    <dl className="grid grid-cols-1 divide-y border-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      {(['income', 'expenses', 'exceptions'] as const).map(key => <div key={key} className="min-w-0 px-3 py-3 sm:px-4">
        <dt className="text-xs text-muted-foreground">{tr(`summary_${key}`)}</dt>
        <dd className="mt-1 break-words font-numeric text-lg font-semibold">{key === 'exceptions' ? totals[key] : money(totals[key])}</dd>
      </div>)}
    </dl>
    {checks.map((check, index) => {
      const Icon = check.status === 'balanced' ? CheckCircle2 : check.status === 'discrepancy' ? AlertTriangle : CircleHelp;
      return <section key={index} className="space-y-3 border-l-2 border-primary bg-muted p-3 sm:p-4">
        <h4 className="flex items-center gap-2 text-sm font-semibold"><Icon className="size-4 shrink-0" />{tr('statementCheck')} {checks.length > 1 ? `· ${index + 1}` : ''}</h4>
        <p role="status" className="text-sm">{tr(`balance_${check.status}`)}</p>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {([['opening', check.opening], ['closing', check.closing], ['expectedClosing', check.expectedClosing], ['difference', check.difference]] as const).map(([key, value]) => <div key={key} className="min-w-0"><dt className="text-xs text-muted-foreground">{tr(key)}</dt><dd className="break-words font-numeric font-medium">{money(value)}</dd></div>)}
        </dl>
        {check.discrepancies.length > 0 && <ul className="max-h-40 space-y-2 overflow-auto text-sm">{check.discrepancies.map(item => <li key={item.row} className="break-words">{tr('row')} {item.row} · {tr('difference')}: {money(item.difference)}</li>)}</ul>}
      </section>;
    })}
  </div>;
}