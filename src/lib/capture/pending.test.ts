import { describe, expect, it, vi } from 'vitest';
import { reconcilePendingMessages } from './pending';
const message = { id: '1', sender: 'MTN MoMo', body: 'You received RWF 25000. Ref: ABC123 on 2026-12-01 09:30.', receivedAt: Date.parse('2026-12-01T07:30:00Z') };
describe('Background delivery reconciliation', () => {
  it('saves a collected payment even if it has disappeared from the inbox', async () => {
    const save = vi.fn(); const acknowledge = vi.fn();
    expect(await reconcilePendingMessages({ messages: [message], processed: [], save, acknowledge, active: () => true })).toEqual({ queued: 1, acknowledged: 1 });
    expect(save.mock.calls[0][2].amount_minor).toBe(25000);
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(acknowledge.mock.invocationCallOrder[0]);
  });
  it('never removes queued evidence after an unsuccessful upload', async () => {
    const acknowledge = vi.fn();
    await expect(reconcilePendingMessages({ messages: [message], processed: [], save: async () => { throw new Error('Offline'); }, acknowledge, active: () => true })).rejects.toThrow('Offline');
    expect(acknowledge).not.toHaveBeenCalled();
  });
  it('does not upload evidence already handled from the same original timestamp', async () => {
    const save = vi.fn();
    await reconcilePendingMessages({ messages: [message], processed: [{ ...message, id: '100' }], save, acknowledge: vi.fn(), active: () => true });
    expect(save).not.toHaveBeenCalled();
  });
  it('preserves identical messages delivered at different times for duplicate review', async () => {
    const save = vi.fn();
    await reconcilePendingMessages({ messages: [message], processed: [{ ...message, receivedAt: message.receivedAt - 1000 }], save, acknowledge: vi.fn(), active: () => true });
    expect(save).toHaveBeenCalledTimes(1);
  });
  it('stops reconciliation when permission or the session is lost', async () => {
    const save = vi.fn(); const acknowledge = vi.fn();
    await expect(reconcilePendingMessages({ messages: [message], processed: [], save, acknowledge, active: () => false })).rejects.toThrow('stopped');
    expect(save).not.toHaveBeenCalled(); expect(acknowledge).not.toHaveBeenCalled();
  });
});