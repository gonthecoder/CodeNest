import { ArrowRight } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiUrl, request } from '../../../api';
import { useAuth, type RegistrationResult } from '../../../auth';
import { Page } from '../../../components/layout/AppShell';
import { Alert } from '../../../components/ui/Feedback';
import { errorText } from '../../../utils/format';
import {
  AuthLayout,
  PasswordInput,
  useAuthCapabilities,
  VerificationDelivery,
} from '../auth-shared';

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
