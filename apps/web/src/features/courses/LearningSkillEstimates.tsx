import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Info,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import { Modal } from '../../components/ui/Modal';
import type { SkillEstimates } from '../../types/models';
import { errorText, formatDateTime } from '../../utils/format';

const levelLabels = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
} as const;
const difficulties = ['beginner', 'intermediate', 'advanced'] as const;
const MAX_COLLAPSED_TOPICS = 3;
type SkillTopic = SkillEstimates['topics'][number];
const reasonMessages: Record<string, string> = {
  NOT_ENOUGH_DISTINCT_QUESTIONS:
    'More distinct questions are needed for an estimate.',
  INSUFFICIENT_DIFFICULTY_COVERAGE:
    'The answers cover too few questions at the required difficulty.',
  LOW_SCORE: 'The practice scores are below the thresholds for an estimate.',
  NO_ELIGIBLE_PRACTICE:
    'No eligible practice quiz is available for this topic.',
  EVIDENCE_SCAN_LIMIT:
    'The history checked was too large to determine your earliest answers reliably.',
};

function practiceQuizId(topic: SkillTopic) {
  const guidance = topic.progressGuidance;
  return guidance?.targetLevel &&
    guidance.requirements &&
    (guidance.availableUnseenEligibleQuestions ?? 0) > 0
    ? guidance.suggestedPracticeQuizId
    : null;
}

function TopicProgressGuidance({ topic }: { topic: SkillTopic }) {
  const guidance = topic.progressGuidance;
  if (!guidance) return null;
  const {
    targetLevel,
    requirements,
    bestCaseNewCorrectQuestionsNeeded: newCorrect,
    bestCaseNewTargetDifficultyQuestionsNeeded: newAtDifficulty,
    availableUnseenEligibleQuestions: unseen,
  } = guidance;
  const suggestedPracticeQuizId = practiceQuizId(topic);
  if (!targetLevel || !requirements) {
    return (
      <div className="skill-estimate-guidance">
        <h3>What's next?</h3>
        <p className="assessment-note">
          Advanced estimates are unavailable in this MVP.
        </p>
      </div>
    );
  }

  const difficulty = levelLabels[requirements.targetDifficulty];
  return (
    <div className="skill-estimate-guidance">
      <h3>What's next?</h3>
      <p>Working toward Estimated {levelLabels[targetLevel]}</p>
      {unseen === null ? (
        <p className="assessment-note">
          We could not reliably check for new questions in this topic.
        </p>
      ) : (
        <>
          <ul className="assessment-note">
            <li>
              At least {requirements.minimumDistinctQuestions} distinct
              questions
            </li>
            <li>
              At least {requirements.minimumOverallAccuracyPercent}% correct
              overall
            </li>
            <li>
              At least {requirements.minimumTargetDifficultyQuestions}{' '}
              {difficulty}{' '}
              {requirements.minimumTargetDifficultyQuestions === 1
                ? 'question'
                : 'questions'}{' '}
              and {requirements.minimumTargetDifficultyAccuracyPercent}% correct
              at that difficulty
            </li>
          </ul>
          {newCorrect !== null && newCorrect > 0 && (
            <p>
              <strong>Best case</strong>
              {' · '}
              At least {newCorrect} new{' '}
              {newCorrect === 1 ? 'question' : 'questions'} answered correctly
              {newAtDifficulty !== null && newAtDifficulty > 0 && (
                <>
                  , including at least {newAtDifficulty} {difficulty}{' '}
                  {newAtDifficulty === 1 ? 'question' : 'questions'}
                </>
              )}
              .
            </p>
          )}
          {unseen === 0 ? (
            <p className="assessment-note">
              No new independent questions are available yet. You can review
              lessons or retake quizzes for practice.
            </p>
          ) : (
            <>
              <p className="assessment-note">
                {unseen} new {unseen === 1 ? 'question' : 'questions'} available
                {guidance.availableUnseenTargetDifficultyQuestions !== null && (
                  <>
                    {' · '}
                    {guidance.availableUnseenTargetDifficultyQuestions} at{' '}
                    {difficulty} difficulty
                  </>
                )}
                .
              </p>
              {!guidance.canMeetTargetWithCurrentBank && (
                <p className="assessment-note">
                  {guidance.reasonCodes.includes(
                    'INSUFFICIENT_NEW_DIFFICULTY_COVERAGE',
                  )
                    ? `There are too few new ${difficulty} questions to reach this target yet.`
                    : 'There are too few new questions to reach this target yet.'}
                </p>
              )}
              {suggestedPracticeQuizId && (
                <>
                  {topic.sampleSize === 0 && (
                    <p className="assessment-note">
                      Take a practice quiz to see your estimated level.
                    </p>
                  )}
                  <Link
                    className="inline-link"
                    aria-label={`Practice new questions for ${topic.topicName}`}
                    to={`/quizzes/${encodeURIComponent(suggestedPracticeQuizId)}`}
                  >
                    Practice new questions
                  </Link>
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

function TopicEstimateDetails({ topic }: { topic: SkillTopic }) {
  return (
    <div className="skill-details">
      <p className="skill-details-level">
        <strong>
          {topic.provisionalLevel
            ? `Estimated ${levelLabels[topic.provisionalLevel]}`
            : 'Not enough data'}
        </strong>
        {topic.provisionalLevel && ' · Low confidence'}
      </p>
      {!topic.provisionalLevel &&
        topic.reasonCodes.map((reason) => {
          const message = reasonMessages[reason];
          return message ? (
            <p className="assessment-note" key={reason}>
              {message}
            </p>
          ) : null;
        })}
      <h3>Performance</h3>
      {topic.sampleSize > 0 ? (
        <>
          <p className="assessment-note">
            {topic.correct} of {topic.total} correct · {topic.sampleSize}{' '}
            distinct {topic.sampleSize === 1 ? 'question' : 'questions'}
          </p>
          <dl className="topic-metrics">
            {difficulties.map((difficulty) => {
              const scores = topic.byDifficulty[difficulty];
              return scores ? (
                <div key={difficulty}>
                  <dt>{levelLabels[difficulty]}</dt>
                  <dd>
                    {scores.correct}/{scores.total}
                  </dd>
                </div>
              ) : null;
            })}
          </dl>
          {topic.lastEvidenceAt && (
            <p className="assessment-note">
              Latest evidence{' '}
              <time dateTime={topic.lastEvidenceAt}>
                {formatDateTime(topic.lastEvidenceAt)}
              </time>
            </p>
          )}
        </>
      ) : (
        <p className="assessment-note">No eligible answers recorded yet.</p>
      )}
      <TopicProgressGuidance topic={topic} />
    </div>
  );
}

export function LearningSkillEstimates() {
  const { user, token } = useAuth();
  const [expanded, setExpanded] = useState(false);
  const [panel, setPanel] = useState<
    { kind: 'help' } | { kind: 'topic'; topicId: string } | null
  >(null);
  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ['skill-estimates', user?.id],
    queryFn: ({ signal }) =>
      request<SkillEstimates>('/me/skill-estimates', token, { signal }),
    enabled: Boolean(user && token),
    retry: false,
  });
  const topics = [...(data?.topics ?? [])].sort(
    (a, b) =>
      Number(Boolean(b.provisionalLevel)) -
        Number(Boolean(a.provisionalLevel)) ||
      a.topicName.localeCompare(b.topicName) ||
      a.topicId.localeCompare(b.topicId),
  );
  const estimatedCount = topics.filter(
    (topic) => topic.provisionalLevel,
  ).length;
  const visibleTopics = expanded
    ? topics
    : topics.slice(0, MAX_COLLAPSED_TOPICS);
  const showHelp = panel?.kind === 'help';
  const selectedTopic =
    panel?.kind === 'topic'
      ? topics.find((topic) => topic.topicId === panel.topicId)
      : undefined;

  return (
    <section
      className="assessment-panel skill-estimates"
      aria-labelledby="skill-estimates-title"
      aria-describedby="skill-estimates-explanation"
      aria-busy={isFetching}
    >
      <div className="skill-estimates-header">
        <div>
          <h2 id="skill-estimates-title">Your Skills</h2>
          <p className="assessment-note" id="skill-estimates-explanation">
            Practice-based estimates, not verified skill levels.
          </p>
        </div>
        <button
          type="button"
          className="button secondary skill-help"
          aria-haspopup="dialog"
          onClick={() => setPanel({ kind: 'help' })}
        >
          <CircleHelp size={16} aria-hidden="true" />
          How it works
        </button>
      </div>
      {isPending ? (
        <Loading />
      ) : error ? (
        <>
          <Alert>{errorText(error)}</Alert>
          <button
            type="button"
            className="button secondary"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            Retry skill estimates
          </button>
        </>
      ) : topics.length ? (
        <>
          <div className="skill-estimates-toolbar">
            <ul className="skill-estimates-summary" aria-label="Skill summary">
              <li>
                <strong>{estimatedCount}</strong> Estimated
              </li>
              <li>
                <strong>{topics.length - estimatedCount}</strong> Need More Data
              </li>
            </ul>
            {topics.length > MAX_COLLAPSED_TOPICS && (
              <button
                type="button"
                className="button secondary skill-list-toggle"
                aria-expanded={expanded}
                aria-controls="skill-estimates-list"
                onClick={() => setExpanded((current) => !current)}
              >
                {expanded ? 'Show Less' : 'View All Skills'}
                {expanded ? (
                  <ChevronUp size={16} aria-hidden="true" />
                ) : (
                  <ChevronDown size={16} aria-hidden="true" />
                )}
              </button>
            )}
          </div>
          <div className="skill-estimates-grid" id="skill-estimates-list">
            {visibleTopics.map((topic) => {
              const level = topic.provisionalLevel;
              const quizId = level ? null : practiceQuizId(topic);
              const titleId = `skill-estimate-${topic.topicId}`;
              const detailsLabel = `View Details for ${topic.topicName}`;
              const openDetails = () =>
                setPanel({ kind: 'topic', topicId: topic.topicId });
              return (
                <article
                  aria-labelledby={titleId}
                  className="topic-performance-card skill-estimate-card"
                  key={topic.topicId}
                >
                  <div className="skill-card-heading">
                    <h3 id={titleId}>{topic.topicName}</h3>
                    {quizId && (
                      <button
                        type="button"
                        className="icon-button skill-card-info"
                        aria-label={detailsLabel}
                        aria-haspopup="dialog"
                        onClick={openDetails}
                      >
                        <Info size={18} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <span
                    className={`status-pill skill-estimate-status${level ? ' approved' : ''}`}
                  >
                    {level
                      ? `Estimated ${levelLabels[level]}`
                      : 'Not enough data'}
                  </span>
                  <p className="assessment-note skill-card-summary">
                    {level
                      ? `${topic.correct}/${topic.total} correct · Low confidence`
                      : topic.sampleSize > 0
                        ? `${topic.correct}/${topic.total} correct`
                        : quizId
                          ? 'Complete more questions'
                          : topic.reasonCodes.includes('EVIDENCE_SCAN_LIMIT')
                            ? 'Evidence check incomplete'
                            : 'No eligible answers yet'}
                  </p>
                  {quizId ? (
                    <Link
                      className="button ghost skill-card-action"
                      aria-label={`Practice Quiz for ${topic.topicName}`}
                      to={`/quizzes/${encodeURIComponent(quizId)}`}
                    >
                      Practice Quiz <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="button ghost skill-card-action"
                      aria-label={detailsLabel}
                      aria-haspopup="dialog"
                      onClick={openDetails}
                    >
                      View Details <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <EmptyState title="No skill estimates yet">
          No topics have a practice quiz that can currently inform an estimate.
        </EmptyState>
      )}
      <Modal
        open={showHelp || Boolean(selectedTopic)}
        title={
          showHelp
            ? 'How it works'
            : (selectedTopic?.topicName ?? 'Skill details')
        }
        onClose={() => setPanel(null)}
      >
        {showHelp ? (
          <div className="skill-explanation">
            <p>
              Skill estimates use your answers to eligible practice quizzes.
            </p>
            <p>
              Only the first eligible answer to each question counts toward your
              estimate. Retakes appear in Quiz History. Repeating questions
              already counted leaves your estimate unchanged.
            </p>
            <p>
              Practice estimates cover Beginner and Intermediate. Advanced
              estimates are unavailable in this MVP.
            </p>
            <p>
              Your self-reported level comes from your Profile and is separate
              from your practice estimate.
              {data?.selfReportedLevel &&
                ` Your self-reported level is ${levelLabels[data.selfReportedLevel]}.`}
            </p>
            {data?.policyVersion && (
              <p className="assessment-note">
                Estimation policy {data.policyVersion}
              </p>
            )}
          </div>
        ) : (
          selectedTopic && <TopicEstimateDetails topic={selectedTopic} />
        )}
      </Modal>
    </section>
  );
}
