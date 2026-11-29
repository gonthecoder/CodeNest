import type { Course, CourseStatus } from '../../../types/models';

export type DraftLesson = {
  key: string;
  _id?: string;
  title: string;
  description: string;
  transcript: string;
  durationSeconds: number;
  storagePath?: string;
};
export type DraftModule = {
  key: string;
  _id?: string;
  title: string;
  lessons: DraftLesson[];
};
export type CourseDraft = {
  title: string;
  summary: string;
  description: string;
  tagIds: string[];
  difficulty: string;
  priceVnd: number;
  modules: DraftModule[];
};
export type DraftAction =
  | { type: 'reset'; course: Course }
  | {
      type: 'field';
      field: keyof Omit<CourseDraft, 'modules' | 'tagIds'>;
      value: string | number;
    }
  | { type: 'tags'; value: string[] }
  | { type: 'add-module' }
  | { type: 'remove-module'; moduleKey: string }
  | { type: 'module-title'; moduleKey: string; value: string }
  | { type: 'add-lesson'; moduleKey: string }
  | { type: 'remove-lesson'; moduleKey: string; lessonKey: string }
  | {
      type: 'lesson-field';
      moduleKey: string;
      lessonKey: string;
      field: keyof Omit<DraftLesson, 'key' | '_id'>;
      value: string | number;
    };

const key = () => crypto.randomUUID();
export const courseStatusLabel: Record<CourseStatus, string> = {
  draft: 'Draft',
  pending_review: 'Pending review',
  published: 'Published',
  rejected: 'Changes requested',
  hidden: 'Hidden by admin',
};
const emptyLesson = (): DraftLesson => ({
  key: key(),
  title: 'New lesson',
  description: '',
  transcript: '',
  durationSeconds: 300,
});
export const fromCourse = (course: Course): CourseDraft => ({
  title: course.title,
  summary: course.summary,
  description: course.description,
  tagIds: course.tagIds.map((tag) => tag._id),
  difficulty: course.difficulty,
  priceVnd: course.priceVnd,
  modules: (course.modules || []).map((module) => ({
    key: module._id || key(),
    _id: module._id,
    title: module.title,
    lessons: module.lessons.map((lesson) => ({
      key: lesson._id || key(),
      ...lesson,
    })),
  })),
});

export function reducer(state: CourseDraft, action: DraftAction): CourseDraft {
  if (action.type === 'reset') return fromCourse(action.course);
  if (action.type === 'field')
    return { ...state, [action.field]: action.value };
  if (action.type === 'tags') return { ...state, tagIds: action.value };
  if (action.type === 'add-module')
    return {
      ...state,
      modules: [
        ...state.modules,
        {
          key: key(),
          title: `Module ${state.modules.length + 1}`,
          lessons: [],
        },
      ],
    };
  if (action.type === 'remove-module')
    return {
      ...state,
      modules: state.modules.filter(
        (module) => module.key !== action.moduleKey,
      ),
    };
  if (action.type === 'module-title')
    return {
      ...state,
      modules: state.modules.map((module) =>
        module.key === action.moduleKey
          ? { ...module, title: action.value }
          : module,
      ),
    };
  if (action.type === 'add-lesson')
    return {
      ...state,
      modules: state.modules.map((module) =>
        module.key === action.moduleKey
          ? { ...module, lessons: [...module.lessons, emptyLesson()] }
          : module,
      ),
    };
  if (action.type === 'remove-lesson')
    return {
      ...state,
      modules: state.modules.map((module) =>
        module.key === action.moduleKey
          ? {
              ...module,
              lessons: module.lessons.filter(
                (lesson) => lesson.key !== action.lessonKey,
              ),
            }
          : module,
      ),
    };
  return {
    ...state,
    modules: state.modules.map((module) =>
      module.key === action.moduleKey
        ? {
            ...module,
            lessons: module.lessons.map((lesson) =>
              lesson.key === action.lessonKey
                ? { ...lesson, [action.field]: action.value }
                : lesson,
            ),
          }
        : module,
    ),
  };
}

/** The PATCH body: only the fields the API accepts, with ids kept for existing modules and lessons. */
export const toCoursePayload = (draft: CourseDraft) => ({
  ...draft,
  modules: draft.modules.map((module) => ({
    ...(module._id ? { _id: module._id } : {}),
    title: module.title,
    lessons: module.lessons.map((lesson) => ({
      ...(lesson._id ? { _id: lesson._id } : {}),
      title: lesson.title,
      description: lesson.description,
      transcript: lesson.transcript,
      durationSeconds: Number(lesson.durationSeconds),
    })),
  })),
});
