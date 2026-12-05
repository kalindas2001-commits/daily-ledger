import type { CaptureCandidate, CaptureFields } from './review';

/** Only unambiguous destinations are preselected; no payment facts are invented. */
export function initialCaptureFields(candidate: CaptureCandidate, accounts: { id: string }[]): CaptureFields {
  return {
    account_id: accounts.some(account => account.id === candidate.account_id) ? candidate.account_id ?? '' : accounts.length === 1 ? accounts[0].id : '',
    amount_minor: candidate.amount_minor ?? 0, direction: candidate.direction ?? '',
    occurred_on: candidate.occurred_on ?? '', occurred_time: candidate.occurred_time ?? '',
    category: candidate.category ?? '', description: candidate.description ?? '',
    payment_method: candidate.provider === 'MTN MoMo' ? 'MTN MOMO' : candidate.provider === 'Airtel Money' ? 'AIRTEL MONEY' : '',
    payment_confirmed: false,
  };
}

export function missingCaptureFields(fields: CaptureFields): string[] {
  const missing: string[] = [];
  if (!fields.account_id) missing.push('account');
  if (!Number.isSafeInteger(fields.amount_minor) || fields.amount_minor <= 0) missing.push('amount');
  if (!['INCOME', 'EXPENSE'].includes(fields.direction)) missing.push('direction');
  if (!fields.occurred_on) missing.push('date');
  if (!fields.occurred_time) missing.push('time');
  if (!fields.category.trim()) missing.push('category');
  if (!fields.payment_method) missing.push('method');
  return missing;
}