import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth, type User } from '../../auth';
import { Page } from '../layout/AppShell';
import { Loading } from '../ui/Feedback';
import { RouteErrorPage } from '../errors/RouteErrorPage';

export function ProtectedRoute({
  children,
  roles,
}: {
  children: ReactNode;
  roles?: User['role'][];
}) {
  const { user, loading } = useAuth();
  if (loading)
    return (
      <Page>
        <Loading />
      </Page>
    );
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role))
    return <RouteErrorPage status={403} />;
  return <>{children}</>;
}
