import { describe, expect, it } from 'vitest';
import { phonePaymentChoices } from './selection';
import { analyzeSms } from './sms';

const income = { id: '10', sender: 'MTN MoMo', body: 'You received RWF 5000 from Charles. Ref: ABC12345 on 2026-12-06 06:10.', receivedAt: Date.parse('2026-12-06T06:11:00Z') };
const expense = { ...income, id: '11', body: 'You paid RWF 2500 to a shop. Ref: DEF12345 on 2026-12-06 07:10.' };
describe('Manual phone SMS selection', () => {
  it('includes income and expense from the phone but excludes advertisements and personal conversations', () => {
    const choices = phonePaymentChoices([income, expense, { ...income, id: '12', body: 'Win RWF 5000 in our promo! Subscribe now.' }, { ...income, id: '13', body: 'See you tomorrow!' }], []);
    expect(choices.map(choice => [choice.message.id, choice.record.direction, choice.record.amount_minor])).toEqual([['10', 'INCOME', 5000], ['11', 'EXPENSE', 2500]]);
  });
  it('marks the exact imported message without hiding a different message with the same amount', () => {
    const record = analyzeSms(income).record;
    if (!record) throw new Error('Fixture must be a payment');
    const choices = phonePaymentChoices([income, { ...income, id: '20', receivedAt: income.receivedAt + 60000 }], [record]);
    expect(choices.map(choice => choice.imported)).toEqual([true, false]);
  });
});