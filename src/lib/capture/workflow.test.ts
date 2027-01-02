import { describe, expect, it } from 'vitest';
import { initialCaptureFields, missingCaptureFields } from './workflow';
import { isReadyToRecord, type CaptureCandidate } from './review';

const candidate = { account_id: null, amount_minor: 25000, direction: 'INCOME', occurred_on: '2026-10-20', occurred_time: null, category: 'Salary', provider: 'MTN MoMo', description: 'Received salary' } as CaptureCandidate;
describe('Simplified capture review', () => {
  it('preselects the only destination account without confirming payment', () => {
    expect(initialCaptureFields(candidate, [{ id: 'my-account' }])).toMatchObject({ account_id: 'my-account', amount_minor: 25000, payment_method: 'MTN MOMO', payment_confirmed: false });
  });
  it('does not choose between multiple accounts', () => {
    expect(initialCaptureFields(candidate, [{ id: 'one' }, { id: 'two' }]).account_id).toBe('');
  });
  it('never invents a payment time from an import timestamp', () => {
    const fields = initialCaptureFields(candidate, [{ id: 'my-account' }]);
    expect(fields.occurred_time).toBe('');
    expect(missingCaptureFields(fields)).toEqual(['time']);
  });
  it('keeps a previously selected owned destination', () => {
    expect(initialCaptureFields({ ...candidate, account_id: 'two' }, [{ id: 'one' }, { id: 'two' }]).account_id).toBe('two');
  });
  it('does not reuse an unavailable destination', () => {
    expect(initialCaptureFields({ ...candidate, account_id: 'other-owner' }, []).account_id).toBe('');
  });
});
describe('One-tap recording', () => {
  const ready = { ...candidate, status: 'needs_review', treatment: 'payment', currency: 'RWF', occurred_time: '10:00:00', reference: 'TX1', field_confidence: { clarity: 'clear' } } as CaptureCandidate;
  it('is offered only for clear, complete payments', () => {
    expect(isReadyToRecord(ready)).toBe(true);
    for (const change of [{ occurred_time: null }, { reference: null }, { direction: null }, { treatment: 'loan' }, { field_confidence: { clarity: 'review' } }, { status: 'posted' }]) {
      expect(isReadyToRecord({ ...ready, ...change })).toBe(false);
    }
  });
});
