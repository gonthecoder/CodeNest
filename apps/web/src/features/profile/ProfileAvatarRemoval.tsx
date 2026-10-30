import { useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { request } from '../../api';
import { useAuth, type User } from '../../auth';
import { Modal } from '../../components/ui/Modal';
import { Alert } from '../../components/ui/Feedback';
import { errorText } from '../../utils/format';

export function ProfileAvatarRemoval({
  uploading,
  removing,
  onRemovingChange,
}: {
  uploading: boolean;
  removing: boolean;
  onRemovingChange: (value: boolean) => void;
}) {
  const { user, token, setSession } = useAuth();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  if (!user?.hasAvatar) return null;

  const openConfirmation = () => {
    if (uploading || removing) return;
    setError('');
    setConfirming(true);
  };

  const removeAvatar = async () => {
    if (uploading || removing) return;
    onRemovingChange(true);
    setError('');
    try {
      const updated = await request<User>('/me/avatar', token, {
        method: 'DELETE',
      });
      setSession(token || '', updated);
      await queryClient.invalidateQueries({
        queryKey: ['public-profile', user.id],
      });
      setConfirming(false);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      onRemovingChange(false);
    }
  };

  return (
    <>
      <button
        className="button danger"
        type="button"
        disabled={uploading || removing}
        onClick={openConfirmation}
      >
        <Trash2 size={17} aria-hidden="true" />
        {uploading ? 'Upload in progress…' : 'Remove photo'}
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
          {error && <Alert>{error}</Alert>}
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
    </>
  );
}
