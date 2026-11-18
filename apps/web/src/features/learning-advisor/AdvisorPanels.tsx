import { LoaderCircle, MessageCircle } from 'lucide-react';
import type { FormEvent } from 'react';
import { Alert } from '../../components/ui/Feedback';
import { Modal } from '../../components/ui/Modal';
import { formatDateTime } from '../../utils/format';
import {
  AdvisorCourseCard,
  AdvisorLimitations,
  RoadmapView,
} from './RoadmapView';
import type { AssistantMessage, AssistantState } from './types';
import type { useAssistantActions } from './useLearningAssistant';

type Actions = ReturnType<typeof useAssistantActions>;

/** Empty-conversation prompts; picking one fills the composer. */
export function ChatWelcome({
  busy,
  onPick,
}: {
  busy: boolean;
  onPick: (content: string) => void;
}) {
  return (
    <div className="advisor-welcome">
      <MessageCircle size={30} aria-hidden="true" />
      <h3>Where would you like to go?</h3>
      <p>
        Tell me a learning goal, ask about your assessments, or explore courses
        for your next step.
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
            onClick={() => onPick(content)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ChatMessage({
  message,
  data,
}: {
  message: AssistantMessage;
  data: AssistantState;
}) {
  return (
    <article className={`advisor-message ${message.role}`}>
      <div className="advisor-message-heading">
        <strong>{message.role === 'user' ? 'You' : 'Learning advisor'}</strong>
        <time dateTime={message.createdAt}>
          {formatDateTime(message.createdAt)}
        </time>
      </div>
      {message.reply?.mode === 'RULE_BASED' && (
        <p className="advisor-notice">
          AI unavailable · Course suggestions use tag matching.
        </p>
      )}
      <p className="advisor-message-content">{message.content}</p>
      {message.reply?.courses.map((course) => (
        <AdvisorCourseCard key={course.courseId} course={course} />
      ))}
      {message.reply?.goalProposalId &&
        message.reply.goalProposalId === data.pendingGoal?.id && (
          <a href="#goal-proposal" className="advisor-course-link">
            Review goal proposal
          </a>
        )}
      {message.reply?.proposalStatus === 'PENDING' &&
        message.reply.proposalId === data.pending?.id && (
          <a href="#roadmap-proposal" className="advisor-course-link">
            Review roadmap proposal
          </a>
        )}
      {message.reply?.proposalStatus === 'ACTIVE' && (
        <p className="learning-note">You accepted this roadmap.</p>
      )}
    </article>
  );
}

export function ProcessingNotice() {
  return (
    <p className="advisor-processing" role="status">
      <LoaderCircle className="loading-icon" size={18} aria-hidden="true" />{' '}
      Preparing your learning guidance. This may take a little while.
    </p>
  );
}

export function GoalPanel({
  data,
  busy,
  blocked,
  action,
  goalDraft,
  setGoalDraft,
  onSubmit,
}: {
  data: AssistantState;
  busy: boolean;
  /** The learning state could not be refreshed, so changes are disabled. */
  blocked: boolean;
  action: Actions;
  goalDraft: string;
  setGoalDraft: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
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
              Your saved goal has changed. Discard this suggestion and request a
              new one.
            </p>
          )}
          <div className="action-row">
            <button
              className="button"
              disabled={busy || data.pendingGoal.stale || blocked}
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
        <form onSubmit={onSubmit}>
          <label htmlFor="advisor-goal">What do you want to learn?</label>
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
            The advisor will propose a goal for your confirmation before saving
            it.
          </p>
          <button
            className="button secondary"
            disabled={busy || !goalDraft.trim() || blocked}
          >
            Propose goal
          </button>
        </form>
      </details>
    </section>
  );
}

export function ProposalPanel({
  data,
  busy,
  blocked,
  action,
}: {
  data: AssistantState;
  busy: boolean;
  blocked: boolean;
  action: Actions;
}) {
  const pending = data.pending;
  if (!pending) return null;
  return (
    <section
      id="roadmap-proposal"
      className="assessment-panel advisor-proposal"
      aria-labelledby="proposal-heading"
    >
      <p className="eyebrow">For your review</p>
      <h2 id="proposal-heading">Roadmap proposal</h2>
      <p className="learning-note">
        Your accepted roadmap stays in use until you accept this proposal.
      </p>
      <RoadmapView plan={pending} previous={data.active} />
      <div className="action-row">
        <button
          className="button"
          disabled={
            busy ||
            blocked ||
            pending.stale ||
            pending.stages.some((stage) => !stage.course.available)
          }
          onClick={() => action.mutate({ type: 'accept', id: pending.id })}
        >
          Accept roadmap
        </button>
        <button
          className="button secondary"
          disabled={busy}
          onClick={() => action.mutate({ type: 'discard', id: pending.id })}
        >
          Discard proposal
        </button>
      </div>
      <AdvisorLimitations />
    </section>
  );
}

export function ActiveRoadmapPanel({
  data,
  busy,
  blocked,
  onPropose,
}: {
  data: AssistantState;
  busy: boolean;
  blocked: boolean;
  onPropose: () => void;
}) {
  return (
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
          No roadmap accepted yet. Confirm your goal, then request a proposal.
        </p>
      )}
      {data.updateAvailable && (
        <p className="advisor-notice">
          New learning data or course changes are available. You choose when to
          request and accept an update.
        </p>
      )}
      <button
        className="button secondary"
        disabled={
          busy ||
          !data.goal ||
          Boolean(data.pendingGoal) ||
          blocked ||
          Boolean(data.pending && !data.pending.stale)
        }
        onClick={onPropose}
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
  );
}

export function ClearChatDialog({
  open,
  clearing,
  busy,
  errorMessage,
  onClose,
  onConfirm,
}: {
  open: boolean;
  clearing: boolean;
  busy: boolean;
  errorMessage: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={open}
      title="Delete conversation?"
      onClose={() => {
        if (!clearing) onClose();
      }}
    >
      <p>
        This permanently deletes your chat history and pending proposals. Your
        confirmed goal, accepted roadmap and course progress are kept.
      </p>
      {busy && !clearing && (
        <p>Any reply still being prepared will be discarded.</p>
      )}
      {errorMessage && <Alert>{errorMessage}</Alert>}
      <div className="action-row">
        <button
          className="button secondary"
          disabled={clearing}
          onClick={onClose}
        >
          Keep conversation
        </button>
        <button
          className="button danger"
          disabled={clearing}
          onClick={onConfirm}
        >
          {clearing ? 'Deleting…' : 'Delete conversation'}
        </button>
      </div>
    </Modal>
  );
}
