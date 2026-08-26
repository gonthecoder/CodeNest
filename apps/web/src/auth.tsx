import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { request } from "./api";

export type User = {
  id: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  role: "student" | "tutor" | "admin";
  requestedRole: "student" | "tutor";
  tutorApproval: string;
  followedTags: string[];
  skillLevel: "beginner" | "intermediate" | "advanced";
  shortBio: string;
  institution: string;
  fieldOfStudy: string;
  areasOfExpertise: string[];
  hasAvatar: boolean;
  avatarUrl?: string;
};
export type RegistrationResult = {
  message: string;
  verificationDelivery?: "sent" | "failed";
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
  refresh: () => Promise<void>;
};
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const refreshStarted = useRef(false);
  const setSession = useCallback((accessToken: string, nextUser: User) => {
    setToken(accessToken);
    setUser(nextUser);
  }, []);
  const refresh = useCallback(async () => {
    const session = await request<{ accessToken: string; user: User }>(
      "/auth/refresh",
      null,
      { method: "POST" },
    );
    setSession(session.accessToken, session.user);
  }, [setSession]);
  useEffect(() => {
    if (refreshStarted.current) return;
    refreshStarted.current = true;
    refresh()
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [refresh]);
  const value = useMemo<AuthState>(
    () => ({
      user,
      token,
      loading,
      setSession,
      refresh,
      async signIn(email, password) {
        const session = await request<{ accessToken: string; user: User }>(
          "/auth/login",
          null,
          { method: "POST", body: JSON.stringify({ email, password }) },
        );
        setSession(session.accessToken, session.user);
      },
      async register(data) {
        return request<RegistrationResult>("/auth/register", null, {
          method: "POST",
          body: JSON.stringify(data),
        });
      },
      async signOut() {
        await request("/auth/logout", null, { method: "POST" }).catch(
          () => undefined,
        );
        setToken(null);
        setUser(null);
      },
    }),
    [user, token, loading, refresh, setSession],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
