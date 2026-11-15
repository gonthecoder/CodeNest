import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import type { SkillEstimates } from '../../types/models';
import { errorText, formatDateTime } from '../../utils/format';

const levelLabels = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
} as const;
const difficulties = ['beginner', 'intermediate', 'advanced'] as const;
const reasonMessages: Record<string, string> = {
  NOT_ENOUGH_DISTINCT_QUESTIONS: 'Answer at least five different questions.',
  INSUFFICIENT_DIFFICULTY_COVERAGE:
    'The answers cover too few questions at the required difficulty.',
  LOW_SCORE: 'The practice scores are below the thresholds for an estimate.',
  NO_ELIGIBLE_PRACTICE:
    'No eligible practice quiz is available for this topic.',
  EVIDENCE_SCAN_LIMIT:
    'The history checked was too large to determine your earliest answers reliably.',
};

export function LearningSkillEstimates() {
  const { user, token } = useAuth();
  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ['skill-estimates', user?.id],
    queryFn: ({ signal }) =>
      request<SkillEstimates>('/me/skill-estimates', token, { signal }),
    enabled: Boolean(user && token),
    retry: false,
  });

  return (
    <section
      className="assessment-panel"
      aria-labelledby="skill-estimates-title"
      aria-describedby="skill-estimates-explanation"
      aria-busy={isFetching}
    >
      <h2 id="skill-estimates-title">Skill Estimate by Topic</h2>
      <p className="assessment-note" id="skill-estimates-explanation">
        This is an estimate based on practice quizzes, not a verified skill
        level.
      </p>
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
      ) : data?.topics.length ? (
        <>
          <p className="assessment-note">
            Only the first eligible answer to each question counts. Retakes are
            useful practice, and quizzes show answers and explanations, which
            limits confidence.
          </p>
          {data.selfReportedLevel === 'advanced' && (
            <p className="assessment-note">
              Your self-reported level is Advanced. Practice estimates cover
              Beginner and Intermediate.
            </p>
          )}
          <div className="topic-performance-grid">
            {data.topics.map((topic) => (
              <article className="topic-performance-card" key={topic.topicId}>
                <h3>{topic.topicName}</h3>
                {topic.provisionalLevel ? (
                  <p>
                    <strong>
                      Estimated {levelLabels[topic.provisionalLevel]}
                    </strong>
                    {' · '}
                    <span>Low confidence</span>
                  </p>
                ) : (
                  <p>
                    <strong>Not enough evidence yet</strong>
                  </p>
                )}
                {!topic.provisionalLevel &&
                  topic.reasonCodes.map((reason) => {
                    const message = reasonMessages[reason];
                    return message ? (
                      <p className="assessment-note" key={reason}>
                        {message}
                      </p>
                    ) : null;
                  })}
                {topic.sampleSize > 0 && (
                  <>
                    <p className="assessment-note">
                      {topic.correct} of {topic.total} correct ·{' '}
                      {topic.sampleSize} distinct{' '}
                      {topic.sampleSize === 1 ? 'question' : 'questions'}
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
                )}
                {!topic.provisionalLevel && topic.practiceQuizId && (
                  <Link
                    className="inline-link"
                    aria-label={`Practice this topic: ${topic.topicName}`}
                    to={`/quizzes/${encodeURIComponent(topic.practiceQuizId)}`}
                  >
                    Practice this topic
                  </Link>
                )}
              </article>
            ))}
          </div>
          <p className="assessment-note">
            Estimation policy {data.policyVersion}
          </p>
        </>
      ) : (
        <EmptyState title="No skill estimates yet">
          No topics have a practice quiz that can currently inform an estimate.
        </EmptyState>
      )}
    </section>
  );
}
