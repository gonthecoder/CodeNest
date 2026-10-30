import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  BookOpenCheck,
  CircleHelp,
  HeartHandshake,
  LibraryBig,
  LogOut,
  Menu,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth';
import { NotificationBell } from '../../features/notifications/NotificationBell';

export function AppShell({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const logout = async () => {
    await signOut();
    navigate('/');
  };
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(false);
      menuRef.current?.focus();
    };
    const closeOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !navRef.current?.contains(event.target) &&
        !menuRef.current?.contains(event.target)
      )
        setOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    document.addEventListener('pointerdown', closeOutside);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [open]);
  useEffect(() => {
    document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [location.pathname]);

  const navClass = ({ isActive }: { isActive: boolean }) =>
    isActive ? 'nav-link active' : 'nav-link';

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header className="site-header">
        <div className="institution-strip">
          <div className="container">
            <span>CodeNest Institute for Computing Education</span>
            <span>Open learning environment</span>
          </div>
        </div>
        <div className="container nav-row">
          <Link className="brand" to="/" aria-label="CodeNest home">
            <span className="brand-mark">
              <LibraryBig size={20} aria-hidden="true" />
            </span>
            <span>
              <strong>CodeNest</strong>
              <small>Academic learning community</small>
            </span>
          </Link>
          <button
            ref={menuRef}
            className="icon-button mobile-menu"
            type="button"
            aria-label={open ? 'Close navigation' : 'Open navigation'}
            aria-expanded={open}
            aria-controls="main-navigation"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
          <nav
            ref={navRef}
            id="main-navigation"
            className={open ? 'nav-links is-open' : 'nav-links'}
            aria-label="Main navigation"
          >
            <NavLink className={navClass} to="/questions">
              <MessageSquare size={18} aria-hidden="true" /> Knowledge forum
            </NavLink>
            <NavLink className={navClass} to="/courses">
              <BookOpen size={18} aria-hidden="true" /> Course catalogue
            </NavLink>
            <NavLink className={navClass} to="/quizzes">
              <CircleHelp size={18} aria-hidden="true" /> Assessments
            </NavLink>
            {user ? (
              <>
                <NavLink className={navClass} to="/learning">
                  <BookOpenCheck size={18} aria-hidden="true" /> My learning
                </NavLink>
                {user.role === 'tutor' && (
                  <NavLink className={navClass} to="/studio">
                    <Sparkles size={18} aria-hidden="true" /> Tutor studio
                  </NavLink>
                )}
                {user.role === 'admin' && (
                  <NavLink className={navClass} to="/admin">
                    <ShieldCheck size={18} aria-hidden="true" /> Admin
                  </NavLink>
                )}
                <NotificationBell />
                <Link
                  className="avatar-link"
                  to="/profile"
                  aria-label={`Open ${user.displayName}'s profile`}
                >
                  <span>{user.displayName.slice(0, 1).toUpperCase()}</span>
                  <span className="avatar-copy">
                    <strong>{user.displayName.split(' ')[0]}</strong>
                    <small>{user.role}</small>
                  </span>
                </Link>
                <button
                  className="text-button sign-out-button"
                  type="button"
                  aria-label="Sign out"
                  title="Sign out"
                  onClick={logout}
                >
                  <LogOut size={18} aria-hidden="true" />
                  <span className="sign-out-label">Sign out</span>
                </button>
              </>
            ) : (
              <div className="nav-auth">
                <Link className="sign-in-link" to="/login">
                  Sign in
                </Link>
                <Link className="button small secondary" to="/register">
                  Register
                </Link>
              </div>
            )}
          </nav>
        </div>
      </header>
      <main id="main-content" tabIndex={-1}>
        {children}
      </main>
      <footer className="site-footer">
        <div className="container footer-grid">
          <div>
            <Link className="footer-brand" to="/">
              <span className="brand-mark">
                <LibraryBig size={18} aria-hidden="true" />
              </span>
              CodeNest
            </Link>
            <p>
              An open academic community for the study and practice of computer
              science.
            </p>
          </div>
          <div className="footer-note">
            <HeartHandshake size={20} aria-hidden="true" />
            <span>
              Learning recommendations are transparent study guidance—not grades
              or access decisions.
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return (
    <AppShell>
      <div className="container page">{children}</div>
    </AppShell>
  );
}
