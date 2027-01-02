export const PARSER_VERSION = 'rw-capture/2.0.0';
export interface CaptureRecord {
  amount_minor: number | null; currency: string; direction: string | null; treatment: string;
  occurred_on: string | null; occurred_time: string | null; provider: string; reference: string | null;
  description: string; category: string; evidence_excerpt: string; findings: string[];
  field_confidence: Record<string, string>;
}
export function parseRwf(value: string): number | null {
  const cleaned = value.trim().replace(/\s/g, '').replace(/^(RWF|FRW)\s*|\s*(RWF|FRW)$/gi, '');
  if (!/^\d+(?:,\d{3})*(?:\.0{1,2})?$/.test(cleaned)) return null;
  const amount = Number(cleaned.replace(/,/g, ''));
  return Number.isSafeInteger(amount) && amount > 0 && amount <= 1_000_000_000_000 ? amount : null;
}
const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
const DATE_PATTERN = /\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b|\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b|\b(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*\.?,?[-\s](20\d{2})\b|\b([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b/;
type DateOrder = 'dmy' | 'mdy' | null;
/** A slash date is only read when its order is certain; 10/11/2026 stays empty for the user to choose. */
function dateFromMatch(m: RegExpMatchArray, order: DateOrder = null): string | null {
  const pad = (v: string) => v.padStart(2, '0');
  let date: string | null = null;
  if (m[1]) date = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  else if (m[4]) {
    const first = Number(m[4]); const second = Number(m[5]);
    const known = order ?? (first > 12 ? 'dmy' : second > 12 ? 'mdy' : first === second ? 'dmy' : null);
    if (known) date = known === 'dmy' ? `${m[6]}-${pad(m[5])}-${pad(m[4])}` : `${m[6]}-${pad(m[4])}-${pad(m[5])}`;
  }
  else if (m[7] && MONTHS[m[8].toLowerCase()]) date = `${m[9]}-${MONTHS[m[8].toLowerCase()]}-${pad(m[7])}`;
  else if (m[10] && MONTHS[m[10].toLowerCase()]) date = `${m[12]}-${MONTHS[m[10].toLowerCase()]}-${pad(m[11])}`;
  if (!date) return null;
  const parsed = new Date(`${date}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}
export function normalizeDate(value: string, order: DateOrder = null): string | null {
  const m = value.match(DATE_PATTERN);
  return m ? dateFromMatch(m, order) : null;
}
const CLOCK = /\b([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\s*(AM|PM)?/i;
function readClock(value: string): string | null {
  const t = value.match(CLOCK);
  if (!t) return null;
  let hour = Number(t[1]);
  if (t[4]) hour = hour % 12 + (/pm/i.test(t[4]) ? 12 : 0);
  return `${String(hour).padStart(2, '0')}:${t[2]}:${t[3] ?? '00'}`;
}
/** The payment moment written in the message: prefers a labelled transaction date over print or receipt dates. */
function findWhen(text: string): { date: string | null; time: string | null } {
  const labelled = text.search(/transaction date|payment date|value date|completed at|\bat\s+20\d{2}/i);
  const scope = labelled >= 0 ? text.slice(labelled) : text;
  const m = scope.match(DATE_PATTERN) ?? text.match(DATE_PATTERN);
  const date = m ? dateFromMatch(m) : null;
  const source = m && scope.includes(m[0]) ? scope : text;
  const after = m ? source.slice(source.indexOf(m[0]) + m[0].length, source.indexOf(m[0]) + m[0].length + 24) : '';
  return { date, time: readClock(after) ?? readClock(text) };
}

const FAILED = /\bfailed\b|unsuccessful|declined|\bpending\b|not (?:been )?(?:completed|successful)|insufficient|cancell?ed|ntibyakunze|ntibishobotse|byanze/i;
/** Wording providers use only when money really moved. */
export const COMPLETED_PAYMENT = /\byou (?:have )?(?:received|sent|paid|transferred|bought|purchased)\b|successfully (?:sent|paid|received|completed)|your payment of .{1,80}? (?:has been|was|is) (?:completed|successful)|payment (?:of .{1,80}? )?(?:completed|successful)|\b(?:RWF|FRW)?\s?[\d,]+\s?(?:RWF|FRW)? transferred to\b|a transaction of .{1,60}? was successfully completed|(?:has been |was |is )?(?:credited|debited)\b|wakiriye|wohereje|wishyuye|waguze/i;
type Template = { test: RegExp; direction: 'INCOME' | 'EXPENSE' | null; treatment: string; clear: boolean };
// First match wins; special financial treatments come before routine payments so they are never recorded as ordinary spending.
const TEMPLATES: Template[] = [
  { test: /revers|refund|chargeback|yasubijwe/i, direction: null, treatment: 'reversal', clear: false },
  { test: /\bloan\b|repay|inguzanyo/i, direction: null, treatment: 'loan', clear: false },
  { test: /withdr[ae]w|cash.?out|wabikuje/i, direction: 'EXPENSE', treatment: 'withdrawal', clear: false },
  { test: /cashed in|cash.?in\b|cash deposit|deposit/i, direction: null, treatment: 'payment', clear: false },
  { test: /\byou (?:have )?received\b|\breceived (?:RWF|FRW|[\d,]+\s?(?:RWF|FRW))|wakiriye/i, direction: 'INCOME', treatment: 'payment', clear: true },
  { test: /\bcredited\b/i, direction: 'INCOME', treatment: 'payment', clear: true },
  { test: /your payment of .{1,80}? (?:has been|was|is) (?:completed|successful)|a transaction of .{1,60}? was successfully completed/i, direction: 'EXPENSE', treatment: 'payment', clear: true },
  { test: /(?:RWF|FRW)?\s?[\d,]+\s?(?:RWF|FRW)? transferred to\b|\byou (?:have )?transferred\b/i, direction: 'EXPENSE', treatment: 'payment', clear: true },
  { test: /\byou (?:have )?(?:sent|paid|bought|purchased)\b|successfully (?:sent|paid)|wohereje|wishyuye|waguze/i, direction: 'EXPENSE', treatment: 'payment', clear: true },
  { test: /\bdebited\b/i, direction: 'EXPENSE', treatment: 'payment', clear: true },
  { test: /\btransfer/i, direction: null, treatment: 'transfer', clear: false },
  { test: /invoice/i, direction: null, treatment: 'invoice', clear: false },
  { test: /\bsent\b|\bpaid\b|payment|purchase/i, direction: 'EXPENSE', treatment: 'payment', clear: false },
  { test: /\breceived\b/i, direction: 'INCOME', treatment: 'payment', clear: false },
  { test: /recharge|top.?up|airtime/i, direction: null, treatment: 'unknown', clear: false },
];
const CATEGORIES: [RegExp, string][] = [
  [/airtime|bundle|internet|\bdata\b|inite|\bpack\b/i, 'Airtime & internet'],
  [/cash ?power|electric|eucl|\breg\b|wasac|water|utility|startimes|canal/i, 'Utilities'],
  [/supermarket|grocer|\bmarket\b|simba|sawa citi|alimentation/i, 'Groceries'],
  [/restaurant|\bresto\b|cafe|coffee|\bbar\b|bakery/i, 'Food & dining'],
  [/fuel|petrol|station|engen|\bmoto\b|taxi|yego|\bbus\b|transport|tap ?& ?go/i, 'Transport'],
  [/school|tuition|universit|college|academy|minerval/i, 'Education'],
  [/pharma|hospital|clinic|medical|mutuelle|\bhealth\b/i, 'Health'],
  [/\brent\b|landlord|loyer/i, 'Rent'],
  [/irembo|\brra\b|\btax/i, 'Taxes & government'],
];
function findCounterparty(text: string): { name: string; phone: string } {
  const m = text.match(/\b(?:[Ff]rom|[Tt]o|[Bb]y|kuri|kwa)\s+([A-Z0-9+][\w&'*+-]*(?:\s+[A-Z0-9][\w&'*-]*){0,5})\s*(?:\(\s*([+\d*\s]{6,20})\))?/);
  if (!m) return { name: '', phone: '' };
  const name = m[1].replace(/\s+(?:RWF|FRW)$/i, '').trim().slice(0, 200);
  const digits = (m[2] ?? name).replace(/\s/g, '');
  const phone = /^(?:\+?250)?0?7[2389]\d{7}$/.test(digits) || (m[2] && /^[+\d*]{6,20}$/.test(digits)) ? digits : '';
  return { name, phone };
}
const BANK = /\bbank\b|\bBK\b|\bEquity\b|\bI&M\b|\bKCB\b|\bBPR\b|cogebanque|ecobank|\bNCBA\b|urwego|umwalimu|zigama|\bA\/C\b/i;
/** The message wording decides first; a phone sender name is only a fallback hint and never verifies a payment. */
function findProvider(text: string, sender: string): string {
  if (/airtel/i.test(text) || /^\s*Msg:\d+|\bTID\b|\b[A-Z]{1,3}\d{6}\.\d{4}\.[A-Z0-9]{5,}/.test(text)) return 'Airtel Money';
  if (/\bmtn\b|\bmomo\b|mobile money|y'ello|^\s*\*1\d{2}\*|\bTxId\s*:\s*\d|financial transaction id|\*(?:EN|RW|FR)#/i.test(text)) return 'MTN MoMo';
  if (BANK.test(text)) return 'Bank';
  if (/airtel/i.test(sender)) return 'Airtel Money';
  if (/\bmtn\b|momo|m-?money|mobile ?money/i.test(sender)) return 'MTN MoMo';
  return BANK.test(sender) || /bank/i.test(sender) ? 'Bank' : 'Unknown';
}
export function parseMessage(text: string, sender = ''): CaptureRecord {
  const provider = findProvider(text, sender);
  const failed = FAILED.test(text);
  const template = TEMPLATES.find(item => item.test.test(text));
  const balanceOnly = !template && /balance|asigaye/i.test(text);
  const treatment = failed ? 'failed' : balanceOnly ? 'balance' : template?.treatment ?? 'unknown';
  const direction = failed || balanceOnly ? null : template?.direction ?? null;
  // Anchor the event amount before any balance/fee so a balance can never become income.
  const event = text.split(/\b(?:new |your )?balance\b|\bbal\b|\bfee\b|\bcharges?\b|asigaye/i)[0];
  const amountMatch = event.match(/(?:RWF|FRW)\s*([\d,]+(?:\.\d{1,2})?)|(?<![\d.,/])([\d,]+(?:\.\d{1,2})?)\s*(?:RWF|FRW)\b/i);
  const amount = !balanceOnly && amountMatch ? parseRwf(amountMatch[1] ?? amountMatch[2]) : null;
  const feeMatch = text.match(/\b(?:fee|charges?)\s*(?:was|is|of)?\s*:?\s*(?:RWF|FRW)?\s*([\d,]+)/i);
  const fee = feeMatch ? parseRwf(feeMatch[1]) : null;
  const reference = [/financial transaction id\s*[:#=.]?\s*([A-Z0-9][A-Z0-9.-]{3,99})/i, /(?:transaction\s*(?:id|number|no\.?|ref(?:erence)?)|txn\.?\s*id|txid|\btid)\s*[:#=.]?\s*([A-Z0-9][A-Z0-9.-]{3,99})/i, /\bref(?:erence)?(?:\s*(?:number|no\.?))?\s*[:#=.]?\s*([A-Z0-9][A-Z0-9.-]{3,99})/i]
    .map(pattern => text.match(pattern)?.[1]?.replace(/[.-]+$/, '')).find(value => value && /\d/.test(value)) ?? null;
  const { date, time } = findWhen(text);
  const party = findCounterparty(event);
  const promotional = PROMOTIONAL.test(text);
  const currency = /\bUSD\b|\bEUR\b/i.test(text) ? (text.match(/\b(USD|EUR)\b/i)?.[1].toUpperCase() ?? 'RWF') : 'RWF';
  const category = direction === 'EXPENSE' ? CATEGORIES.find(([pattern]) => pattern.test(`${party.name} ${event}`))?.[1] ?? '' : '';
  const clear = !!template?.clear && !failed && !promotional && !!amount && !!date && !!time && !!reference && provider !== 'Unknown' && currency === 'RWF';
  const findings: string[] = [];
  if (provider === 'Unknown') findings.push('Unrecognized source template; verify every field.');
  if (!amount) findings.push('Amount missing or ambiguous.');
  if (!date) findings.push('Event date missing or ambiguous; choose the actual payment date.');
  if (!direction) findings.push('Payment direction needs confirmation.');
  if (!reference) findings.push('No provider reference; duplicate review required.');
  if (treatment !== 'payment' && treatment !== 'fee') findings.push(`Financial treatment: ${treatment}. Do not treat this as a routine payment.`);
  if (/recharge|top.?up/i.test(text) && treatment === 'unknown') findings.push('Airtime top-up: record it only if you paid for it.');
  if (fee) findings.push(`Fee mentioned: ${fee.toLocaleString()} RWF. It is not included in the amount; record it separately if needed.`);
  if (/cashed in|cash.?in\b|cash deposit/i.test(text)) findings.push('Cash deposit: choose whether this was income or an expense before recording.');
  findings.push('User-imported evidence is not provider-verified.');
  return { amount_minor: amount, currency, direction, treatment, occurred_on: date, occurred_time: time, provider, reference, description: event.replace(/^\s*\*\d{3}\*(?:TxId:\d+\*)?[A-Z]\*/i, '').trim().slice(0, 1000), category, evidence_excerpt: text.slice(0, 4000), findings,
    field_confidence: { amount: amount ? 'extracted' : 'missing', date: date ? 'extracted' : 'missing', direction: direction ? 'suggested' : 'missing', source: 'unverified', clarity: clear ? 'clear' : 'review', counterparty: party.name, counterparty_phone: party.phone, ...(fee ? { fee: String(fee) } : {}) } };
}
export function parseText(text: string): CaptureRecord[] {
  return text.split(/\n\s*\n|\n(?=(?:MTN\b|Airtel\b|\*1\d{2}\*|TxId\b|TID\b|Msg:\d|Y'ello|Dear (?:customer|client)|You (?:have )?(?:received|sent|paid|transferred)\b|Your payment of\b|Account (?:has been |was )?(?:credited|debited)\b))/i)
    .map(s => s.trim()).filter(s => s && !isPromotionalOnly(s)).map(block => parseMessage(block));
}
const PROMOTIONAL = /\b(promotion|promo|offer|win|jackpot|lottery|discount|subscribe|bonus|cashback|advert)\b|igabanyirizwa|gutsindira/i;
export function isPromotionalOnly(text: string): boolean {
  return PROMOTIONAL.test(text) && !COMPLETED_PAYMENT.test(text);
}
const COLUMNS: Record<string, string[]> = {
  date: ['date', 'transaction_date', 'value_date', 'posting_date', 'trans_date'], time: ['time', 'transaction_time'],
  credit: ['credit', 'money_in', 'credit_amount', 'paid_in', 'deposit'], debit: ['debit', 'money_out', 'debit_amount', 'paid_out', 'withdrawn', 'withdrawal'],
  balance: ['running_balance', 'balance', 'balance_after'],
  reference: ['reference', 'transaction_reference', 'ref', 'ref_no', 'reference_no', 'receipt_no', 'transaction_id', 'txid'],
  description: ['description', 'merchant', 'details', 'narration', 'narrative', 'particulars'],
};
/** Maps the column names banks and wallets use onto one set of names. */
export function normalizeRow(row: Record<string, unknown>): Record<string, string> {
  const r = Object.fromEntries(Object.entries(row).map(([k, v]) => [k.trim().toLowerCase().replace(/[\s.]+/g, '_').replace(/_$/, ''), String(v ?? '').trim()]));
  for (const [name, aliases] of Object.entries(COLUMNS)) {
    const value = aliases.map(alias => r[alias]).find(Boolean);
    if (value) r[name] = value;
  }
  return r;
}
/** Negative values are written as -5,000 or (5,000). */
export function signedRwf(value: string): number | null {
  const raw = value.trim().replace(/^(RWF|FRW)\s*|\s*(RWF|FRW)$/gi, '');
  const negative = /^-|^\(.*\)$/.test(raw);
  const amount = parseRwf(raw.replace(/^[-+]|^\(|\)$/g, ''));
  return amount === null ? null : negative ? -amount : amount;
}
function dateOrder(values: string[]): DateOrder {
  const parts = values.map(value => value.match(/\b(\d{1,2})[-/](\d{1,2})[-/]20\d{2}\b/)).filter(Boolean) as RegExpMatchArray[];
  const dayFirst = parts.some(m => Number(m[1]) > 12); const monthFirst = parts.some(m => Number(m[2]) > 12);
  return dayFirst === monthFirst ? null : dayFirst ? 'dmy' : 'mdy';
}
export function parseStatementRows(rows: Record<string, unknown>[]): CaptureRecord[] {
  const filled = rows.filter(row => Object.values(row).some(v => v !== '' && v != null));
  const normalized = filled.map(normalizeRow);
  const order = dateOrder(normalized.map(r => r.date ?? ''));
  const signedSheet = normalized.some(r => (signedRwf(r.amount ?? '') ?? 0) < 0);
  return normalized.map((r, index) => {
    const original = JSON.stringify(filled[index]);
    const base = parseMessage(Object.values(r).join(' '));
    const credit = parseRwf(r.credit ?? ''); const debit = parseRwf(r.debit ?? '');
    const signed = signedRwf(r.amount ?? '');
    const amount = credit ?? debit ?? (signed === null ? null : Math.abs(signed));
    const label = r.type ?? r.direction ?? '';
    const special = /failed|pending|declined|revers|refund|chargeback|transfer|withdraw|invoice|loan/i.test(`${r.status ?? ''} ${r.type ?? ''} ${r.direction ?? ''}`);
    const direction = special || credit && debit ? null : credit ? 'INCOME' : debit ? 'EXPENSE'
      : /^(income|credit|incoming|cr)$/i.test(label) ? 'INCOME' : /^(expense|debit|outgoing|dr)$/i.test(label) ? 'EXPENSE'
      : signed !== null && signedSheet ? signed < 0 ? 'EXPENSE' : 'INCOME' : null;
    const date = normalizeDate(r.date ?? '', order);
    return { ...base, amount_minor: amount, direction, currency: (r.currency || 'RWF').toUpperCase(), occurred_on: date,
      occurred_time: readClock(r.time || r.date || ''), reference: r.reference || base.reference, description: r.description || base.description,
      category: r.category || '', treatment: special ? 'unknown_special' : 'payment', evidence_excerpt: original,
      findings: [...(credit && debit ? ['Both debit and credit present; review direction.'] : []), ...(r.date && !date ? ['The date could be read two ways or is not recognized; choose it.'] : []), 'Statement row: verify payment status, date and account.'],
      field_confidence: { amount: amount ? 'extracted' : 'missing', direction: direction ? 'extracted' : 'missing', source: 'unverified' } };
  });
}
