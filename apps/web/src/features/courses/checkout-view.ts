export type CheckoutStatus = {
  status: 'pending' | 'paid' | 'failed' | 'cancelled';
  enrolled: boolean;
  courseId: string;
  checkoutUrl?: string;
};

export type CheckoutViewInput = {
  sessionId: string | null;
  /** `outcome` query parameter SePay appends when it redirects back. */
  outcome: string | null;
  status?: CheckoutStatus;
  isFetching: boolean;
  cancelling: boolean;
  cancelResult?: CheckoutStatus;
};

/** Everything the checkout result page shows, derived from the payment state. */
export function checkoutView({
  sessionId,
  outcome,
  status,
  isFetching,
  cancelling,
  cancelResult,
}: CheckoutViewInput) {
  const paid = status?.status === 'paid' && status.enrolled;
  const pending = status?.status === 'pending';
  const cancelled = status?.status === 'cancelled';
  // SePay answered the cancel request but has not released the order yet.
  const cancelUnconfirmed = pending && cancelResult?.status === 'pending';
  const checkoutUrl =
    pending && !cancelling && !cancelUnconfirmed && outcome !== 'success'
      ? status.checkoutUrl
      : undefined;

  const title = paid
    ? 'Payment confirmed'
    : cancelled
      ? 'Order cancelled'
      : checkoutUrl
        ? 'Continue your payment'
        : 'Verifying payment';

  const message = (() => {
    if (!sessionId) return 'The checkout reference is missing.';
    if (paid) return 'Your course is ready.';
    if (cancelled)
      return 'SePay confirmed cancellation. You can start a new order from the course.';
    if (cancelling) return 'Waiting for SePay to confirm cancellation…';
    if (cancelUnconfirmed)
      return 'SePay is still verifying this order. Check again before trying to cancel it.';
    if (isFetching && !status) return 'Checking this payment…';
    if (checkoutUrl)
      return 'Continue with this order, or cancel it before starting a new one.';
    if (pending && outcome !== 'success')
      return 'Check again for the checkout link, or return to the course to retry this order.';
    return 'CodeNest will open the course once SePay confirms payment.';
  })();

  const courseLink = paid
    ? {
        to: `/courses/${status.courseId}/learn`,
        label: 'Start course',
        primary: true,
      }
    : status?.courseId
      ? {
          to: `/courses/${status.courseId}`,
          label: 'Back to course',
          primary: !checkoutUrl,
        }
      : { to: '/learning', label: 'Open my learning', primary: true };

  return {
    paid,
    title,
    message,
    checkoutUrl,
    courseLink,
    canCheckAgain: !paid && !cancelled,
    canCancel: pending,
  };
}
