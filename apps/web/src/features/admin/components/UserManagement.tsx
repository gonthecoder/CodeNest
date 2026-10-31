import { useQuery } from '@tanstack/react-query';
import { Search, UserCheck, Users, UserX } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { request } from '../../../api';
import { Alert, EmptyState, Loading } from '../../../components/ui/Feedback';
import { Modal } from '../../../components/ui/Modal';
import { errorText } from '../../../utils/format';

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
}) {
  const [group, setGroup] = useState<UserGroup>('student');
  const [status, setStatus] = useState<AccountStatus>('');
  const [approval, setApproval] = useState<TutorApproval>('');
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [confirmation, setConfirmation] = useState<StatusConfirmation | null>(
    null,
  );
  const [statusError, setStatusError] = useState(false);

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

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSearch(searchDraft.trim());
    setPage(1);
  };

  const clearSearch = () => {
    setSearchDraft('');
    setSearch('');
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

  return (
    <section className="content-section user-management">
      <div className="section-heading compact">
        <div>
          <p className="eyebrow">Member access</p>
          <h2>User management</h2>
          <p>
            Find student and tutor accounts, review tutor access, or suspend an
            account without deleting its learning history.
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
              <article className="admin-user-row" key={account._id}>
                <div className="user-identity">
                  <span className="user-initial" aria-hidden="true">
                    {account.displayName.charAt(0).toUpperCase()}
                  </span>
                  <span>
                    <strong>{account.displayName}</strong>
                    <small>{account.email}</small>
                    <small>
                      Joined {memberDate.format(new Date(account.createdAt))}
                    </small>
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
                    {account.emailVerified
                      ? 'Email verified'
                      : 'Email unverified'}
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
                          onClick={() =>
                            onTutorDecision(account._id, 'approved')
                          }
                        >
                          {busy === account._id ? 'Working…' : 'Approve'}
                        </button>
                        <button
                          className="button small secondary"
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() =>
                            onTutorDecision(account._id, 'rejected')
                          }
                        >
                          Reject
                        </button>
                      </>
                    )}
                  <button
                    className={`button small ${account.deactivated ? 'secondary' : 'ghost'}`}
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => {
                      setStatusError(false);
                      setConfirmation({
                        account,
                        action: account.deactivated
                          ? 'reactivate'
                          : 'deactivate',
                      });
                    }}
                  >
                    {account.deactivated ? (
                      <UserCheck size={16} aria-hidden="true" />
                    ) : (
                      <UserX size={16} aria-hidden="true" />
                    )}
                    {account.deactivated ? 'Reactivate' : 'Deactivate'}
                  </button>
                </div>
              </article>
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

      <Modal
        open={Boolean(confirmation)}
        title={
          confirmation?.action === 'deactivate'
            ? 'Deactivate account?'
            : 'Reactivate account?'
        }
        onClose={() => !busy && setConfirmation(null)}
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
                onClick={() => setConfirmation(null)}
              >
                Cancel
              </button>
              <button
                className={`button small ${confirmation.action === 'deactivate' ? 'danger' : ''}`}
                type="button"
                disabled={Boolean(busy)}
                onClick={confirmStatus}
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
    </section>
  );
}
