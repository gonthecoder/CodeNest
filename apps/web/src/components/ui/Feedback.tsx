import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, LoaderCircle, X } from 'lucide-react';

export function Loading() {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <LoaderCircle className="loading-icon" aria-hidden="true" />
      <div>
        <strong>Gathering your learning space</strong>
        <span>This should only take a moment.</span>
      </div>
    </div>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div className="alert" role="alert">
      <AlertCircle size={19} aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

type ToastProps = {
  message: string;
  tone: 'success' | 'error';
  onDismiss: () => void;
};

export function ToastRegion({ children }: { children: ReactNode }) {
  return createPortal(
    <div className="toast-region">{children}</div>,
    document.body,
  );
}

export function Toast(props: ToastProps) {
  if (!props.message) return null;
  return (
    <ToastRegion>
      <ToastMessage {...props} />
    </ToastRegion>
  );
}

export function ToastMessage({ message, tone, onDismiss }: ToastProps) {
  const [leaving, setLeaving] = useState(false);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (!message) return;
    setLeaving(false);
    const visibleFor = tone === 'success' ? 4_000 : 5_000;
    const fade = window.setTimeout(() => setLeaving(true), visibleFor);
    const dismiss = window.setTimeout(
      () => dismissRef.current(),
      visibleFor + 240,
    );
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(dismiss);
    };
  }, [message, tone]);

  if (!message) return null;
  const Icon = tone === 'success' ? CheckCircle2 : AlertCircle;
  const label = tone === 'success' ? 'Success' : 'Error';

  return (
    <div
      className={`feedback-toast ${tone}${leaving ? ' is-leaving' : ''}`}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
    >
      <Icon className="feedback-toast-icon" size={21} aria-hidden="true" />
      <span className="feedback-toast-copy">
        <strong>{label}</strong>
        <span>{message}</span>
      </span>
      <button
        className="feedback-toast-close"
        type="button"
        aria-label={`Dismiss ${label.toLowerCase()} message`}
        onClick={onDismiss}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      {icon && (
        <span className="empty-state-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <div>
        <h2>{title}</h2>
        <p>{children}</p>
      </div>
      {action}
    </div>
  );
}
