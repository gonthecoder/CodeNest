import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { request } from '../../api';
import { useAuth, type User } from '../../auth';
import { Modal } from '../../components/ui/Modal';
import { errorText } from '../../utils/format';

export function ProfileAvatarRemoval() {
  const { user, token, setSession } = useAuth();
  const [target, setTarget] = useState<Element | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const findTarget = () =>
      setTarget(document.querySelector('.profile-masthead-actions'));

    findTarget();
    const observer = new MutationObserver(findTarget);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  if (!user?.hasAvatar || !target) return null;

  const removeAvatar = async () => {
    setRemoving(true);
    setError('');
    try {
      const updated = await request<User>('/me/avatar', token, {
        method: 'DELETE',
      });
      setSession(token || '', updated);
      setConfirming(false);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setRemoving(false);
    }
  };

  return createPortal(
    <>
      <button
        className="button danger"
        type="button"
        disabled={removing}
        onClick={() => setConfirming(true)}
      >
        <Trash2 size={17} aria-hidden="true" />
        Remove photo
      </button>
      <Modal
        open={confirming}
        title="Remove profile photo?"
        onClose={() => !removing && setConfirming(false)}
      >
        <div className="modal-form">
          <p>
            Your current profile photo will be removed and your default avatar
            will be shown instead.
          </p>
          {error ? <p className="error-message">{error}</p> : null}
          <div className="action-row">
            <button
              className="button secondary"
              type="button"
              disabled={removing}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
            <button
              className="button danger"
              type="button"
              disabled={removing}
              onClick={removeAvatar}
            >
              {removing ? 'Removing…' : 'Remove photo'}
            </button>
          </div>
        </div>
      </Modal>
    </>,
    target,
  );
}
