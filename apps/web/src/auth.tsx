import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { request, type ApiError } from './api';
import {
  discardComprehensiveDraft,
  discardComprehensiveDraftForOtherOwner,
} from './features/assessment/comprehensive-draft';
import {
  LEARNING_DATA_CLEARS,
  type ClearLearningScope,
} from './features/profile/learning-data';

export type User = {
  id: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  role: 'student' | 'tutor' | 'admin';
  requestedRole: 'student' | 'tutor';
  tutorApproval: string;
  followedTags: string[];
  skillLevel: 'beginner' | 'intermediate' | 'advanced';
  learningGoal?: string;
  shortBio: string;
  institution: string;
  fieldOfStudy: string;
  areasOfExpertise: string[];
  hasAvatar: boolean;
  avatarUrl?: string;
};
export type RegistrationResult = {
  message: string;
  verificationDelivery?: 'sent' | 'failed';
  verificationUrl?: string;
};
type AuthState = {
  user: User | null;
  token: string | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  register: (data: Record<string, unknown>) => Promise<RegistrationResult>;
  signOut: () => Promise<void>;
  setSession: (token: string, user: User) => void;
  captureSession: () => () => boolean;
  updateProfile: (fields: Record<string, unknown>) => Promise<User | undefined>;
  clearLearningData: (
    scope: ClearLearningScope,
  ) => Promise<{ message: string; sessionCurrent: () => boolean } | undefined>;
  refresh: () => Promise<string | undefined>;
};
type Session = { accessToken: string; user: User };
const AuthContext = createContext<AuthState | null>(null);

export const shouldClearSession = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  (error as ApiError).status === 401;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const refreshStarted = useRef(false);
  const identity = useRef<{ id: string; role: User['role'] } | null>(null);
  const authVersion = useRef(0);
  const profileRevision = useRef(0);
  const refreshPromise = useRef<Promise<string | undefined> | null>(null);
  const setSessionUser = useCallback(
    (nextUser: User) => {
      const previous = identity.current;
      discardComprehensiveDraftForOtherOwner(nextUser.id);
      if (
        previous &&
        (previous.id !== nextUser.id || previous.role !== nextUser.role)
      ) {
        authVersion.current += 1;
        queryClient.clear();
      }
      identity.current = { id: nextUser.id, role: nextUser.role };
      setUser(nextUser);
    },
    [queryClient],
  );
  const setSession = useCallback(
    (accessToken: string, nextUser: User) => {
      setToken(accessToken);
      setSessionUser(nextUser);
    },
    [setSessionUser],
  );
  const hydrateUser = useCallback(async (session: Session) => {
    return request<User>('/me', session.accessToken).catch(() => session.user);
  }, []);
  const clearSession = useCallback(() => {
    authVersion.current += 1;
    identity.current = null;
    refreshPromise.current = null;
    discardComprehensiveDraft();
    queryClient.clear();
    setToken(null);
    setUser(null);
  }, [queryClient]);
  const refresh = useCallback(() => {
    if (refreshPromise.current) return refreshPromise.current;
    const version = authVersion.current;
    const revision = profileRevision.current;
    const pending = request<Session>('/auth/refresh', null, {
      method: 'POST',
    })
      .then(async (session) => {
        if (version !== authVersion.current) return;
        const hydratedUser = await hydrateUser(session);
        if (version === authVersion.current) {
          // Retain a profile saved after this refresh started.
          if (
            revision !== profileRevision.current &&
            identity.current?.id === hydratedUser.id &&
            identity.current.role === hydratedUser.role
          )
            setToken(session.accessToken);
          else setSession(session.accessToken, hydratedUser);
          return session.accessToken;
        }
      })
      .catch((error: unknown) => {
        if (version === authVersion.current && shouldClearSession(error))
          clearSession();
        throw error;
      })
      .finally(() => {
        if (refreshPromise.current === pending) refreshPromise.current = null;
      });
    refreshPromise.current = pending;
    return pending;
  }, [clearSession, hydrateUser, setSession]);
  useEffect(() => {
    if (refreshStarted.current) return;
    refreshStarted.current = true;
    refresh()
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [refresh]);
  useEffect(() => {
    if (!token) return;
    const timer = window.setTimeout(
      () => {
        refresh().catch(() => undefined);
      },
      14 * 60 * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [refresh, token]);
  const ownerId = user?.id;
  const role = user?.role;
  const captureSession = useCallback(() => {
    const version = authVersion.current;
    return () =>
      version === authVersion.current &&
      identity.current?.id === ownerId &&
      identity.current?.role === role;
  }, [ownerId, role]);
  const value = useMemo<AuthState>(
    () => ({
      user,
      token,
      loading,
      setSession,
      captureSession,
      refresh,
      async updateProfile(fields) {
        if (!user || !token) return;
        const current = captureSession();
        if (!current()) return;
        try {
          const updated = await request<User>('/me', token, {
            method: 'PATCH',
            body: JSON.stringify(fields),
          });
          if (!current()) return;
          profileRevision.current += 1;
          setSessionUser(updated);
          return updated;
        } catch (error) {
          if (current()) throw error;
        }
      },
      async clearLearningData(scope) {
        if (!user || !token) return;
        const sessionCurrent = captureSession();
        if (!sessionCurrent()) return;
        try {
          const { message } = await request<{ message: string }>(
            `/me/learning-data/${scope}`,
            token,
            { method: 'DELETE' },
          );
          if (sessionCurrent()) {
            profileRevision.current += 1;
            setUser((current) =>
              current && sessionCurrent()
                ? {
                    ...current,
                    learningGoal: '',
                    ...(LEARNING_DATA_CLEARS[scope].subjects
                      ? { followedTags: [] }
                      : {}),
                  }
                : current,
            );
          }
          return { message, sessionCurrent };
        } catch (error) {
          if (sessionCurrent()) throw error;
        }
      },
      async signIn(email, password) {
        authVersion.current += 1;
        const version = authVersion.current;
        const session = await request<Session>('/auth/login', null, {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        const hydratedUser = await hydrateUser(session);
        if (version === authVersion.current)
          setSession(session.accessToken, hydratedUser);
      },
      async register(data) {
        return request<RegistrationResult>('/auth/register', null, {
          method: 'POST',
          body: JSON.stringify(data),
        });
      },
      async signOut() {
        const logout = request('/auth/logout', null, { method: 'POST' });
        clearSession();
        await logout.catch(() => undefined);
      },
    }),
    [
      user,
      token,
      loading,
      refresh,
      hydrateUser,
      setSession,
      setSessionUser,
      clearSession,
      captureSession,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
