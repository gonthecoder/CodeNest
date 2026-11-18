import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Send, Trash2 } from 'lucide-react';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert, Loading } from '../../components/ui/Feedback';
import { errorText } from '../../utils/format';
import { LearnerEvidence } from './RoadmapView';
import {
  ActiveRoadmapPanel,
  ChatMessage,
  ChatWelcome,
  ClearChatDialog,
  GoalPanel,
  ProcessingNotice,
  ProposalPanel,
} from './AdvisorPanels';
import { advisorErrorMessage, conversationMessages } from './advisor-state';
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
  const messages = conversationMessages(
    history.data?.pages,
    data?.conversationId,
  );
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
  const errorMessage = advisorErrorMessage(action.error);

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
                    <ChatWelcome
                      busy={busy}
                      onPick={(content) => {
                        setDraft(content);
                        input.current?.focus();
                      }}
                    />
                  )}
                  {messages.map((message) => (
                    <ChatMessage
                      key={message.id}
                      message={message}
                      data={data}
                    />
                  ))}
                </>
              )}
            </div>
            {busy && <ProcessingNotice />}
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
            <GoalPanel
              data={data}
              busy={busy}
              blocked={Boolean(state.error)}
              action={action}
              goalDraft={goalDraft}
              setGoalDraft={setGoalDraft}
              onSubmit={(event) => void sendGoal(event)}
            />
            <ProposalPanel
              data={data}
              busy={busy}
              blocked={Boolean(state.error)}
              action={action}
            />
            <ActiveRoadmapPanel
              data={data}
              busy={busy}
              blocked={Boolean(state.error)}
              onPropose={() => {
                setNotice('');
                action.mutate({ type: 'propose' });
              }}
            />
            <section
              className="assessment-panel"
              aria-label="Personalization evidence"
            >
              <LearnerEvidence context={data.learnerContext} />
            </section>
          </aside>
        </div>
      )}
      <ClearChatDialog
        open={clearOpen}
        clearing={clearing}
        busy={busy}
        errorMessage={clearOpen ? errorMessage : ''}
        onClose={() => setClearOpen(false)}
        onConfirm={() => void clear()}
      />
    </>
  );
}
