import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Plus, ShieldCheck, Tags, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import {
  Alert,
  EmptyState,
  Loading,
  Toast,
} from '../../components/ui/Feedback';
import { Modal } from '../../components/ui/Modal';
import type { Author, Tag } from '../../types/models';
import { errorText } from '../../utils/format';
import { UserManagement } from './components/UserManagement';
import { CourseManagement } from './components/CourseManagement';

type TutorRequest = { _id: string; displayName: string; email: string };
type OpenReport = {
  _id: string;
  targetType: string;
  reason: string;
  reporterId: Author;
  context: { summary: string; href?: string };
};

export function AdminPage() {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pendingAction, setPendingAction] = useState('');
  const [reportToHide, setReportToHide] = useState<OpenReport | null>(null);

  const tutorsQuery = useQuery({
    queryKey: ['tutor-requests'],
    queryFn: () => request<TutorRequest[]>('/admin/tutor-requests', token),
    enabled: Boolean(token),
  });

  const reportsQuery = useQuery({
    queryKey: ['reports'],
    queryFn: () => request<OpenReport[]>('/admin/reports', token),
    enabled: Boolean(token),
  });

  const tagsQuery = useQuery({
    queryKey: ['admin-tags'],
    queryFn: () => request<Tag[]>('/admin/tags', token),
    enabled: Boolean(token),
  });

  const tutors = tutorsQuery.data ?? [];
  const reports = reportsQuery.data ?? [];
  const tags = tagsQuery.data ?? [];

  const run = async (
    key: string,
    work: () => Promise<unknown>,
    queryKey: string[],
    success: string,
  ) => {
    setPendingAction(key);
    setMessage('');
    setError('');

    try {
      await work();
      await queryClient.invalidateQueries({ queryKey });
      if (queryKey[0] === 'admin-tags')
        await queryClient.invalidateQueries({ queryKey: ['tags'] });
      setMessage(success);
      return true;
    } catch (caught) {
      setError(errorText(caught));
      return false;
    } finally {
      setPendingAction('');
    }
  };

  const decide = async (id: string, decision: 'approved' | 'rejected') => {
    await run(
      id,
      () =>
        request(`/admin/tutor-requests/${id}`, token, {
          method: 'PATCH',
          body: JSON.stringify({ decision }),
        }),
      ['tutor-requests'],
      `Tutor request ${decision}.`,
    );
    await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
  };

  const changeUserStatus = async (
    id: string,
    action: 'deactivate' | 'reactivate',
  ) => {
    const succeeded = await run(
      id,
      () =>
        request(`/admin/users/${id}/status`, token, {
          method: 'PATCH',
          body: JSON.stringify({ action }),
        }),
      ['admin-users'],
      `Account ${action === 'deactivate' ? 'deactivated' : 'reactivated'}.`,
    );
    await queryClient.invalidateQueries({ queryKey: ['tutor-requests'] });
    return succeeded;
  };

  const deleteUser = async (id: string) => {
    const succeeded = await run(
      id,
      () => request(`/admin/users/${id}`, token, { method: 'DELETE' }),
      ['admin-users'],
      'User and all related data deleted.',
    );
    await Promise.all(
      ['tutor-requests', 'admin-courses', 'reports'].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );
    return succeeded;
  };

  const moderate = (id: string, action: 'dismissed' | 'hidden') =>
    run(
      id,
      () =>
        request(`/admin/reports/${id}`, token, {
          method: 'PATCH',
          body: JSON.stringify({ action }),
        }),
      ['reports'],
      `Report ${action}.`,
    );

  return (
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>Keep CodeNest supportive and safe</h1>
          <p>
            Review access requests, moderate content with context, and maintain
            the controlled topic catalogue.
          </p>
        </div>
      </div>

      <Toast
        message={message}
        tone="success"
        onDismiss={() => setMessage('')}
      />
      <Toast
        message={reportToHide ? '' : error}
        tone="error"
        onDismiss={() => setError('')}
      />
      {tutorsQuery.error && (
        <Alert>
          Pending tutor requests could not be loaded.{' '}
          <button
            className="button small secondary"
            onClick={() => void tutorsQuery.refetch()}
          >
            Retry tutor summary
          </button>
        </Alert>
      )}
      <section
        className="workspace-summary"
        aria-label="Administration summary"
      >
        <div>
          <Users aria-hidden="true" />
          <span>
            <strong>{tutorsQuery.data ? tutors.length : '—'}</strong>
            <small>Pending tutors</small>
          </span>
        </div>

        <div>
          <ShieldCheck aria-hidden="true" />
          <span>
            <strong>{reportsQuery.data ? reports.length : '—'}</strong>
            <small>Open reports</small>
          </span>
        </div>

        <div>
          <Tags aria-hidden="true" />
          <span>
            <strong>
              {tagsQuery.data ? tags.filter((tag) => tag.active).length : '—'}
            </strong>
            <small>Active topics</small>
          </span>
        </div>
      </section>

      <UserManagement
        token={token}
        busy={pendingAction}
        onTutorDecision={decide}
        onStatusChange={changeUserStatus}
        onDelete={deleteUser}
      />

      <CourseManagement token={token} />

      <section className="content-section admin-panel">
        <div className="panel-heading amber">
          <span>
            <ShieldCheck aria-hidden="true" />
          </span>
          <div>
            <h2>Open reports</h2>
            <p>Inspect the reported content before dismissing or hiding it.</p>
          </div>
        </div>

        {reportsQuery.error && (
          <Alert>
            {errorText(reportsQuery.error)}{' '}
            <button
              className="button secondary small"
              onClick={() => void reportsQuery.refetch()}
            >
              Retry reports
            </button>
          </Alert>
        )}
        {reportsQuery.isLoading ? (
          <Loading />
        ) : reportsQuery.error && !reportsQuery.data ? null : reports.length ? (
          reports.map((item) => (
            <article className="report-card" key={item._id}>
              <div className="report-meta">
                <span className="status-pill">{item.targetType}</span>
                <span>
                  Reported by{' '}
                  {item.reporterId?.displayName || 'CodeNest member'}
                </span>
              </div>

              <strong>{item.reason}</strong>
              <blockquote>{item.context.summary}</blockquote>

              {item.context.href && (
                <Link to={item.context.href}>
                  Review in context <ArrowRight size={15} aria-hidden="true" />
                </Link>
              )}

              <div className="action-row">
                <button
                  className="button small secondary"
                  disabled={Boolean(pendingAction)}
                  onClick={() => moderate(item._id, 'dismissed')}
                >
                  {pendingAction === item._id ? 'Working…' : 'Dismiss'}
                </button>
                <button
                  className="button small danger"
                  disabled={Boolean(pendingAction)}
                  onClick={() => {
                    setError('');
                    setReportToHide(item);
                  }}
                >
                  Hide content
                </button>
              </div>
            </article>
          ))
        ) : (
          <EmptyState icon={<ShieldCheck />} title="No open reports">
            The moderation queue is clear.
          </EmptyState>
        )}
      </section>

      {tagsQuery.error && (
        <Alert>
          {errorText(tagsQuery.error)}{' '}
          <button
            className="button secondary small"
            onClick={() => void tagsQuery.refetch()}
          >
            Retry topics
          </button>
        </Alert>
      )}
      {tagsQuery.isLoading ? (
        <Loading />
      ) : (
        (!tagsQuery.error || tagsQuery.data) && (
          <TagCatalogue
            tags={tags}
            token={token}
            busy={pendingAction}
            setError={setError}
            run={run}
          />
        )
      )}
      <Modal
        open={Boolean(reportToHide)}
        title="Hide reported content?"
        onClose={() => !pendingAction && setReportToHide(null)}
      >
        <p>
          This content will be hidden from the community. Review it in context
          before confirming.
        </p>
        {error && <Alert>{error}</Alert>}
        <div className="action-row modal-actions">
          <button
            className="button secondary"
            disabled={Boolean(pendingAction)}
            onClick={() => setReportToHide(null)}
          >
            Cancel
          </button>
          <button
            className="button danger"
            disabled={Boolean(pendingAction)}
            onClick={async () => {
              if (reportToHide && (await moderate(reportToHide._id, 'hidden')))
                setReportToHide(null);
            }}
          >
            {pendingAction ? 'Hiding…' : 'Hide content'}
          </button>
        </div>
      </Modal>
    </Page>
  );
}

function TagCatalogue({
  tags,
  token,
  busy,
  setError,
  run,
}: {
  tags: Tag[];
  token: string | null;
  busy: string;
  setError: (value: string) => void;
  run: (
    key: string,
    work: () => Promise<unknown>,
    queryKey: string[],
    success: string,
  ) => Promise<boolean>;
}) {
  const [creating, setCreating] = useState(false);

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);

    const succeeded = await run(
      'create-tag',
      () =>
        request('/admin/tags', token, {
          method: 'POST',
          body: JSON.stringify(Object.fromEntries(data)),
        }),
      ['admin-tags'],
      'Topic created.',
    );

    if (succeeded) {
      form.reset();
      setCreating(false);
    }
  };

  return (
    <section className="content-section tag-catalogue">
      <div className="section-heading compact">
        <div>
          <p className="eyebrow">Controlled catalogue</p>
          <h2>Programming topics</h2>
          <p>
            Descriptions help learners choose accurate tags for questions and
            study signals.
          </p>
        </div>

        <button
          className="button secondary small"
          type="button"
          disabled={Boolean(busy)}
          onClick={() => setCreating((value) => !value)}
        >
          <Plus size={16} aria-hidden="true" />{' '}
          {creating ? 'Cancel' : 'New topic'}
        </button>
      </div>

      {creating && (
        <form className="tag-create-form" onSubmit={create}>
          <label>
            Name
            <input
              name="name"
              minLength={2}
              required
              disabled={Boolean(busy)}
            />
          </label>
          <label>
            Slug
            <input
              name="slug"
              minLength={2}
              pattern="[a-z0-9-]+"
              required
              disabled={Boolean(busy)}
            />
          </label>
          <label className="wide-field">
            Description
            <input
              name="description"
              minLength={4}
              maxLength={240}
              required
              disabled={Boolean(busy)}
            />
          </label>
          <button className="button" disabled={Boolean(busy)}>
            {busy === 'create-tag' ? 'Creating…' : 'Create topic'}
          </button>
        </form>
      )}

      <div className="tag-admin-list">
        {!tags.length && (
          <EmptyState icon={<Tags />} title="No topics yet">
            Create the first programming topic for courses and questions.
          </EmptyState>
        )}
        {tags.map((tag) => (
          <TagRow
            key={tag._id}
            tag={tag}
            token={token}
            busy={busy}
            setError={setError}
            run={run}
          />
        ))}
      </div>
    </section>
  );
}

function TagRow({
  tag,
  token,
  busy,
  setError,
  run,
}: {
  tag: Tag;
  token: string | null;
  busy: string;
  setError: (value: string) => void;
  run: (
    key: string,
    work: () => Promise<unknown>,
    queryKey: string[],
    success: string,
  ) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmingDisable, setConfirmingDisable] = useState(false);
  const [disableError, setDisableError] = useState(false);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError('');

    const succeeded = await run(
      tag._id,
      () =>
        request(`/admin/tags/${tag._id}`, token, {
          method: 'PATCH',
          body: JSON.stringify(Object.fromEntries(data)),
        }),
      ['admin-tags'],
      'Topic updated.',
    );

    if (succeeded) setEditing(false);
  };

  const toggle = () =>
    run(
      tag._id,
      () =>
        request(`/admin/tags/${tag._id}`, token, {
          method: 'PATCH',
          body: JSON.stringify({ active: !tag.active }),
        }),
      ['admin-tags'],
      `Topic ${tag.active ? 'disabled' : 'activated'}.`,
    );

  return editing ? (
    <form className="tag-admin-row editing" onSubmit={save}>
      <input
        name="name"
        disabled={Boolean(busy)}
        defaultValue={tag.name}
        required
        minLength={2}
        aria-label="Topic name"
      />
      <input
        name="slug"
        disabled={Boolean(busy)}
        defaultValue={tag.slug}
        required
        minLength={2}
        pattern="[a-z0-9-]+"
        aria-label="Topic slug"
      />
      <input
        name="description"
        disabled={Boolean(busy)}
        defaultValue={tag.description}
        required
        minLength={4}
        maxLength={240}
        aria-label="Topic description"
      />
      <div className="action-row">
        <button className="button small" disabled={Boolean(busy)}>
          {busy === tag._id ? 'Saving…' : 'Save'}
        </button>
        <button
          className="button secondary small"
          type="button"
          disabled={Boolean(busy)}
          onClick={() => setEditing(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  ) : (
    <div className="tag-admin-row">
      <div>
        <span className={tag.active ? 'status-pill approved' : 'status-pill'}>
          {tag.active ? 'active' : 'inactive'}
        </span>
        <strong>{tag.name}</strong>
        <small>{tag.slug}</small>
      </div>
      <p>{tag.description}</p>
      <div className="action-row">
        <button
          className="button secondary small"
          type="button"
          onClick={() => setEditing(true)}
        >
          Edit
        </button>
        <button
          className="button ghost small"
          type="button"
          disabled={Boolean(busy)}
          onClick={() => {
            if (tag.active) {
              setDisableError(false);
              setConfirmingDisable(true);
            } else void toggle();
          }}
        >
          {tag.active ? 'Disable' : 'Activate'}
        </button>
      </div>
      <Modal
        open={confirmingDisable}
        title="Disable topic?"
        onClose={() => !busy && setConfirmingDisable(false)}
      >
        <p>Disable “{tag.name}” in the active topic catalogue?</p>
        {disableError && (
          <Alert>The topic could not be disabled. Please try again.</Alert>
        )}
        <div className="action-row modal-actions">
          <button
            className="button secondary"
            disabled={Boolean(busy)}
            onClick={() => setConfirmingDisable(false)}
          >
            Cancel
          </button>
          <button
            className="button danger"
            disabled={Boolean(busy)}
            onClick={async () => {
              setDisableError(false);
              if (await toggle()) setConfirmingDisable(false);
              else setDisableError(true);
            }}
          >
            {busy ? 'Disabling…' : 'Disable topic'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
