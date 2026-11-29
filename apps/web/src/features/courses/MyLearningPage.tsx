import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert, Loading } from '../../components/ui/Feedback';
import type { Recommendation } from '../../types/models';
import { errorText } from '../../utils/format';
import { ComprehensiveAssessmentCard } from '../assessment/ComprehensiveAssessmentCard';
import { RecommendationList } from '../assessment/RecommendationList';
import { LearningRoadmapSummary } from '../learning-advisor/LearningRoadmapSummary';
import { LearningAssessments } from './LearningAssessments';
import { LearningCourses } from './LearningCourses';
import { LearningSkillEstimates } from './LearningSkillEstimates';

export function MyLearningPage() {
  const { token, user } = useAuth();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === '#skill-estimates-title')
      document.getElementById('skill-estimates-title')?.scrollIntoView();
  }, [hash]);
  const recommendations = useQuery({
    queryKey: ['recommendations', user?.id],
    queryFn: () => request<Recommendation[]>('/recommendations', token),
    enabled: Boolean(token && user),
  });
  return (
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Your learning space</p>
          <h1>My Learning</h1>
          <p>
            Pick up where you left off, review your progress and choose what to
            study next.
          </p>
        </div>
        <div className="action-row">
          <Link className="button" to="/learning/advisor">
            Learning advisor
          </Link>
          <Link className="button secondary" to="/learning/assessments">
            Quiz history
          </Link>
          <Link className="button secondary" to="/learning/certificates">
            My Certificates
          </Link>
          <Link className="button secondary" to="/courses">
            Browse courses
          </Link>
        </div>
      </div>
      <div className="learning-workspace">
        <LearningCourses />
        <LearningRoadmapSummary />
        <LearningSkillEstimates key={user?.id} />
        <ComprehensiveAssessmentCard />
        <LearningAssessments />
        <div
          className="assessment-panel"
          aria-busy={recommendations.isFetching}
        >
          {recommendations.isPending ? (
            <>
              <h2>Recommended courses</h2>
              <Loading />
            </>
          ) : recommendations.error ? (
            <>
              <h2>Recommended courses</h2>
              <Alert>{errorText(recommendations.error)}</Alert>
              <button
                className="button secondary"
                onClick={() => void recommendations.refetch()}
              >
                Retry recommendations
              </button>
            </>
          ) : (
            <RecommendationList items={recommendations.data || []} />
          )}
        </div>
      </div>
    </Page>
  );
}
