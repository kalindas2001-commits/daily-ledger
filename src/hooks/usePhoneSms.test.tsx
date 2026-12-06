import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { PhoneSmsProvider, usePhoneSms } from './usePhoneSms';

const mocks = vi.hoisted(() => ({ permission: 'granted', register: vi.fn(), consent: vi.fn(), read: vi.fn(), collection: vi.fn(), request: vi.fn(), known: vi.fn(), refresh: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' } }) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, options: { defaultValue: string }) => options.defaultValue }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('@/hooks/useMoneyCapture', () => ({ useMoneyCapture: () => ({
  sources: { data: [{ kind: 'sms', enabled: true, consented_at: '2026-12-06' }], isPending: false, isError: false },
  consent: { mutateAsync: mocks.consent }, register: { mutateAsync: mocks.register }, loadPhoneRecords: mocks.known, refresh: mocks.refresh,
}) }));
vi.mock('@/lib/capture/nativeSms', () => ({ nativeSmsAvailable: () => true, PhoneMessages: {
  checkPermissions: async () => ({ sms: mocks.permission }), requestPermissions: mocks.request,
  setCollection: mocks.collection, readMessages: mocks.read, readPending: async () => ({ messages: [] }), acknowledge: vi.fn(),
} }));
const message = { id: '42', sender: 'MTN MoMo', body: 'You received RWF 5000 from Charles. Ref: ABC12345 on 2026-12-06 06:10.', receivedAt: Date.parse('2026-12-06T06:11:00Z') };
const key = 'cungacash_sms_aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear(); mocks.permission = 'granted';
  mocks.request.mockImplementation(async () => ({ sms: mocks.permission }));
  mocks.collection.mockResolvedValue(undefined); mocks.register.mockResolvedValue('saved'); mocks.known.mockResolvedValue([]);
  mocks.read.mockImplementation(async (cursor: { after: number; afterId: string }) => ({ messages: [], cursor, hasMore: false }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
describe('Phone SMS import modes', () => {
  it('preserves queued background evidence on startup while checking Android permission', async () => {
    localStorage.setItem(`${key}_enabled`, 'true');
    const { result } = renderHook(usePhoneSms, { wrapper: PhoneSmsProvider });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(mocks.collection).toHaveBeenCalledWith({ enabled: true, owner: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' });
    expect(mocks.collection).not.toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });
  it('imports selected phone evidence in bulk without enabling automatic import or advancing its cursor', async () => {
    const { result } = renderHook(usePhoneSms, { wrapper: PhoneSmsProvider });
    await waitFor(() => expect(result.current.permission).toBe('granted'));
    await act(async () => { expect(await result.current.importSelected([message, { ...message, id: '43', body: message.body.replace('received', 'paid').replace('5000', '2500') }])).toBe(true); });
    expect(mocks.register).toHaveBeenCalledTimes(2);
    expect(mocks.register.mock.calls[0][0]).toMatchObject({ kind: 'sms', records: [{ direction: 'INCOME', amount_minor: 5000 }] });
    expect(mocks.register.mock.calls[1][0]).toMatchObject({ records: [{ direction: 'EXPENSE', amount_minor: 2500 }] });
    expect(result.current.enabled).toBe(false);
    expect(localStorage.getItem(`${key}_cursor`)).toBeNull();
    expect(mocks.collection).not.toHaveBeenCalledWith(expect.objectContaining({ enabled: true }));
  });
  it('starts automation with new messages and schedules checks every 60000 milliseconds', async () => {
    const interval = vi.spyOn(window, 'setInterval');
    const { result } = renderHook(usePhoneSms, { wrapper: PhoneSmsProvider });
    await waitFor(() => expect(result.current.permission).toBe('granted'));
    const before = Date.now();
    await act(async () => { await result.current.enableAutomatic(); });
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(mocks.read).toHaveBeenCalled());
    expect(mocks.read.mock.calls[0][0].after).toBeGreaterThanOrEqual(before);
    expect(interval).toHaveBeenCalledWith(expect.any(Function), 60000);
    expect(mocks.request).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(`${key}_enabled`)).toBe('true');
  });
  it('leaves automatic import off and uploads nothing if SMS permission is denied', async () => {
    mocks.permission = 'denied';
    const { result } = renderHook(usePhoneSms, { wrapper: PhoneSmsProvider });
    await act(async () => { await result.current.enableAutomatic(); });
    expect(result.current.enabled).toBe(false);
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.register).not.toHaveBeenCalled();
  });
  it('imports all history without switching on automation', async () => {
    mocks.read.mockResolvedValue({ messages: [message], cursor: { after: message.receivedAt, afterId: message.id }, hasMore: false });
    const { result } = renderHook(usePhoneSms, { wrapper: PhoneSmsProvider });
    await waitFor(() => expect(result.current.permission).toBe('granted'));
    await act(async () => { await result.current.importPhone(); });
    await waitFor(() => expect(mocks.register).toHaveBeenCalledTimes(1));
    expect(mocks.read.mock.calls[0][0]).toMatchObject({ after: 0, afterId: '0' });
    expect(result.current.enabled).toBe(false);
    expect(localStorage.getItem(`${key}_cursor`)).toBeNull();
  });
});