import { CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { formatDateTime, formatPrice } from '../../utils/format';
import type { AdvisorCourse, LearnerContext, LearningRoadmap } from './types';

export function AdvisorCourseCard({
  course,
  title,
}: {
  course: AdvisorCourse;
  title?: string;
}) {
  const name = title || course.title || 'Unavailable course';
  return (
    <article className="advisor-course">
      <h3>{name}</h3>
      {course.summary && <p>{course.summary}</p>}
      <p>{course.reason}</p>
      {course.available ? (
        <>
          <div className="advisor-course-meta">
            {course.price && (
              <strong>
                {formatPrice(course.price.priceCents, course.price.currency)}
              </strong>
            )}
            <span>
              {course.access === 'ENROLLED' ? 'Enrolled' : 'Enrolment required'}
            </span>
          </div>
          {course.progress && (
            <ProgressBar
              value={course.progress.progressPercentage}
              label={`${name} course progress`}
            />
          )}
          {course.url && (
            <Link className="advisor-course-link" to={course.url}>
              View course and source
            </Link>
          )}
        </>
      ) : (
        <p className="advisor-notice">
          This course source has changed or is no longer available. Review a new
          proposal.
        </p>
      )}
      <small>Source: reviewed public CodeNest course metadata.</small>
    </article>
  );
}

export function RoadmapView({
  plan,
  previous,
}: {
  plan: LearningRoadmap;
  previous?: LearningRoadmap | null;
}) {
  const removed =
    previous?.stages.filter(
      (stage) => !plan.stages.some((next) => next.id === stage.id),
    ) || [];
  return (
    <>
      <p className="advisor-plan-goal">{plan.goal}</p>
      <p className="learning-note">
        Based on your learning data as of{' '}
        <time dateTime={plan.evidenceAsOf}>
          {formatDateTime(plan.evidenceAsOf)}
        </time>
        .
      </p>
      {plan.evidenceStatus === 'NO_ASSESSMENT' && (
        <p className="advisor-notice">
          No assessment evidence was available. This proposal uses your goal,
          interests and course progress.
        </p>
      )}
      {plan.retrievalMode === 'RULE_BASED' && (
        <p className="advisor-notice">
          Course matching used tags because semantic search was unavailable.
        </p>
      )}
      {plan.stale && (
        <p className="advisor-notice">
          Your learning data or course sources have changed. Request a fresh
          proposal before applying it.
        </p>
      )}
      <ol className="advisor-stages">
        {plan.stages.map((stage, index) => {
          const previousIndex =
            previous?.stages.findIndex((item) => item.id === stage.id) ?? -1;
          const old = previous?.stages[previousIndex];
          const change = !old
            ? 'Added'
            : old.metadataHash !== stage.metadataHash
              ? 'Updated'
              : previousIndex !== index
                ? 'Reordered'
                : 'Kept';
          return (
            <li key={stage.id}>
              <div className="advisor-stage-label">
                <span>Stage {index + 1}</span>
                {previous && <span className="level-pill">{change}</span>}
                {stage.completionSatisfied ? (
                  <span className="advisor-complete">
                    <CheckCircle2 size={16} aria-hidden="true" /> Completed
                  </span>
                ) : (
                  <span>
                    {stage.status === 'IN_PROGRESS'
                      ? 'In progress'
                      : stage.status === 'UNAVAILABLE'
                        ? 'Unavailable'
                        : 'Not started'}
                  </span>
                )}
              </div>
              <AdvisorCourseCard course={stage.course} title={stage.title} />
              <p className="learning-note">
                Completion criterion: complete the course using its lesson
                progress.
              </p>
            </li>
          );
        })}
      </ol>
      {removed.length > 0 && (
        <div className="advisor-notice">
          <strong>Removed from this proposal</strong>
          <ul>
            {removed.map((stage) => (
              <li key={stage.id}>{stage.title}</li>
            ))}
          </ul>
          <p>Your existing course progress is kept.</p>
        </div>
      )}
    </>
  );
}

export function LearnerEvidence({ context }: { context: LearnerContext }) {
  return (
    <details className="advisor-evidence">
      <summary>Your learning evidence</summary>
      <dl>
        <div>
          <dt>Self-reported level</dt>
          <dd>{context.declaredLevel || 'Not provided'}</dd>
        </div>
        <div>
          <dt>Assessment attempts</dt>
          <dd>{context.assessment.attemptCount}</dd>
        </div>
        <div>
          <dt>Average assessment score</dt>
          <dd>
            {context.assessment.averageScore === null
              ? 'Not assessed'
              : `${context.assessment.averageScore}%`}
          </dd>
        </div>
      </dl>
      {context.topics.length > 0 ? (
        <ul>
          {context.topics.map((topic) => (
            <li key={topic.tag._id}>
              <strong>{topic.tag.name}</strong>
              {topic.followed && ' · Followed'}
              <span>
                {topic.performance
                  ? `Average ${topic.performance.averageScore}% across ${topic.performance.attemptCount} attempts`
                  : 'Not assessed'}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>No followed or assessed topics yet.</p>
      )}
      <p className="learning-note">
        Scores cover all assessment history. Scores and course completion do not
        establish mastery or readiness for a course.
      </p>
    </details>
  );
}

export function AdvisorLimitations() {
  return (
    <p className="advisor-limitations">
      Guidance uses reviewed public course metadata. Learning order is
      suggested; prerequisites and full goal coverage are unverified. Course
      enrolment is a separate choice.
    </p>
  );
}
