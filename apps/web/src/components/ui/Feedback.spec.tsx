import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toast } from './Feedback';

describe('Toast', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it.each([
    ['success', 'Profile updated.', 'Success'],
    ['error', 'Update failed.', 'Error'],
  ] as const)(
    'renders %s feedback with a semantic label',
    (tone, message, label) => {
      render(<Toast message={message} tone={tone} onDismiss={vi.fn()} />);

      expect(
        screen.getByRole(tone === 'error' ? 'alert' : 'status'),
      ).toHaveClass(tone);
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.getByText(message)).toBeInTheDocument();
    },
  );

  it.each([
    ['success', 4_000, 'status'],
    ['error', 5_000, 'alert'],
  ] as const)(
    'fades and dismisses %s feedback automatically',
    (tone, delay, role) => {
      vi.useFakeTimers();
      const onDismiss = vi.fn();
      render(
        <Toast message="Action feedback." tone={tone} onDismiss={onDismiss} />,
      );

      act(() => vi.advanceTimersByTime(delay));
      expect(screen.getByRole(role)).toHaveClass('is-leaving');
      act(() => vi.advanceTimersByTime(240));
      expect(onDismiss).toHaveBeenCalledOnce();
    },
  );

  it('can be dismissed manually', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    render(<Toast message="Saved." tone="success" onDismiss={onDismiss} />);

    await user.click(
      screen.getByRole('button', { name: 'Dismiss success message' }),
    );

    expect(onDismiss).toHaveBeenCalledOnce();
  });
});
