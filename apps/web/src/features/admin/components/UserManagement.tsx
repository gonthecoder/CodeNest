import { useQuery } from '@tanstack/react-query';
import { Search, Trash2, UserCheck, Users, UserX } from 'lucide-react';
import { useState } from 'react';
import { request } from '../../../api';
import { Alert, EmptyState, Loading } from '../../../components/ui/Feedback';
import { Modal } from '../../../components/ui/Modal';
import { errorText } from '../../../utils/format';
import { useSearchPaging } from './use-search-paging';

type UserGroup = 'student' | 'tutor';
type AccountStatus = '' | 'active' | 'deactivated';
type TutorApproval = '' | 'pending' | 'approved' | 'rejected';

type ManagedUser = {
  _id: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  role: 'student' | 'tutor';
  requestedRole: 'student' | 'tutor';
  tutorApproval: 'none' | 'pending' | 'approved' | 'rejected';
  skillLevel: 'beginner' | 'intermediate' | 'advanced';
  deactivated: boolean;
  createdAt: string;
};

type ManagedUsersResponse = {
  items: ManagedUser[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

type StatusConfirmation = {
  account: ManagedUser;
  action: 'deactivate' | 'reactivate';
};

const memberDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

export function UserManagement({
  token,
  busy,
  onTutorDecision,
  onStatusChange,
  onDelete,
}: {
  token: string | null;
  busy: string;
  onTutorDecision: (
    id: string,
    decision: 'approved' | 'rejected',
  ) => Promise<void>;
  onStatusChange: (
    id: string,
    action: 'deactivate' | 'reactivate',
  ) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}) {
  const [group, setGroup] = useState<UserGroup>('student');
  const [status, setStatus] = useState<AccountStatus>('');
  const [approval, setApproval] = useState<TutorApproval>('');
  const {
    searchDraft,
    setSearchDraft,
    search,
    page,
    setPage,
    submitSearch,
    clearSearch,
  } = useSearchPaging();
  const [confirmation, setConfirmation] = useState<StatusConfirmation | null>(
    null,
  );
  const [statusError, setStatusError] = useState(false);
  const [deleting, setDeleting] = useState<ManagedUser | null>(null);
  const [deleteError, setDeleteError] = useState(false);

  const usersQuery = useQuery({
    queryKey: ['admin-users', group, status, approval, search, page],
    queryFn: () => {
      const params = new URLSearchParams({
        group,
        page: String(page),
        limit: '8',
      });
      if (status) params.set('status', status);
      if (group === 'tutor' && approval) params.set('approval', approval);
      if (search) params.set('q', search);
      return request<ManagedUsersResponse>(`/admin/users?${params}`, token);
    },
    enabled: Boolean(token),
  });

  const data = usersQuery.data;
  const accounts = data?.items ?? [];
  const pagination = data?.pagination;

  const selectGroup = (nextGroup: UserGroup) => {
    setGroup(nextGroup);
    setApproval('');
    setPage(1);
  };

  const confirmStatus = async () => {
    if (!confirmation) return;
    setStatusError(false);
    if (await onStatusChange(confirmation.account._id, confirmation.action)) {
      setConfirmation(null);
      setPage(1);
    } else setStatusError(true);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteError(false);
    if (await onDelete(deleting._id)) {
      setDeleting(null);
      setPage(1);
    } else setDeleteError(true);
  };

  return (
    <section className="content-section user-management">
      <div className="section-heading compact">
        <div>
          <p className="eyebrow">Member access</p>
          <h2>User management</h2>
          <p>
            Find student and tutor accounts, review tutor access, or suspend an
            account, or permanently delete it together with its data.
          </p>
        </div>
        {pagination && (
          <span className="directory-count" aria-live="polite">
            {pagination.total}{' '}
            {pagination.total === 1
              ? group
              : group === 'student'
                ? 'students'
                : 'tutors'}
          </span>
        )}
      </div>

      <div className="user-directory-tabs" aria-label="User groups">
        <button
          type="button"
          aria-pressed={group === 'student'}
          className={group === 'student' ? 'active' : ''}
          onClick={() => selectGroup('student')}
        >
          Students
        </button>
        <button
          type="button"
          aria-pressed={group === 'tutor'}
          className={group === 'tutor' ? 'active' : ''}
          onClick={() => selectGroup('tutor')}
        >
          Tutors
        </button>
      </div>

      <div className="admin-user-filters">
        <form
          onSubmit={submitSearch}
          className="user-search-form"
          role="search"
        >
          <label htmlFor="admin-user-search">Search users</label>
          <div>
            <Search size={18} aria-hidden="true" />
            <input
              id="admin-user-search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Name or email"
              maxLength={80}
            />
          </div>
          <button className="button small secondary" type="submit">
            Search
          </button>
          {search && (
            <button
              className="button small ghost"
              type="button"
              onClick={clearSearch}
            >
              Clear
            </button>
          )}
        </form>

        <label>
          Account status
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as AccountStatus);
              setPage(1);
            }}
          >
            <option value="">All accounts</option>
            <option value="active">Active</option>
            <option value="deactivated">Deactivated</option>
          </select>
        </label>

        {group === 'tutor' && (
          <label>
            Tutor status
            <select
              value={approval}
              onChange={(event) => {
                setApproval(event.target.value as TutorApproval);
                setPage(1);
              }}
            >
              <option value="">All tutor statuses</option>
              <option value="pending">Pending review</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
        )}
      </div>

      {usersQuery.error && <Alert>{errorText(usersQuery.error)}</Alert>}

      {usersQuery.error ? null : usersQuery.isLoading ? (
        <Loading />
      ) : accounts.length ? (
        <>
          <div className="admin-user-list" aria-busy={usersQuery.isFetching}>
            <div className="admin-user-list-heading" aria-hidden="true">
              <span>Member</span>
              <span>Access</span>
              <span>Account</span>
              <span>Actions</span>
            </div>
            {accounts.map((account) => (
              <UserRow
                key={account._id}
                account={account}
                group={group}
                busy={busy}
                onTutorDecision={onTutorDecision}
                onDelete={() => {
                  setDeleteError(false);
                  setDeleting(account);
                }}
                onToggleStatus={() => {
                  setStatusError(false);
                  setConfirmation({
                    account,
                    action: account.deactivated ? 'reactivate' : 'deactivate',
                  });
                }}
              />
            ))}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <nav className="pagination" aria-label="User directory pages">
              <button
                className="button small secondary"
                type="button"
                disabled={page <= 1 || usersQuery.isFetching}
                onClick={() => setPage((value) => value - 1)}
              >
                Previous
              </button>
              <span>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <button
                className="button small secondary"
                type="button"
                disabled={
                  page >= pagination.totalPages || usersQuery.isFetching
                }
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </button>
            </nav>
          )}
        </>
      ) : (
        <EmptyState icon={<Users />} title={`No ${group}s found`}>
          Try changing the search or account filters.
        </EmptyState>
      )}

      <StatusDialog
        confirmation={confirmation}
        busy={busy}
        statusError={statusError}
        onClose={() => setConfirmation(null)}
        onConfirm={() => void confirmStatus()}
      />
      <DeleteDialog
        account={deleting}
        busy={busy}
        failed={deleteError}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}

function UserRow({
  account,
  group,
  busy,
  onTutorDecision,
  onToggleStatus,
  onDelete,
}: {
  account: ManagedUser;
  group: UserGroup;
  busy: string;
  onTutorDecision: (
    id: string,
    decision: 'approved' | 'rejected',
  ) => Promise<void>;
  onToggleStatus: () => void;
  onDelete: () => void;
}) {
  return (
    <article className="admin-user-row">
      <div className="user-identity">
        <span className="user-initial" aria-hidden="true">
          {account.displayName.charAt(0).toUpperCase()}
        </span>
        <span>
          <strong>{account.displayName}</strong>
          <small>{account.email}</small>
          <small>Joined {memberDate.format(new Date(account.createdAt))}</small>
        </span>
      </div>

      <div className="user-access-state">
        <span className="mobile-field-label">Access</span>
        {group === 'tutor' ? (
          <span className={`status-pill ${account.tutorApproval}`}>
            {account.tutorApproval === 'pending'
              ? 'pending review'
              : account.tutorApproval}
          </span>
        ) : (
          <span className="status-pill">student</span>
        )}
        <small>{account.skillLevel} level</small>
      </div>

      <div className="user-account-state">
        <span className="mobile-field-label">Account</span>
        <span
          className={`status-pill ${account.deactivated ? 'deactivated' : 'approved'}`}
        >
          {account.deactivated ? 'deactivated' : 'active'}
        </span>
        <small>
          {account.emailVerified ? 'Email verified' : 'Email unverified'}
        </small>
      </div>

      <div className="user-management-actions">
        {group === 'tutor' &&
          account.tutorApproval === 'pending' &&
          !account.deactivated && (
            <>
              <button
                className="button small"
                type="button"
                disabled={Boolean(busy)}
                onClick={() => onTutorDecision(account._id, 'approved')}
              >
                {busy === account._id ? 'Working…' : 'Approve'}
              </button>
              <button
                className="button small secondary"
                type="button"
                disabled={Boolean(busy)}
                onClick={() => onTutorDecision(account._id, 'rejected')}
              >
                Reject
              </button>
            </>
          )}
        <button
          className={`button small ${account.deactivated ? 'secondary' : 'ghost'}`}
          type="button"
          disabled={Boolean(busy)}
          onClick={onToggleStatus}
        >
          {account.deactivated ? (
            <UserCheck size={16} aria-hidden="true" />
          ) : (
            <UserX size={16} aria-hidden="true" />
          )}
          {account.deactivated ? 'Reactivate' : 'Deactivate'}
        </button>
        <button
          className="button small danger"
          type="button"
          disabled={Boolean(busy)}
          onClick={onDelete}
        >
          <Trash2 size={16} aria-hidden="true" />
          Delete
        </button>
      </div>
    </article>
  );
}

function StatusDialog({
  confirmation,
  busy,
  statusError,
  onClose,
  onConfirm,
}: {
  confirmation: StatusConfirmation | null;
  busy: string;
  statusError: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={Boolean(confirmation)}
      title={
        confirmation?.action === 'deactivate'
          ? 'Deactivate account?'
          : 'Reactivate account?'
      }
      onClose={() => !busy && onClose()}
    >
      {confirmation && (
        <>
          <p>
            {confirmation.action === 'deactivate'
              ? `${confirmation.account.displayName} will be blocked from signing in, and active refresh sessions will be revoked. Their current access token may remain valid for up to 15 minutes.`
              : `${confirmation.account.displayName} will be able to sign in again. Previously revoked sessions will stay signed out.`}
          </p>
          {statusError && (
            <Alert>
              The account status could not be changed. Please try again.
            </Alert>
          )}
          <div className="action-row modal-actions">
            <button
              className="button small secondary"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => onClose()}
            >
              Cancel
            </button>
            <button
              className={`button small ${confirmation.action === 'deactivate' ? 'danger' : ''}`}
              type="button"
              disabled={Boolean(busy)}
              onClick={onConfirm}
            >
              {busy === confirmation.account._id
                ? 'Working…'
                : confirmation.action === 'deactivate'
                  ? 'Deactivate account'
                  : 'Reactivate account'}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function DeleteDialog({
  account,
  busy,
  failed,
  onClose,
  onConfirm,
}: {
  account: ManagedUser | null;
  busy: string;
  failed: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [typed, setTyped] = useState('');
  const close = () => {
    setTyped('');
    onClose();
  };
  return (
    <Modal
      open={Boolean(account)}
      title="Delete user permanently?"
      onClose={() => !busy && close()}
    >
      {account && (
        <>
          <p>
            {account.displayName} and everything linked to them will be erased
            and cannot be recovered: enrolments, progress, certificates,
            reviews, quiz attempts, community questions, answers, comments and
            votes, notifications and uploaded files.
            {account.role === 'tutor' &&
              ' Their courses are deleted too, including every learner’s enrolment and progress in them.'}{' '}
            Payment records are kept.
          </p>
          <label className="delete-confirm-field">
            <span>
              Type <strong>{account.email}</strong> to confirm
            </span>
            <input
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
            />
          </label>
          {failed && (
            <Alert>The user could not be deleted. Please try again.</Alert>
          )}
          <div className="action-row modal-actions">
            <button
              className="button small secondary"
              type="button"
              disabled={Boolean(busy)}
              onClick={close}
            >
              Cancel
            </button>
            <button
              className="button small danger"
              type="button"
              disabled={Boolean(busy) || typed !== account.email}
              onClick={onConfirm}
            >
              {busy === account._id ? 'Deleting…' : 'Delete permanently'}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
