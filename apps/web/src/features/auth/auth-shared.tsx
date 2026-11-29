import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../api';
import { type RegistrationResult } from '../../auth';
import { Alert } from '../../components/ui/Feedback';

type AuthCapabilities = { google: boolean; smtp: boolean };

export const useAuthCapabilities = () =>
  useQuery({
    queryKey: ['auth-capabilities'],
    queryFn: () => request<AuthCapabilities>('/auth/capabilities'),
  });

export function AuthLayout({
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

export function PasswordInput({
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

export function VerificationDelivery({
  result,
}: {
  result: RegistrationResult;
}) {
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
