export const formatPrice = (cents: number, currency = 'USD') =>
  cents === 0
    ? 'Free'
    : new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(
        cents / 100,
      );

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong.';

export const formatDateTime = (value?: string | null) =>
  value && Number.isFinite(new Date(value).getTime())
    ? new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : 'Date unavailable';
