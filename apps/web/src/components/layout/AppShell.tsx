import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, BookOpenCheck, CircleHelp, Code2, HeartHandshake, LayoutDashboard, LogOut, Menu, MessageSquare, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useAuth } from '../../auth';

export function AppShell({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const logout = async () => { await signOut(); navigate('/'); };
  useEffect(() => setOpen(false), [location.pathname]);

  const navClass = ({ isActive }: { isActive: boolean }) => isActive ? 'nav-link active' : 'nav-link';

  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="site-header"><div className="container nav-row">
      <Link className="brand" to="/" aria-label="CodeNest home"><span className="brand-mark"><Code2 size={20} aria-hidden="true" /></span><span><strong>CodeNest</strong><small>Learn together</small></span></Link>
      <button className="icon-button mobile-menu" type="button" aria-label={open ? 'Close navigation' : 'Open navigation'} aria-expanded={open} aria-controls="main-navigation" onClick={() => setOpen(value => !value)}>{open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}</button>
      <nav id="main-navigation" className={open ? 'nav-links is-open' : 'nav-links'} aria-label="Main navigation">
        <NavLink className={navClass} to="/questions"><MessageSquare size={18} aria-hidden="true" /> Community</NavLink>
        <NavLink className={navClass} to="/courses"><BookOpen size={18} aria-hidden="true" /> Courses</NavLink>
        <NavLink className={navClass} to="/quizzes"><CircleHelp size={18} aria-hidden="true" /> Assessments</NavLink>
        {user ? <>
          <NavLink className={navClass} to="/dashboard"><LayoutDashboard size={18} aria-hidden="true" /> Dashboard</NavLink>
          <NavLink className={navClass} to="/learning"><BookOpenCheck size={18} aria-hidden="true" /> My learning</NavLink>
          {user.role === 'tutor' && <NavLink className={navClass} to="/studio"><Sparkles size={18} aria-hidden="true" /> Tutor studio</NavLink>}
          {user.role === 'admin' && <NavLink className={navClass} to="/admin"><ShieldCheck size={18} aria-hidden="true" /> Admin</NavLink>}
          <Link className="avatar-link" to="/profile" aria-label={`Open ${user.displayName}'s profile`}><span>{user.displayName.slice(0, 1).toUpperCase()}</span><span className="avatar-copy"><strong>{user.displayName.split(' ')[0]}</strong><small>{user.role}</small></span></Link>
          <button className="text-button" type="button" onClick={logout}><LogOut size={17} aria-hidden="true" /> <span>Sign out</span></button>
        </> : <div className="nav-auth"><Link className="sign-in-link" to="/login">Sign in</Link><Link className="button small" to="/register">Create account</Link></div>}
      </nav>
    </div></header>
    <main id="main-content" tabIndex={-1}>{children}</main>
    <footer className="site-footer"><div className="container footer-grid"><div><Link className="footer-brand" to="/"><span className="brand-mark"><Code2 size={18} aria-hidden="true" /></span>CodeNest</Link><p>A welcoming place to ask, practise, and grow your coding confidence.</p></div><div className="footer-note"><HeartHandshake size={20} aria-hidden="true" /><span>Recommendations are transparent study suggestions—never grades or access decisions.</span></div></div></footer>
  </div>;
}

export function Page({ children }: { children: ReactNode }) {
  return <AppShell><div className="container page">{children}</div></AppShell>;
}
