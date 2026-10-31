import { SearchX, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Page } from '../layout/AppShell';

export function RouteErrorPage({ status }: { status: 403 | 404 }) {
  const forbidden = status === 403;
  const Icon = forbidden ? ShieldAlert : SearchX;
  return (
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            <Icon size={18} aria-hidden="true" /> {status}
          </p>
          <h1>
            {forbidden
              ? "You don't have access to this page"
              : 'Page not found'}
          </h1>
          <p>
            {forbidden
              ? 'Your account does not have permission to open this workspace.'
              : 'This page may have moved, or the address may be incorrect.'}
          </p>
        </div>
      </div>
      <Link className="button" to={forbidden ? '/learning' : '/'}>
        {forbidden ? 'Go to My Learning' : 'Back to home'}
      </Link>
    </Page>
  );
}
