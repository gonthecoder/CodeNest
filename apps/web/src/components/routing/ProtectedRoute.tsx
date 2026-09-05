import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth, type User } from '../../auth';
import { Page } from '../layout/AppShell';
import { Loading } from '../ui/Feedback';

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
    return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}
