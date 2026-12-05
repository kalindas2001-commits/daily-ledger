import { describe, expect, it, vi } from 'vitest';
import { restoreSmsCursor, syncCarrierMessages } from './sync';
import { analyzeSms } from './sms';

const initial = { after: Date.parse('2026-11-04T00:00:00Z'), afterId: '0' };
const sms = (id: string) => ({ id, sender: 'MTN MoMo', body: `You received RWF 5000 from Charles. Ref: TX${id}0000. 2026-11-04 06:10.`, receivedAt: initial.after + Number(id) * 1000 });
describe('Carrier SMS synchronization', () => {
  it('stops a stalled reader on any page instead of looping forever', async () => {
    let page = 0;
    const progressed = { after: sms('1').receivedAt, afterId: '1' };
    await expect(syncCarrierMessages({ cursor: initial, maxPages: Number.POSITIVE_INFINITY,
      read: async () => (++page === 1 ? { messages: [sms('1')], cursor: progressed, hasMore: true } : { messages: [], cursor: progressed, hasMore: true }),
      save: vi.fn(), checkpoint: vi.fn(),
    })).rejects.toThrow('did not advance');
    expect(page).toBe(2);
  });
  it('imports the full phone history beyond the normal ten-page sync window', async () => {
    let page = 0;
    const save = vi.fn();
    const result = await syncCarrierMessages({ cursor: { after: 0, afterId: '0' }, maxPages: Number.POSITIVE_INFINITY,
      read: async () => { const message = sms(String(++page)); return { messages: [message], cursor: { after: message.receivedAt, afterId: message.id }, hasMore: page < 12 }; }, save, checkpoint: vi.fn() });
    expect(save).toHaveBeenCalledTimes(12);
    expect(result.hasMore).toBe(false);
  });
  it('skips an already imported phone message across separate imports', async () => {
    const record = analyzeSms(sms('1')).record;
    if (!record) throw new Error('Payment fixture not recognized');
    const save = vi.fn();
    const result = await syncCarrierMessages({ cursor: initial, knownRecords: [record], read: async () => ({ messages: [sms('1')], cursor: initial, hasMore: false }), save, checkpoint: vi.fn() });
    expect(result.skipped).toBe(1);
    expect(save).not.toHaveBeenCalled();
  });
  it('flags a matching provider reference from previous imports instead of silently dropping different evidence', async () => {
    const previous = analyzeSms(sms('1')).record;
    if (!previous) throw new Error('Payment fixture not recognized');
    const message = { ...sms('2'), body: sms('1').body.replace('5000', '6000') };
    const save = vi.fn();
    const result = await syncCarrierMessages({ cursor: initial, knownRecords: [previous], read: async () => ({ messages: [message], cursor: initial, hasMore: false }), save, checkpoint: vi.fn() });
    expect(result.duplicates).toBe(1);
    expect(save.mock.calls[0][2].findings).toContain('Possible duplicate in this sync — differs by amount.');
    expect(result.queued).toBe(1);
  });
  it('does not rewind the checkpoint when a reader returns an older page cursor', async () => {
    const checkpoint = vi.fn();
    await syncCarrierMessages({ cursor: initial, read: async () => ({ messages: [sms('1')], cursor: initial, hasMore: false }), save: vi.fn(), checkpoint });
    expect(checkpoint.mock.calls.at(-1)?.[0]).toEqual({ after: sms('1').receivedAt, afterId: '1' });
  });
  it('keeps same-time message IDs ordered numerically without losing large IDs', async () => {
    const checkpoint = vi.fn();
    const cursor = { after: initial.after, afterId: '90071992547409930' };
    await syncCarrierMessages({ cursor, read: async () => ({ messages: [], cursor: { ...cursor, afterId: '90071992547409929' }, hasMore: false }), save: vi.fn(), checkpoint });
    expect(checkpoint).toHaveBeenLastCalledWith(cursor);
  });
  it('does not recreate a checkpoint after sign-out during an upload', async () => {
    let active = true;
    const checkpoint = vi.fn();
    await expect(syncCarrierMessages({ cursor: initial, read: async () => ({ messages: [sms('1')], cursor: initial, hasMore: false }), save: async () => { active = false; }, checkpoint, active: () => active })).rejects.toThrow('stopped');
    expect(checkpoint).not.toHaveBeenCalled();
  });
  it('restores a seven-day lookback when storage is damaged', () => {
    expect(restoreSmsCursor('{broken', initial.after)).toEqual({ after: initial.after - 7 * 86400000, afterId: '0' });
  });
  it('never checkpoints past a payment that could not be saved', async () => {
    const checkpoint = vi.fn();
    await expect(syncCarrierMessages({ cursor: initial, read: async () => ({ messages: [sms('1'), sms('2')], cursor: { after: initial.after + 5000, afterId: '5' }, hasMore: false }), save: async message => { if (message.id === '2') throw new Error('Offline'); }, checkpoint })).rejects.toThrow('Offline');
    expect(checkpoint.mock.calls).toEqual([[{ after: initial.after + 1000, afterId: '1' }]]);
  });
  it('leaves adverts on the phone rather than importing them', async () => {
    const save = vi.fn();
    const stats = await syncCarrierMessages({ cursor: initial, read: async () => ({ messages: [{ ...sms('1'), body: 'Win RWF 5000 in our promo! Subscribe now.' }], cursor: initial, hasMore: false }), save, checkpoint: vi.fn() });
    expect(stats.adverts).toBe(1); expect(save).not.toHaveBeenCalled();
  });
  it('stops before uploading when permission or consent is withdrawn', async () => {
    const save = vi.fn();
    await expect(syncCarrierMessages({ cursor: initial, read: async () => ({ messages: [sms('1')], cursor: initial, hasMore: false }), save, checkpoint: vi.fn(), active: () => false })).rejects.toThrow('stopped');
    expect(save).not.toHaveBeenCalled();
  });
  it('imports from the carrier reader, with original evidence and pending review treatment', async () => {
    const save = vi.fn();
    const stats = await syncCarrierMessages({ cursor: initial, read: async () => ({ messages: [sms('1')], cursor: initial, hasMore: false }), save, checkpoint: vi.fn() });
    expect(stats.queued).toBe(1);
    expect(JSON.parse(save.mock.calls[0][1])).toEqual({ sender: 'MTN MoMo', receivedAt: sms('1').receivedAt, body: sms('1').body });
    expect(save.mock.calls[0][2]).toMatchObject({ direction: 'INCOME', amount_minor: 5000, field_confidence: { source: 'unverified_sms' } });
  });
});