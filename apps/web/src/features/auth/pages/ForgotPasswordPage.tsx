import { ArrowRight } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../../api';
import { Page } from '../../../components/layout/AppShell';
import { Alert } from '../../../components/ui/Feedback';
import { errorText } from '../../../utils/format';
import { AuthLayout } from '../auth-shared';

type PasswordResetRequestResult = { message: string; resetUrl?: string };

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
