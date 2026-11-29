import type { BankItem, Course, TutorQuiz } from '../../../types/models';

/**
 * A new quiz draft copied from an existing quiz, keeping only what can still be published:
 * approved questions, active topics and a course the tutor still owns.
 * `skipped` is true when anything had to be left out.
 */
export function quizCopyDraft(
  quiz: TutorQuiz,
  {
    approved,
    activeTagIds,
    courses,
  }: {
    approved: BankItem[];
    activeTagIds: ReadonlySet<string>;
    courses: Course[];
  },
) {
  const approvedIds = new Set(approved.map((item) => item._id));
  const questionIds = quiz.questionIds.filter((id) => approvedIds.has(id));
  const sourceTags = quiz.tagIds.map((tag) => tag._id);
  const availableTags = sourceTags.filter((id) => activeTagIds.has(id));
  const courseId = courses.some((course) => course._id === quiz.courseId)
    ? quiz.courseId || ''
    : '';
  return {
    title: `${quiz.title.slice(0, 133)} (copy)`,
    courseId,
    questionIds,
    // The copied topics plus the topic of every copied question.
    tagIds: [
      ...new Set([
        ...availableTags,
        ...approved
          .filter((item) => questionIds.includes(item._id))
          .map((item) => item.tagId._id),
      ]),
    ],
    skipped:
      questionIds.length !== quiz.questionIds.length ||
      availableTags.length !== sourceTags.length ||
      Boolean(quiz.courseId && !courseId),
  };
}
