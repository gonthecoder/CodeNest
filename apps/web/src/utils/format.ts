const vnd = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
});

export const formatVnd = (amount: number) => vnd.format(amount);

export const formatPrice = (amount: number) =>
  amount === 0 ? 'Free' : formatVnd(amount);

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong.';

export const formatDateTime = (value?: string | null) =>
  value && Number.isFinite(new Date(value).getTime())
    ? new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : 'Date unavailable';
