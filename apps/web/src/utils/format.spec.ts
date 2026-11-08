import { describe, expect, it } from 'vitest';
import { errorText, formatPrice, formatDateTime } from './format';

describe('format utilities', () => {
  it('renders valid dates and preserves unavailable dates as missing data', () => {
    for (const value of [undefined, null, '', 'invalid'])
      expect(formatDateTime(value)).toBe('Date unavailable');
    const value = '2026-10-17T08:00:00Z';
    expect(formatDateTime(value)).toBe(
      new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value)),
    );
  });
  it('formats free and paid USD courses consistently', () => {
    expect(formatPrice(0)).toBe('Free');
    expect(formatPrice(324_750)).toBe('324.750\u00a0₫');
  });

  it('returns safe fallback copy for unknown errors', () => {
    expect(errorText(new Error('Upload failed.'))).toBe('Upload failed.');
    expect(errorText('failure')).toBe('Something went wrong.');
  });
});
