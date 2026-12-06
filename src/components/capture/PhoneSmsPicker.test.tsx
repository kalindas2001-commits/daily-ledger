import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import PhoneSmsPicker from './PhoneSmsPicker';
import { captureTranslations } from '@/lib/capture/translations';
const mocks = vi.hoisted(() => ({ read: vi.fn(), importSelected: vi.fn(), known: vi.fn() }));
vi.mock('@/hooks/usePhoneSms', () => ({ usePhoneSms: () => ({ range: 'all', running: false, importSelected: mocks.importSelected, user: { id: 'owner' }, error: '' }) }));
vi.mock('@/hooks/useMoneyCapture', () => ({ useMoneyCapture: () => ({ loadPhoneRecords: mocks.known }) }));
vi.mock('@/lib/capture/nativeSms', () => ({ PhoneMessages: { readMessages: mocks.read } }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => captureTranslations.en[key.replace('capture.', '') as keyof typeof captureTranslations.en] ?? key }) }));
const income = { id: '10', sender: 'MTN MoMo', body: 'You received RWF 5000 from Charles. Ref: ABC12345 on 2026-12-06 06:10.', receivedAt: Date.parse('2026-12-06T06:11:00Z') };
const expense = { ...income, id: '11', body: 'You paid RWF 2500 to a shop. Ref: DEF12345 on 2026-12-06 07:10.' };
beforeEach(() => {
  vi.clearAllMocks(); mocks.known.mockResolvedValue([]); mocks.importSelected.mockResolvedValue(true);
  mocks.read.mockResolvedValue({ messages: [income, expense], cursor: { after: expense.receivedAt, afterId: '11' }, hasMore: false });
});
afterEach(cleanup);
describe('Phone bulk selection', () => {
  it('uploads only checked SMS from the actual phone reader', async () => {
    const close = vi.fn();
    render(<PhoneSmsPicker open onOpenChange={close} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'MTN MoMo 11' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import selected (1)' }));
    await waitFor(() => expect(mocks.importSelected).toHaveBeenCalledWith([expense]));
    expect(close).toHaveBeenCalledWith(false);
    expect(mocks.read).toHaveBeenCalledWith({ after: 0, afterId: '0', limit: 100 });
  });
  it('selects multiple loaded messages together and preserves selection when import fails', async () => {
    mocks.importSelected.mockResolvedValue(false);
    const close = vi.fn();
    render(<PhoneSmsPicker open onOpenChange={close} />);
    await screen.findByRole('checkbox', { name: 'MTN MoMo 11' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all loaded' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import selected (2)' }));
    await waitFor(() => expect(mocks.importSelected).toHaveBeenCalledWith([income, expense]));
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: 'MTN MoMo 10' })).toBeChecked();
  });
  it('uses the next phone cursor for additional batches without losing earlier choices', async () => {
    mocks.read.mockResolvedValueOnce({ messages: [income], cursor: { after: income.receivedAt, afterId: '10' }, hasMore: true });
    render(<PhoneSmsPicker open onOpenChange={vi.fn()} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'MTN MoMo 10' }));
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('checkbox', { name: 'MTN MoMo 11' });
    expect(mocks.read.mock.calls[1][0]).toEqual({ after: income.receivedAt, afterId: '10', limit: 100 });
    expect(screen.getByRole('checkbox', { name: 'MTN MoMo 10' })).toBeChecked();
  });
});