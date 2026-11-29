import {
  levelFit,
  scoreRecommendation,
} from '../../recommendations/recommendation.logic';
import { CourseCatalogService } from '../services/course-catalog.service';
import { LearningContextService } from '../services/learning-context.service';

type Source = Awaited<
  ReturnType<CourseCatalogService['approvedSources']>
>[number];
type Context = Awaited<ReturnType<LearningContextService['forUser']>>;

export const embeddingQuery = (query: string) =>
  `Instruct: Retrieve programming courses relevant to the learning goal.\nQuery: ${query}`;

const words = (text: string) =>
  new Set(
    (
      text
        .toLowerCase()
        .replace(/\bnode\.?js\b/g, 'nodejs')
        .replace(/\bapis\b/g, 'api')
        .match(/[\p{L}\p{N}+#]+/gu) || []
    ).filter((w) => w.length > 1),
  );

export function matchedQueryTags(source: Source, query: string) {
  const tokens = words(query);
  return source.metadata.tags.filter((tag) =>
    [...words(`${tag.name} ${tag.slug}`)].some((w) => tokens.has(w)),
  );
}

// shortcut: 0.72 is calibrated on the four reviewed demo courses; recalibrate after model/catalog changes.
const MIN_VECTOR_SCORE = 0.72;

export function rankSources(
  sources: Source[],
  context: Context,
  query: string,
  scores: Map<string, number> | null,
) {
  const topics = new Map(context.topics.map((topic) => [topic.tag._id, topic]));
  return sources
    .flatMap((source) => {
      const { metadata } = source;
      const semanticScore = scores?.get(metadata.courseId) ?? null;
      const queryTags = matchedQueryTags(source, query);
      if (
        scores
          ? semanticScore === null ||
            (semanticScore < MIN_VECTOR_SCORE && !queryTags.length)
          : !queryTags.length
      )
        return [];
      const matchedTopics = metadata.tags.flatMap((tag) => {
        const topic = topics.get(tag.id);
        return topic ? [topic] : [];
      });
      const assessed = matchedTopics.flatMap((topic) =>
        topic.performance
          ? [
              {
                tagId: topic.tag._id,
                averageScore: topic.performance.averageScore,
              },
            ]
          : [],
      );
      const followedTagIds = matchedTopics
        .filter((t) => t.followed)
        .map((t) => t.tag._id);
      const assessmentGap = assessed.length
        ? 100 -
          assessed.reduce((sum, t) => sum + t.averageScore, 0) / assessed.length
        : 50;
      const difficultyFit = context.declaredLevel
        ? levelFit(context.declaredLevel, metadata.difficulty)
        : 50;
      const personalScore = scoreRecommendation({
        assessmentGap,
        tagMatch: (100 * followedTagIds.length) / metadata.tags.length,
        difficultyFit,
        engagement: 0,
      });
      const progress = context.courses.find(
        (c) => c.courseId === metadata.courseId,
      );
      const relevance =
        semanticScore === null
          ? Math.min(100, queryTags.length * 30 + 40)
          : semanticScore * 100;
      const rankingScore = Number(
        (
          relevance * 0.7 +
          personalScore * 0.3 +
          (progress?.status === 'IN_PROGRESS'
            ? 5
            : progress?.status === 'COMPLETED'
              ? -15
              : 0)
        ).toFixed(2),
      );
      return [
        {
          sourceId: `course:${metadata.courseId}:${source.metadataHash.slice(0, 12)}`,
          courseId: metadata.courseId,
          title: metadata.title,
          summary: metadata.summary,
          description: metadata.description,
          difficulty: metadata.difficulty,
          tags: metadata.tags,
          url: `/courses/${metadata.courseId}`,
          metadataHash: source.metadataHash,
          excerpt: source.text,
          limitations: source.limitations,
          semanticScore,
          rankingScore,
          rankingEvidence: {
            assessmentWindow: 'ALL_TIME' as const,
            assessedTopics: assessed,
            followedTagIds,
            difficultyFit,
            matchedQueryTagIds: queryTags.map((t) => t.id),
            progress: progress
              ? {
                  status: progress.status,
                  progressPercentage: progress.progressPercentage,
                }
              : null,
          },
        },
      ];
    })
    .sort(
      (a, b) =>
        b.rankingScore - a.rankingScore || a.courseId.localeCompare(b.courseId),
    );
}
