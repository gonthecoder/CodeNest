import { ArrowRight } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiUrl } from '../../../api';
import { useAuth, type RegistrationResult, type User } from '../../../auth';
import { Page } from '../../../components/layout/AppShell';
import { Alert } from '../../../components/ui/Feedback';
import { errorText } from '../../../utils/format';
import {
  AuthLayout,
  PasswordInput,
  useAuthCapabilities,
  VerificationDelivery,
} from '../auth-shared';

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
