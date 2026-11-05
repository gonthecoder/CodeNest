import { Link } from 'react-router-dom';
import { Alert, Loading } from '../../components/ui/Feedback';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { errorText } from '../../utils/format';
import { useLearningRoadmap } from './useLearningAssistant';

export function LearningRoadmapSummary() {
  const state = useLearningRoadmap();
  const plan = state.data?.active;
  const completed =
    plan?.stages.filter((stage) => stage.completionSatisfied).length || 0;
  return (
    <section
      className="assessment-panel"
      aria-labelledby="roadmap-summary-heading"
      aria-busy={state.isFetching}
    >
      <div className="section-heading">
        <div>
          <p className="eyebrow">A plan for your goals</p>
          <h2 id="roadmap-summary-heading">Your learning roadmap</h2>
        </div>
        <Link className="button secondary" to="/learning/advisor">
          Open learning advisor
        </Link>
      </div>
      {state.isPending ? (
        <Loading />
      ) : state.error ? (
        <>
          <Alert>{errorText(state.error)}</Alert>
          <button
            className="button secondary"
            onClick={() => void state.refetch()}
          >
            Retry roadmap
          </button>
        </>
      ) : plan ? (
        <>
          <h3>{plan.goal}</h3>
          <p className="learning-note">
            Roadmap version {plan.version} · {plan.stages.length} learning
            stages
          </p>
          <ProgressBar
            value={
              plan.stages.length
                ? Math.round((completed / plan.stages.length) * 100)
                : 0
            }
            label={`${completed} of ${plan.stages.length} roadmap stages complete`}
          />
          <ol className="advisor-summary-stages">
            {plan.stages.map((stage) => (
              <li key={stage.id}>
                <span>{stage.title}</span>
                <span>
                  {stage.completionSatisfied
                    ? 'Completed'
                    : stage.status === 'IN_PROGRESS'
                      ? 'In progress'
                      : stage.status === 'UNAVAILABLE'
                        ? 'Unavailable'
                        : 'Not started'}
                </span>
              </li>
            ))}
          </ol>
          {state.data?.updateAvailable && (
            <p className="advisor-notice">
              New learning data or course changes are available. Open the
              advisor to review an update.
            </p>
          )}
          {state.data?.pending && (
            <p className="advisor-notice">
              A roadmap proposal is ready for your review. Your current roadmap
              stays in use until you accept it.
            </p>
          )}
        </>
      ) : (
        <p>
          {state.data?.pending
            ? 'Your first roadmap proposal is ready. Open the advisor to review and accept it.'
            : 'Build a personal roadmap from your learning goal, assessments and CodeNest courses.'}
        </p>
      )}
    </section>
  );
}
