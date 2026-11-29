import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../../api';
import { Page } from '../../../components/layout/AppShell';
import { Alert } from '../../../components/ui/Feedback';
import { errorText } from '../../../utils/format';
import { AuthLayout, PasswordInput } from '../auth-shared';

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
