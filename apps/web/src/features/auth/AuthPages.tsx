import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiUrl, request } from '../../api';
import { useAuth, type RegistrationResult, type User } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert } from '../../components/ui/Feedback';
import { errorText } from '../../utils/format';

type AuthCapabilities = { google: boolean; smtp: boolean };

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
      navigate('/dashboard');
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
          <label>
            Password
            <input
              type="password"
              name="password"
              required
              autoComplete="current-password"
              placeholder="Enter your password"
            />
          </label>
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
          <label>
            Password <span className="field-hint">At least 10 characters</span>
            <input
              type="password"
              name="password"
              required
              minLength={10}
              autoComplete="new-password"
              placeholder="Create a secure password"
            />
          </label>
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
            Current confidence
            <select name="skillLevel" defaultValue="beginner">
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </label>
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
                `/auth/google?requestedRole=${encodeURIComponent(requestedRole)}`,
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
        .then((result) => setState(result.message))
        .catch((error) => setState(errorText(error)));
    else setState('This verification link is missing a token.');
  }, [token]);
  return (
    <Page>
      <div className="empty-state">
        <CheckCircle2 size={36} aria-hidden="true" />
        <h1>Email verification</h1>
        <p aria-live="polite">{state}</p>
        <Link className="button" to="/login">
          Go to sign in
        </Link>
      </div>
    </Page>
  );
}

export function GoogleCallbackPage() {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [message, setMessage] = useState('Completing Google sign-in…');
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
      return;
    }
    if (!callback.token) {
      setMessage('Google did not return an access token.');
      return;
    }
    request<User>('/me', callback.token)
      .then((user) => {
        setSession(callback.token || '', user);
        navigate('/dashboard', { replace: true });
      })
      .catch((error) => setMessage(errorText(error)));
  }, [callback, navigate, setSession]);
  return (
    <Page>
      <div className="empty-state">
        <p role="status">{message}</p>
        {callback.error === 'email_verification_delivery_failed' ? (
          <a className="button" href={apiUrl('/auth/google')}>
            Try Google again
          </a>
        ) : callback.error ? (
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

export function CheckoutSuccessPage() {
  const { token } = useAuth();
  const [params] = useSearchParams();
  const sessionId = params.get('session_id');
  const {
    data: status,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ['payment-status', sessionId],
    queryFn: () =>
      request<{ status: string; enrolled: boolean; courseId: string }>(
        `/payments/checkout/${encodeURIComponent(sessionId || '')}/status`,
        token,
      ),
    enabled: Boolean(token && sessionId),
    refetchInterval: (query) => (query.state.data?.enrolled ? false : 3000),
  });
  return (
    <Page>
      <div className="empty-state">
        <CheckCircle2 size={40} aria-hidden="true" />
        <h1>Checkout returned successfully</h1>
        <p>
          Course access is granted only after the signed Stripe webhook confirms
          payment.
        </p>
        {error && <Alert>{errorText(error)}</Alert>}
        <p role="status">
          {isFetching
            ? 'Checking this payment…'
            : status?.enrolled
              ? 'Payment confirmed. Your course is ready.'
              : sessionId
                ? 'Payment confirmation is still processing.'
                : 'The checkout session identifier is missing.'}
        </p>
        <div className="action-row">
          {status?.enrolled ? (
            <Link className="button" to={`/courses/${status.courseId}/learn`}>
              Start course
            </Link>
          ) : (
            <Link className="button" to="/learning">
              Open my learning
            </Link>
          )}
          <button
            className="button secondary"
            type="button"
            disabled={!sessionId}
            onClick={() => refetch()}
          >
            Check again
          </button>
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
