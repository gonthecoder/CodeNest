import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppErrorBoundary } from './AppErrorBoundary';

function BrokenComponent(): never {
  throw new Error('sensitive render details');
}

describe('AppErrorBoundary', () => {
  it('shows a safe fallback for unexpected render errors', () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    render(
      <AppErrorBoundary>
        <BrokenComponent />
      </AppErrorBoundary>,
    );

    expect(screen.getByRole('alert').textContent).toContain(
      'Something went wrong.',
    );
    expect(screen.queryByText('sensitive render details')).toBeNull();
    expect(screen.getByRole('link', { name: 'Return home' })).toHaveAttribute(
      'href',
      '/',
    );
    consoleError.mockRestore();
  });
});
