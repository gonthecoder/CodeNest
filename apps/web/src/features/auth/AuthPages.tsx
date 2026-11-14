import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  LoaderCircle,
} from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiUrl, request } from '../../api';
import { useAuth, type RegistrationResult, type User } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert } from '../../components/ui/Feedback';
import { errorText } from '../../utils/format';

type AuthCapabilities = { google: boolean; smtp: boolean };
type PasswordResetRequestResult = { message: string; resetUrl?: string };

const useAuthCapabilities = () =>
  useQuery({
    queryKey: ['auth-capabilities'],
    queryFn: () => request<AuthCapabilities>('/auth/capabilities'),
  });

export function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [email, setEmail] = useState('');
  const [resendMessage, setResendMessage] = useState<RegistrationResult | null>(
    null,
  );
  const { data: capabilities } = useAuthCapabilities();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError('');
    setNeedsVerification(false);
    setIsSubmitting(true);
    try {
      const nextEmail = String(data.get('email'));
      setEmail(nextEmail);
      await signIn(nextEmail, String(data.get('password')));
      navigate('/learning');
    } catch (caught) {
      const message = errorText(caught);
      setError(message);
      setNeedsVerification(message === 'Verify your email before signing in.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Page>
      <AuthLayout
        title="Welcome back"
        copy="Sign in to take part in the CodeNest learning community."
      >
        <form className="form-card" onSubmit={submit} aria-busy={isSubmitting}>
          {error && <Alert>{error}</Alert>}
          <label>
            Email
            <input
              type="email"
              name="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              onChange={(event) => {
                setEmail(event.target.value);
                setNeedsVerification(false);
                setResendMessage(null);
              }}
            />
          </label>
          <PasswordInput
            id="login-password"
            name="password"
            label="Password"
            autoComplete="current-password"
            placeholder="Enter your password"
          />
          <div className="form-help-row">
            <Link to="/forgot-password">Forgot password?</Link>
          </div>
          <button className="button" disabled={isSubmitting}>
            {isSubmitting ? 'Signing you in…' : 'Sign in'}{' '}
            {!isSubmitting && <ArrowRight size={18} />}
          </button>
          <div className="form-divider">
            <span>or</span>
          </div>
          {capabilities?.google ? (
            <a className="google-button" href={apiUrl('/auth/google')}>
              Continue with Google
            </a>
          ) : (
            <button className="google-button" type="button" disabled>
              Google sign-in is not configured
            </button>
          )}
          {needsVerification && capabilities?.smtp && (
            <button
              className="button ghost small"
              type="button"
              disabled={isResending}
              onClick={async () => {
                setIsResending(true);
                setError('');
                try {
                  setResendMessage(
                    await request<RegistrationResult>(
                      '/auth/resend-verification',
                      null,
                      { method: 'POST', body: JSON.stringify({ email }) },
                    ),
                  );
                } catch (caught) {
                  setError(errorText(caught));
                } finally {
                  setIsResending(false);
                }
              }}
            >
              {isResending
                ? 'Requesting verification…'
                : 'Resend verification email'}
            </button>
          )}
          {resendMessage && <VerificationDelivery result={resendMessage} />}
          <p className="form-footnote">
            New here? <Link to="/register">Create an account</Link>.
          </p>
        </form>
      </AuthLayout>
    </Page>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const [message, setMessage] = useState<RegistrationResult | null>(null);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [requestedRole, setRequestedRole] = useState<'student' | 'tutor'>(
    'student',
  );
  const [skillLevel, setSkillLevel] = useState<User['skillLevel']>('beginner');
  const { data: capabilities } = useAuthCapabilities();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setMessage(null);
    setIsSubmitting(true);
    try {
      setMessage(await register(Object.fromEntries(data)));
      form.reset();
      setRequestedRole('student');
      setSkillLevel('beginner');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Page>
      <AuthLayout
        title="Create your learning space"
        copy="Start as a student or apply to become a tutor. Tutor accounts require admin approval."
      >
        <form className="form-card" onSubmit={submit} aria-busy={isSubmitting}>
          {message && <VerificationDelivery result={message} />}
          {error && <Alert>{error}</Alert>}
          <label>
            Display name
            <input
              name="displayName"
              required
              minLength={2}
              maxLength={80}
              autoComplete="name"
              placeholder="How should we address you?"
            />
          </label>
          <label>
            Email
            <input
              type="email"
              name="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
            />
          </label>
          <PasswordInput
            id="register-password"
            name="password"
            label="Password"
            hint="At least 10 characters"
            minLength={10}
            autoComplete="new-password"
            placeholder="Create a secure password"
          />
          <label>
            I am joining as
            <select
              name="requestedRole"
              value={requestedRole}
              onChange={(event) =>
                setRequestedRole(event.target.value as 'student' | 'tutor')
              }
            >
              <option value="student">Student</option>
              <option value="tutor">Tutor (approval required)</option>
            </select>
          </label>
          <label>
            Self-reported programming level
            <select
              name="skillLevel"
              value={skillLevel}
              aria-describedby="register-skill-level-hint"
              onChange={(event) =>
                setSkillLevel(event.target.value as User['skillLevel'])
              }
            >
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </label>
          <p className="field-support" id="register-skill-level-hint">
            This is your starting level based on your own experience. CodeNest
            may offer skill assessments to help evaluate your abilities later.
          </p>
          <button className="button" disabled={isSubmitting}>
            {isSubmitting ? 'Creating your account…' : 'Create account'}{' '}
            {!isSubmitting && <ArrowRight size={18} />}
          </button>
          <div className="form-divider">
            <span>or</span>
          </div>
          {capabilities?.google ? (
            <a
              className="google-button"
              href={apiUrl(
                `/auth/google?${new URLSearchParams({ requestedRole, skillLevel })}`,
              )}
            >
              Continue with Google as{' '}
              {requestedRole === 'tutor' ? 'Tutor' : 'Student'}
            </a>
          ) : (
            <button className="google-button" type="button" disabled>
              Google registration is not configured
            </button>
          )}
          <p className="form-footnote">
            Already have an account? <Link to="/login">Sign in</Link>.
          </p>
        </form>
      </AuthLayout>
    </Page>
  );
}

function AuthLayout({
  title,
  copy,
  children,
}: {
  title: string;
  copy: string;
  children: ReactNode;
}) {
  return (
    <div className="auth-layout">
      <section>
        <p className="eyebrow">CodeNest community</p>
        <h1>{title}</h1>
        <p>{copy}</p>
        <ul>
          <li>
            <CheckCircle2 aria-hidden="true" /> Accessible learning journeys
          </li>
          <li>
            <CheckCircle2 aria-hidden="true" /> Tutor-governed AI assessments
          </li>
          <li>
            <CheckCircle2 aria-hidden="true" /> Clear recommendation evidence
          </li>
        </ul>
      </section>
      <div>{children}</div>
    </div>
  );
}

export function VerifyEmailPage() {
  const [state, setState] = useState('Verifying your email…');
  const [status, setStatus] = useState<'pending' | 'success' | 'error'>(
    'pending',
  );
  const [token] = useState(() =>
    new URLSearchParams(window.location.search).get('token'),
  );
  useEffect(() => {
    window.history.replaceState(null, '', '/verify-email');
    if (token)
      request<{ message: string }>('/auth/verify-email', null, {
        method: 'POST',
        body: JSON.stringify({ token }),
      })
        .then((result) => {
          setState(result.message);
          setStatus('success');
        })
        .catch((error) => {
          setState(errorText(error));
          setStatus('error');
        });
    else {
      setState('This verification link is missing a token.');
      setStatus('error');
    }
  }, [token]);
  return (
    <Page>
      <div className="empty-state">
        <h1>Email verification</h1>
        {status === 'error' ? (
          <Alert>{state}</Alert>
        ) : (
          <>
            {status === 'success' ? (
              <CheckCircle2 size={36} aria-hidden="true" />
            ) : (
              <LoaderCircle className="loading-icon" aria-hidden="true" />
            )}
            <p role="status">{state}</p>
          </>
        )}
        <Link className="button" to="/login">
          Go to sign in
        </Link>
      </div>
    </Page>
  );
}

export function ForgotPasswordPage() {
  const [result, setResult] = useState<PasswordResetRequestResult | null>(null);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setResult(null);
    setIsSubmitting(true);
    try {
      setResult(
        await request<PasswordResetRequestResult>(
          '/auth/forgot-password',
          null,
          {
            method: 'POST',
            body: JSON.stringify({ email: String(data.get('email')) }),
          },
        ),
      );
      form.reset();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Page>
      <AuthLayout
        title="Recover your account"
        copy="Request a private, time-limited link to choose a new password."
      >
        <form className="form-card" onSubmit={submit} aria-busy={isSubmitting}>
          {result && (
            <div className="success-message" role="status">
              <p>{result.message}</p>
              {result.resetUrl && (
                <a className="button small" href={result.resetUrl}>
                  Open development reset link
                </a>
              )}
            </div>
          )}
          {error && <Alert>{error}</Alert>}
          <label>
            Email
            <input
              type="email"
              name="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
            />
          </label>
          <p className="field-support">
            For privacy, CodeNest shows the same confirmation whether or not the
            email is registered.
          </p>
          <button className="button" disabled={isSubmitting}>
            {isSubmitting ? 'Sending reset link…' : 'Send reset link'}{' '}
            {!isSubmitting && <ArrowRight size={18} aria-hidden="true" />}
          </button>
          <p className="form-footnote">
            Remembered your password? <Link to="/login">Return to sign in</Link>
            .
          </p>
        </form>
      </AuthLayout>
    </Page>
  );
}

export function ResetPasswordPage() {
  const [token] = useState(() =>
    new URLSearchParams(window.location.search).get('token'),
  );
  const [message, setMessage] = useState('');
  const [error, setError] = useState(
    token ? '' : 'This password reset link is missing a token.',
  );
  const [confirmationError, setConfirmationError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    window.history.replaceState(null, '', '/reset-password');
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get('password'));
    const confirmation = String(data.get('passwordConfirmation'));
    setError('');
    setMessage('');
    setConfirmationError('');
    if (password !== confirmation) {
      setConfirmationError('The password confirmation does not match.');
      const confirmationInput = form.elements.namedItem('passwordConfirmation');
      if (confirmationInput instanceof HTMLInputElement)
        confirmationInput.focus();
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await request<{ message: string }>(
        '/auth/reset-password',
        null,
        {
          method: 'POST',
          body: JSON.stringify({ token, password }),
        },
      );
      setMessage(result.message);
      form.reset();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Page>
      <AuthLayout
        title="Choose a new password"
        copy="Use at least 10 characters. After the change, other signed-in sessions will be closed."
      >
        {message ? (
          <div className="form-card auth-completion" role="status">
            <CheckCircle2 size={36} aria-hidden="true" />
            <h2>Password updated</h2>
            <p>{message}</p>
            <Link className="button" to="/login">
              Continue to sign in
            </Link>
          </div>
        ) : (
          <form
            className="form-card"
            onSubmit={submit}
            aria-busy={isSubmitting}
          >
            {error && <Alert>{error}</Alert>}
            <PasswordInput
              id="new-password"
              name="password"
              label="New password"
              hint="At least 10 characters"
              minLength={10}
              autoComplete="new-password"
              placeholder="Create a secure password"
            />
            <PasswordInput
              id="password-confirmation"
              name="passwordConfirmation"
              label="Confirm new password"
              minLength={10}
              autoComplete="new-password"
              placeholder="Enter the same password again"
              error={confirmationError}
              onChange={() => setConfirmationError('')}
            />
            <button className="button" disabled={isSubmitting || !token}>
              {isSubmitting ? 'Updating password…' : 'Update password'}{' '}
              {!isSubmitting && <ArrowRight size={18} aria-hidden="true" />}
            </button>
            <p className="form-footnote">
              Need another link?{' '}
              <Link to="/forgot-password">Request a new reset link</Link>.
            </p>
          </form>
        )}
      </AuthLayout>
    </Page>
  );
}

function PasswordInput({
  id,
  name,
  label,
  hint,
  minLength,
  autoComplete,
  placeholder,
  error,
  onChange,
}: {
  id: string;
  name: string;
  label: string;
  hint?: string;
  minLength?: number;
  autoComplete: string;
  placeholder: string;
  error?: string;
  onChange?: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      {hint && (
        <span className="field-hint" id={hintId}>
          {hint}
        </span>
      )}
      <div className="password-input">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          name={name}
          required
          minLength={minLength}
          autoComplete={autoComplete}
          placeholder={placeholder}
          aria-describedby={describedBy}
          aria-invalid={Boolean(error)}
          onChange={onChange}
        />
        <button
          type="button"
          aria-label={
            visible
              ? `Hide ${label.toLowerCase()}`
              : `Show ${label.toLowerCase()}`
          }
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? (
            <EyeOff size={18} aria-hidden="true" />
          ) : (
            <Eye size={18} aria-hidden="true" />
          )}
        </button>
      </div>
      {error && (
        <span className="field-error" id={errorId} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export function GoogleCallbackPage() {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [message, setMessage] = useState('Completing Google sign-in…');
  const [failed, setFailed] = useState(false);
  const [callback] = useState(() => ({
    token: new URLSearchParams(window.location.hash.slice(1)).get(
      'access_token',
    ),
    error: new URLSearchParams(window.location.search).get('error'),
  }));
  useEffect(() => {
    window.history.replaceState(null, '', '/auth/callback');
    if (callback.error) {
      setMessage(googleErrorMessage(callback.error));
      setFailed(true);
      return;
    }
    if (!callback.token) {
      setMessage('Google did not return an access token.');
      setFailed(true);
      return;
    }
    request<User>('/me', callback.token)
      .then((user) => {
        setSession(callback.token || '', user);
        navigate('/learning', { replace: true });
      })
      .catch((error) => {
        setMessage(errorText(error));
        setFailed(true);
      });
  }, [callback, navigate, setSession]);
  return (
    <Page>
      <div className="empty-state">
        <h1>Google sign-in</h1>
        {failed ? <Alert>{message}</Alert> : <p role="status">{message}</p>}
        {callback.error === 'email_verification_delivery_failed' ? (
          <a className="button" href={apiUrl('/auth/google')}>
            Try Google again
          </a>
        ) : failed ? (
          <Link className="button" to="/login">
            Return to sign in
          </Link>
        ) : null}
      </div>
    </Page>
  );
}

export function googleErrorMessage(code: string) {
  const messages: Record<string, string> = {
    oauth_cancelled: 'Google sign-in was cancelled. You can try again.',
    account_requires_password:
      'This account must be accessed with its existing email and password.',
    account_unavailable:
      'This CodeNest account is unavailable. Contact an administrator if you need help.',
    email_verification_required:
      'Check your email for a CodeNest verification link. After verifying, return and continue with Google.',
    email_verification_delivery_failed:
      'Your Google account was linked, but CodeNest could not send the verification email. Continue with Google again to retry delivery.',
    google_unavailable:
      'Google sign-in is temporarily unavailable. Try again or use email and password.',
    invalid_google_response:
      'Google sign-in could not be verified. Start the sign-in process again.',
  };
  return messages[code] || messages.invalid_google_response;
}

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

function VerificationDelivery({ result }: { result: RegistrationResult }) {
  if (result.verificationDelivery === 'failed')
    return (
      <div className="auth-delivery-recovery">
        <Alert>{result.message}</Alert>
        <div className="action-row">
          {result.verificationUrl && (
            <a className="button small" href={result.verificationUrl}>
              Verify development account
            </a>
          )}
          <Link className="button secondary small" to="/login">
            Return to sign in
          </Link>
        </div>
      </div>
    );
  return (
    <div className="success-message" role="status">
      <p>{result.message}</p>
      {result.verificationUrl && (
        <a className="button small" href={result.verificationUrl}>
          Verify development account
        </a>
      )}
    </div>
  );
}
