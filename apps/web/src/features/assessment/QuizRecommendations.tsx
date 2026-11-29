import type { Recommendation } from '../../types/models';
import {
  useLearningRoadmap,
  useRoadmapRecommendations,
} from '../learning-advisor/useLearningAssistant';
import { RecommendationList } from './RecommendationList';

export function QuizRecommendations({ items }: { items: Recommendation[] }) {
  const { data } = useLearningRoadmap();
  const active = data?.active;
  const selection = useRoadmapRecommendations();
  const response = selection.data;
  const courses =
    response?.mode === 'AI' &&
    response.roadmapId === active?.id &&
    response.roadmapVersion === active.version &&
    response.courses.length
      ? response.courses
      : undefined;
  const notice = !active
    ? undefined
    : selection.isPending
      ? 'Finding courses from your roadmap. Standard suggestions are available below.'
      : selection.isError || (response && !courses)
        ? 'Roadmap suggestions are unavailable. Showing standard suggestions.'
        : undefined;
  return (
    <RecommendationList
      items={items}
      roadmapCourses={courses}
      notice={notice}
      action={
        active && (
          <button
            className="button secondary"
            type="button"
            disabled={selection.isPending}
            onClick={() => selection.mutate()}
          >
            Get roadmap suggestions
          </button>
        )
      }
    />
  );
}
