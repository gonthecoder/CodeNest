import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert } from '../../components/ui/Feedback';
import { errorText } from '../../utils/format';
import { checkoutView, type CheckoutStatus } from './checkout-view';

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
  const view = checkoutView({
    sessionId,
    outcome,
    status,
    isFetching,
    cancelling: cancellation.isPending,
    cancelResult: cancellation.data,
  });

  return (
    <Page>
      <div className="empty-state">
        {view.paid && <CheckCircle2 size={40} aria-hidden="true" />}
        <h1>{view.title}</h1>
        <p>SePay Sandbox · Simulated payment</p>
        {(error || cancellation.error) && (
          <Alert>{errorText(error || cancellation.error)}</Alert>
        )}
        <p role="status">{view.message}</p>
        <div className="action-row">
          {view.checkoutUrl && (
            <a className="button" href={view.checkoutUrl}>
              Continue to SePay
            </a>
          )}
          <Link
            className={view.courseLink.primary ? 'button' : 'button secondary'}
            to={view.courseLink.to}
          >
            {view.courseLink.label}
          </Link>
          {view.canCheckAgain && (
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
          {view.canCancel && (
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
