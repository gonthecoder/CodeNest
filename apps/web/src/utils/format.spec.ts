import { describe, expect, it } from 'vitest';
import { errorText, formatPrice } from './format';

describe('format utilities', () => {
  it('formats free and paid USD courses consistently', () => {
    expect(formatPrice(0)).toBe('Free');
    expect(formatPrice(1299)).toBe('$12.99');
  });

  it('returns safe fallback copy for unknown errors', () => {
    expect(errorText(new Error('Upload failed.'))).toBe('Upload failed.');
    expect(errorText('failure')).toBe('Something went wrong.');
  });
});
