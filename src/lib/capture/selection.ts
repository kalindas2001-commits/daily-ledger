import { analyzeSms, type PhoneSms } from './sms';
import type { CaptureRecord } from './parser';

export function phonePaymentChoices(messages: PhoneSms[], known: CaptureRecord[]) {
  return messages.flatMap(message => {
    const analysis = analyzeSms(message);
    if (!analysis.record || analysis.kind !== 'review') return [];
    const imported = known.some(record => record.field_confidence.sms_id === message.id
      && record.field_confidence.sms_sender === message.sender
      && record.field_confidence.sms_received_at === new Date(message.receivedAt).toISOString());
    return [{ message, record: analysis.record, imported }];
  });
}