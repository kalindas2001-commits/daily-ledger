import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CaptureImport from './CaptureImport';
import { captureTranslations } from '@/lib/capture/translations';

const mocks = vi.hoisted(() => ({ register: vi.fn(), consent: vi.fn(), enabled: true }));
vi.mock('@/hooks/useMoneyCapture', () => ({ useMoneyCapture: () => ({
  sources: { data: [{ kind: 'sms', enabled: mocks.enabled, consented_at: '2026-12-01' }], isPending: false, isError: false },
  consent: { mutateAsync: mocks.consent, isPending: false }, register: { mutateAsync: mocks.register, isPending: false },
}) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => captureTranslations.en[key.replace('capture.', '') as keyof typeof captureTranslations.en] ?? key }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

afterEach(cleanup);
beforeEach(() => { vi.clearAllMocks(); mocks.enabled = true; mocks.register.mockResolvedValue('job-id'); });
const text = 'MTN MoMo: You received RWF 25000 from Charles. Ref: AA1234 on 2026-12-01 09:30.\nAirtel Money: You paid RWF 5000. Ref: BB1234 on 2026-12-01 10:00.';

describe('Selected-message import', () => {
  it('saves both payments without selecting or requiring a software account', async () => {
    const imported = vi.fn();
    render(<CaptureImport onImported={imported} />);
    fireEvent.change(screen.getByLabelText('Selected payment messages'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Review import' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save to review inbox' }));
    await waitFor(() => expect(imported).toHaveBeenCalledTimes(1));
    expect(mocks.register.mock.calls[0][0]).toMatchObject({ kind: 'sms', text, records: [{ amount_minor: 25000, direction: 'INCOME' }, { amount_minor: 5000, direction: 'EXPENSE' }] });
    expect(mocks.register.mock.calls[0][0].accountId).toBeUndefined();
  });
  it('does not process or register messages before explicit source consent', () => {
    mocks.enabled = false;
    render(<CaptureImport onImported={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Selected payment messages'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Review import' }));
    expect(mocks.register).not.toHaveBeenCalled();
  });
  it('keeps input after a failed cloud save so retry does not lose selected messages', async () => {
    mocks.register.mockRejectedValueOnce(new Error('Connection unavailable'));
    const imported = vi.fn();
    render(<CaptureImport onImported={imported} />);
    fireEvent.change(screen.getByLabelText('Selected payment messages'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Review import' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save to review inbox' }));
    await waitFor(() => expect(mocks.register).toHaveBeenCalledTimes(1));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Save to review inbox' }));
    await waitFor(() => expect(imported).toHaveBeenCalledTimes(1));
    expect(mocks.register.mock.calls[1][0].text).toBe(text);
  });
});