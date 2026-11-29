import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiUrl, request } from '../../../api';
import { useAuth, type User } from '../../../auth';
import { Page } from '../../../components/layout/AppShell';
import { Alert } from '../../../components/ui/Feedback';
import { errorText } from '../../../utils/format';
import { googleErrorMessage } from '../auth-shared';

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
