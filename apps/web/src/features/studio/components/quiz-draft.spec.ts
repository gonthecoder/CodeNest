import { describe, expect, it } from 'vitest';
import type { BankItem, Course, TutorQuiz } from '../../../types/models';
import { quizCopyDraft } from './quiz-draft';

const item = (id: string, tagId: string) =>
  ({ _id: id, status: 'approved', tagId: { _id: tagId } }) as BankItem;
const quiz = (overrides: Partial<TutorQuiz> = {}) =>
  ({
    _id: 'q1',
    title: 'React basics',
    courseId: 'c1',
    questionIds: ['i1', 'i2'],
    tagIds: [{ _id: 't1' }],
    ...overrides,
  }) as TutorQuiz;
const sources = {
  approved: [item('i1', 't1'), item('i2', 't2')],
  activeTagIds: new Set(['t1', 't2']),
  courses: [{ _id: 'c1' }] as Course[],
};

describe('quizCopyDraft', () => {
  it('copies everything that is still available', () => {
    expect(quizCopyDraft(quiz(), sources)).toEqual({
      title: 'React basics (copy)',
      courseId: 'c1',
      questionIds: ['i1', 'i2'],
      tagIds: ['t1', 't2'],
      skipped: false,
    });
  });

  it('skips unapproved questions, inactive topics and a course that is gone', () => {
    const result = quizCopyDraft(
      quiz({
        courseId: 'gone',
        questionIds: ['i1', 'archived'],
        tagIds: [{ _id: 't1' }, { _id: 'inactive' }] as TutorQuiz['tagIds'],
      }),
      sources,
    );
    expect(result).toEqual({
      title: 'React basics (copy)',
      courseId: '',
      questionIds: ['i1'],
      tagIds: ['t1'],
      skipped: true,
    });
  });

  it('keeps the copied title within the length limit', () => {
    const result = quizCopyDraft(quiz({ title: 'x'.repeat(200) }), sources);
    expect(result.title).toBe(`${'x'.repeat(133)} (copy)`);
  });
});
