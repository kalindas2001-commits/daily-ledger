import { analyzeSms, smsEvidence, type PhoneSms } from './sms';
import type { CaptureRecord } from './parser';

/** Delivery evidence can survive removal from the carrier inbox; acknowledge only after a successful save. */
export async function reconcilePendingMessages(options: {
  messages: PhoneSms[]; processed: PhoneSms[];
  save: (message: PhoneSms, text: string, record: CaptureRecord) => Promise<unknown>;
  acknowledge: (message: PhoneSms) => Promise<unknown>;
  active: () => boolean;
}) {
  let queued = 0; let acknowledged = 0;
  for (const message of options.messages) {
    if (!options.active()) throw new Error('Phone message syncing was stopped.');
    const handled = options.processed.some(original => original.sender === message.sender && original.body === message.body && original.receivedAt === message.receivedAt);
    if (!handled) {
      const analysis = analyzeSms(message);
      if (analysis.record) {
        await options.save(message, smsEvidence(message), analysis.record);
        queued++;
      }
    }
    if (!options.active()) throw new Error('Phone message syncing was stopped.');
    await options.acknowledge(message);
    acknowledged++;
  }
  return { queued, acknowledged };
}