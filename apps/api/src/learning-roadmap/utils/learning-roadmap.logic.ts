import { createHash } from 'node:crypto';
import { LearnerContext } from '../types/learning-assistant.types';
import { CourseCatalogService } from '../services/course-catalog.service';

export type CatalogSources = Awaited<
  ReturnType<CourseCatalogService['approvedSources']>
>;

export function learningFingerprint(
  context: LearnerContext,
  sources: CatalogSources,
) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        goal: context.goal,
        declaredLevel: context.declaredLevel,
        assessment: context.assessment,
        topics: [...context.topics].sort((a, b) =>
          a.tag._id.localeCompare(b.tag._id),
        ),
        courses: [...context.courses]
          .sort((a, b) => a.courseId.localeCompare(b.courseId))
          .map((c) => ({
            courseId: c.courseId,
            status: c.status,
            completedLessonsCount: c.completedLessonsCount,
            totalLessons: c.totalLessons,
          })),
        catalog: sources
          .map((s) => ({
            courseId: s.metadata.courseId,
            metadataHash: s.metadataHash,
          }))
          .sort((a, b) => a.courseId.localeCompare(b.courseId)),
      }),
    )
    .digest('hex');
}
