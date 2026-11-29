import { CheckCircle2, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../../api';
import { Page } from '../../../components/layout/AppShell';
import { Alert } from '../../../components/ui/Feedback';
import { errorText } from '../../../utils/format';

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
