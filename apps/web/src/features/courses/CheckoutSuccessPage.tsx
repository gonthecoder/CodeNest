import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert } from '../../components/ui/Feedback';
import { errorText } from '../../utils/format';

type CheckoutStatus = {
  status: 'pending' | 'paid' | 'failed' | 'cancelled';
  enrolled: boolean;
  courseId: string;
  checkoutUrl?: string;
};

export function CheckoutSuccessPage() {
  const { token, user } = useAuth();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const sessionId = params.get('session_id');
  const outcome = params.get('outcome');
  const [endedSessionId, setEndedSessionId] = useState<string | null>(null);
  const keepChecking = Boolean(
    token && sessionId && endedSessionId !== sessionId,
  );
  const checkoutPath = `/payments/checkout/${encodeURIComponent(sessionId || '')}`;
  const queryKey = ['payment-status', user?.id, sessionId];
  const cancellation = useMutation({
    mutationFn: () =>
      request<CheckoutStatus>(`${checkoutPath}/cancel`, token, {
        method: 'POST',
      }),
    onSuccess: async (updated) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, updated);
    },
  });
  useEffect(() => {
    if (!keepChecking) return;
    const timeout = window.setTimeout(
      () => setEndedSessionId(sessionId),
      30_000,
    );
    return () => window.clearTimeout(timeout);
  }, [keepChecking, sessionId]);
  const {
    data: status,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: () => request<CheckoutStatus>(`${checkoutPath}/status`, token),
    enabled: Boolean(token && sessionId),
    retry: false,
    refetchInterval: (query) =>
      keepChecking &&
      !cancellation.isPending &&
      !query.state.error &&
      query.state.data?.status === 'pending'
        ? 3000
        : false,
  });
  const paid = status?.status === 'paid' && status.enrolled;
  const pending = status?.status === 'pending';
  const cancelled = status?.status === 'cancelled';
  const cancelUnconfirmed = pending && cancellation.data?.status === 'pending';
  const checkoutUrl =
    pending &&
    !cancellation.isPending &&
    !cancelUnconfirmed &&
    outcome !== 'success'
      ? status.checkoutUrl
      : undefined;
  const title = paid
    ? 'Payment confirmed'
    : cancelled
      ? 'Order cancelled'
      : checkoutUrl
        ? 'Continue your payment'
        : 'Verifying payment';
  let message = 'CodeNest will open the course once SePay confirms payment.';
  if (!sessionId) message = 'The checkout reference is missing.';
  else if (paid) message = 'Your course is ready.';
  else if (cancelled)
    message =
      'SePay confirmed cancellation. You can start a new order from the course.';
  else if (cancellation.isPending)
    message = 'Waiting for SePay to confirm cancellation…';
  else if (cancelUnconfirmed)
    message =
      'SePay is still verifying this order. Check again before trying to cancel it.';
  else if (isFetching && !status) message = 'Checking this payment…';
  else if (checkoutUrl)
    message =
      'Continue with this order, or cancel it before starting a new one.';
  else if (pending && outcome !== 'success')
    message =
      'Check again for the checkout link, or return to the course to retry this order.';

  return (
    <Page>
      <div className="empty-state">
        {paid && <CheckCircle2 size={40} aria-hidden="true" />}
        <h1>{title}</h1>
        <p>SePay Sandbox · Simulated payment</p>
        {(error || cancellation.error) && (
          <Alert>{errorText(error || cancellation.error)}</Alert>
        )}
        <p role="status">{message}</p>
        <div className="action-row">
          {checkoutUrl && (
            <a className="button" href={checkoutUrl}>
              Continue to SePay
            </a>
          )}
          {paid ? (
            <Link className="button" to={`/courses/${status.courseId}/learn`}>
              Start course
            </Link>
          ) : status?.courseId ? (
            <Link
              className={checkoutUrl ? 'button secondary' : 'button'}
              to={`/courses/${status.courseId}`}
            >
              Back to course
            </Link>
          ) : (
            <Link className="button" to="/learning">
              Open my learning
            </Link>
          )}
          {!paid && !cancelled && (
            <button
              className="button secondary"
              type="button"
              disabled={
                !token || !sessionId || isFetching || cancellation.isPending
              }
              onClick={() => refetch()}
            >
              Check again
            </button>
          )}
          {pending && (
            <button
              className="button secondary"
              type="button"
              disabled={cancellation.isPending}
              onClick={() => cancellation.mutate()}
            >
              Cancel order
            </button>
          )}
        </div>
      </div>
    </Page>
  );
}
