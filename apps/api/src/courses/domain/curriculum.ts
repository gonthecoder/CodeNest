import type { CourseModuleDto, LessonDto } from '../dto/course.dto';
import type { CourseModule } from '../schemas/course.schema';

export type RemovedLesson = { id: string; storagePath: string };
type MergedLesson = Omit<LessonDto, '_id'> & {
  _id?: string;
  storagePath: string;
};

/**
 * Builds the curriculum to save from what the tutor sent and what is stored.
 * Ids are kept only when they already belong to this course, so unknown ids become new items.
 * The video key (`storagePath`) always comes from the stored lesson, never from the client.
 */
export function mergeCurriculum(
  stored: CourseModule[],
  incoming: CourseModuleDto[],
) {
  const storedLessons = new Map(
    stored
      .flatMap((module) => module.lessons)
      .flatMap((lesson) =>
        lesson._id ? [[lesson._id.toString(), lesson] as const] : [],
      ),
  );
  const storedModuleIds = new Set(
    stored.flatMap((module) => (module._id ? [module._id.toString()] : [])),
  );
  const modules = incoming.map(({ _id, lessons, ...module }) => ({
    ...module,
    ...(_id && storedModuleIds.has(_id) ? { _id } : {}),
    lessons: lessons.map(({ _id: lessonId, ...lesson }): MergedLesson => {
      const existing = lessonId ? storedLessons.get(lessonId) : undefined;
      return existing
        ? { ...lesson, _id: lessonId, storagePath: existing.storagePath || '' }
        : { ...lesson, storagePath: '' };
    }),
  }));
  const kept = new Set(
    modules.flatMap((module) =>
      module.lessons.flatMap((lesson) => (lesson._id ? [lesson._id] : [])),
    ),
  );
  const removed: RemovedLesson[] = [...storedLessons]
    .filter(([id]) => !kept.has(id))
    .map(([id, lesson]) => ({ id, storagePath: lesson.storagePath || '' }));
  const added = modules.some((module) =>
    module.lessons.some((lesson) => !lesson._id),
  );
  return { modules, removed, lessonsChanged: added || removed.length > 0 };
}
