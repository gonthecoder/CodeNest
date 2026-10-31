import { Connection } from 'mongoose';
import { courseStudentReviewsMigration } from './013-course-student-reviews';

it('creates only the unique review ownership and supported sort indexes, safely on repeated runs', async () => {
  const createIndex = jest.fn().mockResolvedValue('index');
  const collection = jest.fn().mockReturnValue({ createIndex });
  const connection = { collection } as unknown as Connection;
  await courseStudentReviewsMigration.up(connection);
  const first = [...createIndex.mock.calls];
  await courseStudentReviewsMigration.up(connection);
  expect(collection).toHaveBeenCalledWith('coursestudentreviews');
  expect(first).toEqual([
    [{ userId: 1, courseId: 1 }, { unique: true }],
    [{ courseId: 1, createdAt: -1, _id: -1 }],
    [{ courseId: 1, rating: -1, createdAt: -1, _id: -1 }],
    [{ courseId: 1, rating: 1, createdAt: -1, _id: -1 }],
  ]);
  expect(createIndex.mock.calls.slice(4)).toEqual(first);
});
