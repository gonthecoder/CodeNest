import { Connection } from 'mongoose';
import { tutorAnalyticsIndexesMigration } from './014-tutor-analytics-indexes';
import { EnrolmentSchema } from '../../courses/schemas/enrolment.schema';
import { LessonProgressSchema } from '../../courses/schemas/lesson-progress.schema';
import { QuizSchema } from '../../assessment/schemas/quiz.schema';
import { QuizAttemptSchema } from '../../assessment/schemas/quiz-attempt.schema';

it('creates only query-backed indexes, matches canonical schemas and is safe to repeat', async () => {
  const indexes = [
    ['enrolments', { courseId: 1, userId: 1 }, EnrolmentSchema],
    [
      'lessonprogresses',
      { courseId: 1, completed: 1, userId: 1 },
      LessonProgressSchema,
    ],
    ['quizzes', { tutorId: 1, courseId: 1 }, QuizSchema],
    [
      'quizattempts',
      { quizId: 1, studentId: 1, createdAt: -1, _id: -1 },
      QuizAttemptSchema,
    ],
  ] as const;
  const createIndex = jest.fn().mockResolvedValue('index');
  const collection = jest.fn().mockReturnValue({ createIndex });
  const connection = { collection } as unknown as Connection;
  await tutorAnalyticsIndexesMigration.up(connection);
  await tutorAnalyticsIndexesMigration.up(connection);
  expect(collection.mock.calls.map(([name]) => name)).toEqual(
    [...indexes, ...indexes].map(([name]) => name),
  );
  expect(createIndex.mock.calls).toEqual(
    [...indexes, ...indexes].map(([, index]) => [index]),
  );
  for (const [, index, schema] of indexes)
    expect(schema.indexes().map(([value]) => value)).toContainEqual(index);
});
