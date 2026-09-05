export const formatPrice = (cents: number, currency = 'USD') =>
  cents === 0
    ? 'Free'
    : new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(
        cents / 100,
      );

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong.';
