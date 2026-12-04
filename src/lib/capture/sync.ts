import { z } from 'zod';
import { analyzeSms, compareSmsRecords, smsEvidence, type PhoneSms } from './sms';
import type { CaptureRecord } from './parser';

const cursorSchema = z.object({ after: z.number().int().nonnegative(), afterId: z.string().regex(/^\d+$/) });
export type SmsCursor = { after: number; afterId: string };
export type SmsPage = { messages: PhoneSms[]; cursor: SmsCursor; hasMore: boolean };
function laterCursor(current: SmsCursor, next: SmsCursor): SmsCursor {
  if (next.after > current.after) return next;
  if (next.after === current.after && BigInt(next.afterId) > BigInt(current.afterId)) return next;
  return current;
}
export function restoreSmsCursor(raw: string | null, now = Date.now()): SmsCursor {
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(raw ?? 'null'));
    if (parsed.success && parsed.data.after <= now) return { after: parsed.data.after, afterId: parsed.data.afterId };
  } catch { /* Recover corrupted browser storage without losing the initial lookback. */ }
  return { after: now - 7 * 86400000, afterId: '0' };
}

/** Never checkpoint past an unsuccessful registration. Server evidence hashing makes retries idempotent. */
export async function syncCarrierMessages(options: {
  cursor: SmsCursor;
  read: (cursor: SmsCursor) => Promise<SmsPage>;
  save: (sms: PhoneSms, evidence: string, record: CaptureRecord) => Promise<unknown>;
  checkpoint: (cursor: SmsCursor) => void;
  active?: () => boolean;
  knownRecords?: CaptureRecord[];
  maxPages?: number;
  progress?: (stats: { checked: number; queued: number; duplicates: number; skipped: number }) => void;
}) {
  let cursor = options.cursor;
  const seen = [...(options.knownRecords ?? [])];
  const identities = new Set(seen.map(record => `${record.field_confidence.sms_id}|${record.field_confidence.sms_received_at}|${record.field_confidence.sms_sender}`));
  const stats = { checked: 0, adverts: 0, unrelated: 0, queued: 0, duplicates: 0, skipped: 0, hasMore: true, processed: [] as PhoneSms[] };
  for (let page = 0; page < (options.maxPages ?? 10); page++) {
    if (options.active && !options.active()) throw new Error('Phone message syncing was stopped.');
    const result = await options.read(cursor);
    for (const sms of result.messages) {
      if (options.active && !options.active()) throw new Error('Phone message syncing was stopped.');
      stats.checked++;
      const analysis = analyzeSms(sms);
      const record = analysis.record;
      if (analysis.kind === 'advertisement') stats.adverts++;
      else if (!record || analysis.kind === 'unrelated') stats.unrelated++;
      else {
        const identity = `${sms.id}|${new Date(sms.receivedAt).toISOString()}|${sms.sender}`;
        if (identities.has(identity)) {
          stats.skipped++;
        } else {
        const duplicate = seen.find(previous => compareSmsRecords(previous, record).relation !== 'distinct');
        if (duplicate) {
          const comparison = compareSmsRecords(duplicate, record);
          record.findings.push(`Possible duplicate in this sync — differs by ${comparison.differences.join(', ') || 'no extracted fields'}.`);
          stats.duplicates++;
        }
        await options.save(sms, smsEvidence(sms), record);
        seen.push(record);
        identities.add(identity);
        stats.queued++;
        }
      }
      if (options.active && !options.active()) throw new Error('Phone message syncing was stopped.');
      cursor = laterCursor(cursor, { after: sms.receivedAt, afterId: sms.id });
      options.checkpoint(cursor);
      stats.processed.push(sms);
      options.progress?.(stats);
    }
    // The native cursor also covers unrelated rows filtered locally. Only advance after all returned evidence is saved.
    if (options.active && !options.active()) throw new Error('Phone message syncing was stopped.');
    cursor = laterCursor(cursor, result.cursor);
    options.checkpoint(cursor);
    stats.hasMore = result.hasMore;
    if (result.hasMore && result.messages.length === 0 && result.cursor.after === options.cursor.after && result.cursor.afterId === options.cursor.afterId) throw new Error('The phone SMS reader did not advance. Retry the import.');
    if (!result.hasMore) break;
  }
  return stats;
}