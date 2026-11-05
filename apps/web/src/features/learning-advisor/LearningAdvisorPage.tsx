import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  LoaderCircle,
  MessageCircle,
  Send,
  Trash2,
} from 'lucide-react';
import { type ApiError } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert, Loading } from '../../components/ui/Feedback';
import { Modal } from '../../components/ui/Modal';
import { errorText, formatDateTime } from '../../utils/format';
import {
  AdvisorCourseCard,
  AdvisorLimitations,
  LearnerEvidence,
  RoadmapView,
} from './RoadmapView';
import {
  useAssistantActions,
  useLearningMessages,
  useLearningRoadmap,
} from './useLearningAssistant';

export function LearningAdvisorPage() {
  const { user } = useAuth();
  return (
    <Page>
      <AdvisorWorkspace key={user?.id} />
    </Page>
  );
}

function AdvisorWorkspace() {
  const action = useAssistantActions();
  const state = useLearningRoadmap(action.isPending);
  const history = useLearningMessages(
    state.data?.conversationId,
    state.data?.revision,
  );
  const [draft, setDraft] = useState('');
  const [goalDraft, setGoalDraft] = useState('');
  const [clearOpen, setClearOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const data = state.data;
  const busy = action.isPending || Boolean(data?.processing);
  const clearing = action.isPending && action.variables.type === 'clear';
  const messages = [
    ...new Map(
      [...(history.data?.pages || [])]
        .reverse()
        .filter((page) => page.conversationId === data?.conversationId)
        .flatMap((page) => page.items)
        .map((message) => [message.id, message]),
    ).values(),
  ];
  const lastMessageId = messages.at(-1)?.id;
  useEffect(() => {
    const box = transcript.current;
    box?.scrollTo?.({ top: box.scrollHeight, behavior: 'instant' });
  }, [lastMessageId]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim() || busy || !data) return;
    const submittedDraft = draft;
    setNotice('');
    try {
      await action.mutateAsync({
        type: 'message',
        content: submittedDraft.trim(),
      });
      setDraft((current) => (current === submittedDraft ? '' : current));
      input.current?.focus();
    } catch {
      /* The mutation error is displayed beside the conversation. */
    }
  };
  const sendGoal = async (event: FormEvent) => {
    event.preventDefault();
    if (!goalDraft.trim() || busy || !data) return;
    const submittedGoal = goalDraft;
    setNotice('');
    try {
      await action.mutateAsync({
        type: 'message',
        content: `My new learning goal is: ${submittedGoal.trim()}`,
      });
      setGoalDraft((current) => (current === submittedGoal ? '' : current));
    } catch {
      /* Keep the goal input for an explicit retry. */
    }
  };
  const clear = async () => {
    try {
      await action.mutateAsync({ type: 'clear' });
      setClearOpen(false);
      setDraft('');
      setGoalDraft('');
      setNotice(
        'Conversation deleted. Your confirmed goal and accepted roadmap are kept.',
      );
    } catch {
      /* Keep the confirmation open when deletion fails. */
    }
  };
  const mutationError = action.error as ApiError | null;
  const errorMessage =
    mutationError?.status === 409
      ? 'Your learning state changed or another reply is in progress. The latest state has been requested. Review it before trying again.'
      : mutationError?.code === 'REQUEST_TIMEOUT' ||
          mutationError?.code === 'NETWORK_ERROR'
        ? 'The reply could not be confirmed. Check the saved conversation and processing status before sending again.'
        : mutationError?.status === 429
          ? 'Too many requests. Wait a minute, then try again.'
          : action.error
            ? errorText(action.error)
            : '';

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Personal learning guidance</p>
          <h1>Learning Advisor</h1>
          <p>
            Explore your next step with your assessment evidence and CodeNest
            courses.
          </p>
        </div>
        <Link className="button secondary" to="/learning">
          <ArrowLeft size={18} aria-hidden="true" /> My Learning
        </Link>
      </div>
      {state.isPending ? (
        <Loading />
      ) : !data ? (
        <section className="assessment-panel">
          <Alert>{errorText(state.error)}</Alert>
          <button
            className="button secondary"
            onClick={() => void state.refetch()}
          >
            Retry learning advisor
          </button>
        </section>
      ) : (
        <div className="advisor-workspace">
          <section
            className="advisor-chat assessment-panel"
            aria-labelledby="advisor-chat-heading"
          >
            <div className="section-heading">
              <div>
                <p className="eyebrow">Your conversation</p>
                <h2 id="advisor-chat-heading">Plan your next step</h2>
              </div>
              <button
                className="button ghost"
                onClick={() => setClearOpen(true)}
                disabled={clearing || !data.conversationId}
              >
                <Trash2 size={17} aria-hidden="true" /> Delete chat
              </button>
            </div>
            <p className="learning-note">
              Saved until you delete it. The advisor replies in English and
              helps with goals, assessments, internal courses and roadmaps.
            </p>
            {state.error && (
              <>
                <Alert>
                  Could not refresh your learning state.{' '}
                  {errorText(state.error)}
                </Alert>
                <button
                  className="button secondary"
                  disabled={state.isFetching}
                  onClick={() => void state.refetch()}
                >
                  Retry learning state
                </button>
              </>
            )}
            {notice && (
              <p className="advisor-notice" role="status">
                {notice}
              </p>
            )}
            {errorMessage && !clearOpen && <Alert>{errorMessage}</Alert>}
            <div
              ref={transcript}
              className="advisor-transcript"
              role="log"
              aria-label="Learning conversation"
              aria-live="polite"
              aria-relevant="additions"
            >
              {data.conversationId && history.isPending ? (
                <Loading />
              ) : history.error ? (
                <div>
                  <Alert>{errorText(history.error)}</Alert>
                  <button
                    className="button secondary"
                    onClick={() => void history.refetch()}
                  >
                    Retry conversation
                  </button>
                </div>
              ) : (
                <>
                  {history.hasNextPage && (
                    <button
                      className="button secondary"
                      disabled={history.isFetchingNextPage}
                      onClick={() => void history.fetchNextPage()}
                    >
                      {history.isFetchingNextPage
                        ? 'Loading older messages…'
                        : 'Load older messages'}
                    </button>
                  )}
                  {messages.length === 0 && (
                    <div className="advisor-welcome">
                      <MessageCircle size={30} aria-hidden="true" />
                      <h3>Where would you like to go?</h3>
                      <p>
                        Tell me a learning goal, ask about your assessments, or
                        explore courses for your next step.
                      </p>
                      <div className="advisor-prompts">
                        {[
                          [
                            'Review my assessments',
                            'Based on my assessments, which skills should I focus on?',
                          ],
                          [
                            'Explore courses',
                            'Recommend CodeNest courses for my learning goal.',
                          ],
                        ].map(([label, content]) => (
                          <button
                            key={label}
                            className="button secondary"
                            disabled={busy}
                            onClick={() => {
                              setDraft(content);
                              input.current?.focus();
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {messages.map((message) => (
                    <article
                      className={`advisor-message ${message.role}`}
                      key={message.id}
                    >
                      <div className="advisor-message-heading">
                        <strong>
                          {message.role === 'user' ? 'You' : 'Learning advisor'}
                        </strong>
                        <time dateTime={message.createdAt}>
                          {formatDateTime(message.createdAt)}
                        </time>
                      </div>
                      {message.reply?.mode === 'RULE_BASED' && (
                        <p className="advisor-notice">
                          AI unavailable · Course suggestions use tag matching.
                        </p>
                      )}
                      <p className="advisor-message-content">
                        {message.content}
                      </p>
                      {message.reply?.courses.map((course) => (
                        <AdvisorCourseCard
                          key={course.courseId}
                          course={course}
                        />
                      ))}
                      {message.reply?.goalProposalId &&
                        message.reply.goalProposalId ===
                          data.pendingGoal?.id && (
                          <a
                            href="#goal-proposal"
                            className="advisor-course-link"
                          >
                            Review goal proposal
                          </a>
                        )}
                      {message.reply?.proposalStatus === 'PENDING' &&
                        message.reply.proposalId === data.pending?.id && (
                          <a
                            href="#roadmap-proposal"
                            className="advisor-course-link"
                          >
                            Review roadmap proposal
                          </a>
                        )}
                      {message.reply?.proposalStatus === 'ACTIVE' && (
                        <p className="learning-note">
                          You accepted this roadmap.
                        </p>
                      )}
                    </article>
                  ))}
                </>
              )}
            </div>
            {busy && (
              <p className="advisor-processing" role="status">
                <LoaderCircle
                  className="loading-icon"
                  size={18}
                  aria-hidden="true"
                />{' '}
                Preparing your learning guidance. This may take a little while.
              </p>
            )}
            <form
              className="advisor-composer"
              onSubmit={(event) => void submit(event)}
            >
              <label htmlFor="advisor-message">
                Message the learning advisor
              </label>
              <textarea
                ref={input}
                id="advisor-message"
                value={draft}
                maxLength={2000}
                rows={3}
                readOnly={busy}
                placeholder="What would you like to learn?"
                aria-describedby="advisor-message-hint"
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === 'Enter' &&
                    (event.ctrlKey || event.metaKey) &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <div className="advisor-composer-footer">
                <small id="advisor-message-hint">
                  {draft.length}/2000 · Ctrl/⌘ + Enter to send
                </small>
                <button
                  className="button"
                  disabled={busy || !draft.trim() || Boolean(state.error)}
                >
                  <Send size={17} aria-hidden="true" /> Send message
                </button>
              </div>
            </form>
          </section>
          <aside
            className="advisor-sidebar"
            aria-label="Learning goal and roadmap"
          >
            <section
              className="assessment-panel"
              aria-labelledby="advisor-goal-heading"
            >
              <p className="eyebrow">Your direction</p>
              <h2 id="advisor-goal-heading">Learning goal</h2>
              <p className="advisor-plan-goal">
                {data.goal || 'No confirmed goal yet.'}
              </p>
              {data.pendingGoal && (
                <div id="goal-proposal" className="advisor-proposal">
                  <h3>Confirm this goal?</h3>
                  <p>{data.pendingGoal.goal}</p>
                  {data.pendingGoal.stale && (
                    <p className="advisor-notice">
                      Your saved goal has changed. Discard this suggestion and
                      request a new one.
                    </p>
                  )}
                  <div className="action-row">
                    <button
                      className="button"
                      disabled={
                        busy || data.pendingGoal.stale || Boolean(state.error)
                      }
                      onClick={() =>
                        action.mutate({
                          type: 'confirmGoal',
                          id: data.pendingGoal!.id,
                        })
                      }
                    >
                      Confirm goal
                    </button>
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() =>
                        action.mutate({
                          type: 'discardGoal',
                          id: data.pendingGoal!.id,
                        })
                      }
                    >
                      Discard goal
                    </button>
                  </div>
                </div>
              )}
              <details className="advisor-goal-form">
                <summary>
                  {data.goal ? 'Change learning goal' : 'Set a learning goal'}
                </summary>
                <form onSubmit={(event) => void sendGoal(event)}>
                  <label htmlFor="advisor-goal">
                    What do you want to learn?
                  </label>
                  <textarea
                    id="advisor-goal"
                    maxLength={500}
                    rows={2}
                    value={goalDraft}
                    readOnly={busy}
                    placeholder="For example, build Node.js REST APIs"
                    onChange={(event) => setGoalDraft(event.target.value)}
                  />
                  <p className="learning-note">
                    The advisor will propose a goal for your confirmation before
                    saving it.
                  </p>
                  <button
                    className="button secondary"
                    disabled={busy || !goalDraft.trim() || Boolean(state.error)}
                  >
                    Propose goal
                  </button>
                </form>
              </details>
            </section>
            {data.pending && (
              <section
                id="roadmap-proposal"
                className="assessment-panel advisor-proposal"
                aria-labelledby="proposal-heading"
              >
                <p className="eyebrow">For your review</p>
                <h2 id="proposal-heading">Roadmap proposal</h2>
                <p className="learning-note">
                  Your accepted roadmap stays in use until you accept this
                  proposal.
                </p>
                <RoadmapView plan={data.pending} previous={data.active} />
                <div className="action-row">
                  <button
                    className="button"
                    disabled={
                      busy ||
                      Boolean(state.error) ||
                      data.pending.stale ||
                      data.pending.stages.some(
                        (stage) => !stage.course.available,
                      )
                    }
                    onClick={() =>
                      action.mutate({ type: 'accept', id: data.pending!.id })
                    }
                  >
                    Accept roadmap
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() =>
                      action.mutate({ type: 'discard', id: data.pending!.id })
                    }
                  >
                    Discard proposal
                  </button>
                </div>
                <AdvisorLimitations />
              </section>
            )}
            <section
              className="assessment-panel"
              aria-labelledby="active-roadmap-heading"
            >
              <p className="eyebrow">Your current plan</p>
              <h2 id="active-roadmap-heading">Accepted roadmap</h2>
              {data.active ? (
                <>
                  <p className="learning-note">Version {data.active.version}</p>
                  <RoadmapView plan={data.active} />
                </>
              ) : (
                <p>
                  No roadmap accepted yet. Confirm your goal, then request a
                  proposal.
                </p>
              )}
              {data.updateAvailable && (
                <p className="advisor-notice">
                  New learning data or course changes are available. You choose
                  when to request and accept an update.
                </p>
              )}
              <button
                className="button secondary"
                disabled={
                  busy ||
                  !data.goal ||
                  Boolean(data.pendingGoal) ||
                  Boolean(state.error) ||
                  Boolean(data.pending && !data.pending.stale)
                }
                onClick={() => {
                  setNotice('');
                  action.mutate({ type: 'propose' });
                }}
              >
                {data.pending?.stale
                  ? 'Regenerate proposal'
                  : data.active
                    ? 'Request roadmap update'
                    : 'Create roadmap proposal'}
              </button>
              {!data.goal && (
                <p className="learning-note">
                  Confirm a learning goal to create a roadmap.
                </p>
              )}
              <AdvisorLimitations />
            </section>
            <section
              className="assessment-panel"
              aria-label="Personalization evidence"
            >
              <LearnerEvidence context={data.learnerContext} />
            </section>
          </aside>
        </div>
      )}
      <Modal
        open={clearOpen}
        title="Delete conversation?"
        onClose={() => {
          if (!clearing) setClearOpen(false);
        }}
      >
        <p>
          This permanently deletes your chat history and pending proposals. Your
          confirmed goal, accepted roadmap and course progress are kept.
        </p>
        {busy && !clearing && (
          <p>Any reply still being prepared will be discarded.</p>
        )}
        {clearOpen && errorMessage && <Alert>{errorMessage}</Alert>}
        <div className="action-row">
          <button
            className="button secondary"
            disabled={clearing}
            onClick={() => setClearOpen(false)}
          >
            Keep conversation
          </button>
          <button
            className="button danger"
            disabled={clearing}
            onClick={() => void clear()}
          >
            {clearing ? 'Deleting…' : 'Delete conversation'}
          </button>
        </div>
      </Modal>
    </>
  );
}
