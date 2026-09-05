import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ProgressBar } from './ProgressBar';

afterEach(cleanup);

describe('ProgressBar', () => {
  it('clamps progress and exposes the bounded value to assistive technology', () => {
    render(<ProgressBar value={140} label="Course progress" />);
    const progress = screen.getByRole('progressbar', {
      name: 'Course progress',
    });
    expect(progress).toHaveAttribute('aria-valuenow', '100');
    expect(progress.firstElementChild).toHaveStyle({ width: '100%' });
    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('does not render negative progress', () => {
    render(<ProgressBar value={-10} label="Lesson progress" />);
    expect(
      screen.getByRole('progressbar', { name: 'Lesson progress' }),
    ).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByText('0%')).toBeInTheDocument();
  });
});
