import { z } from 'zod';
import { isPromotionalOnly, parseMessage, type CaptureRecord } from './parser';

export const SMS_SYNC_INTERVAL_MS = 60_000;
export const smsSchema = z.object({
  id: z.string().regex(/^\d+$/), sender: z.string().max(200),
  body: z.string().min(1).max(8000), receivedAt: z.number().int().positive(),
});
export type PhoneSms = z.infer<typeof smsSchema>;
export type SmsAnalysis = { kind: 'advertisement' | 'unrelated' | 'review'; record: CaptureRecord | null };

const MONEY = /(?:RWF|FRW|USD|EUR)\s*\d|\d[\d,]*\s*(?:RWF|FRW|USD|EUR)/i;
const AIRTIME = /recharge|top.?up|airtime/i;

/** Every phone path (automatic, bulk, selected) and pasted text share parseMessage. */
export function analyzeSms(input: PhoneSms): SmsAnalysis {
  const sms = smsSchema.parse(input);
  if (isPromotionalOnly(sms.body)) return { kind: 'advertisement', record: null };
  // Providers send from a name or short code. A personal number is a conversation and stays on the phone.
  if (/^\+?\d{9,15}$/.test(sms.sender.replace(/\s/g, ''))) return { kind: 'unrelated', record: null };
  const record = parseMessage(sms.body, sms.sender);
  if (!MONEY.test(sms.body) || record.treatment === 'balance' || record.treatment === 'unknown' && !AIRTIME.test(sms.body)) {
    return { kind: 'unrelated', record: null };
  }
  const person = record.field_confidence.counterparty ?? '';
  const channel = /momo\s*pay|merchant\s*(?:id|code)/i.test(sms.body) ? 'momo_pay'
    : /merchant|business|commercial|institution|bank|company|ltd|shop|supermarket/i.test(person) ? 'institution' : person ? 'person' : 'unknown';
  record.field_confidence = { ...record.field_confidence, sms_sender: sms.sender, sms_received_at: new Date(sms.receivedAt).toISOString(), sms_id: sms.id,
    payment_channel: channel, source: 'unverified_sms' };
  if (!record.occurred_on || !record.occurred_time) record.findings.push('Phone receipt time is not the payment time. Enter the original payment time.');
  return { kind: 'review', record };
}

export function compareSmsRecords(a: CaptureRecord, b: CaptureRecord): { relation: 'same_reference' | 'possible_duplicate' | 'distinct'; differences: string[] } {
  const differences = [
    ['amount', a.amount_minor, b.amount_minor], ['time', `${a.occurred_on} ${a.occurred_time}`, `${b.occurred_on} ${b.occurred_time}`],
    ['institution', a.provider, b.provider], ['person', a.field_confidence.counterparty ?? '', b.field_confidence.counterparty ?? ''],
    ['direction', a.direction, b.direction], ['currency', a.currency, b.currency],
  ].filter(([, left, right]) => left !== right).map(([field]) => String(field));
  const sameRef = !!a.reference && a.reference === b.reference && a.provider === b.provider;
  const possible = a.amount_minor !== null && a.amount_minor === b.amount_minor && a.occurred_on !== null && a.occurred_on === b.occurred_on && a.provider === b.provider && a.direction === b.direction && a.currency === b.currency;
  return { relation: sameRef ? 'same_reference' : possible ? 'possible_duplicate' : 'distinct', differences };
}

export function smsEvidence(sms: PhoneSms): string {
  // One stable import per message, independent of batch size or sync retries.
  return JSON.stringify({ sender: sms.sender, receivedAt: sms.receivedAt, body: sms.body });
}