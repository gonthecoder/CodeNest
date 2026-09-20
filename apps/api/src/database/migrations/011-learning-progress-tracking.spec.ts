import { Types } from 'mongoose';
import { learningProgressTrackingMigration } from './011-learning-progress-tracking';

describe('learning progress tracking migration', () => {
  it('backfills course sessions and replaces the legacy progress index', async () => {
    const userId = new Types.ObjectId();
    const courseId = new Types.ObjectId();
    const lessonId = new Types.ObjectId();
    const completedAt = new Date('2026-09-19T00:00:00.000Z');
    const lessonProgress = {
      updateMany: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      aggregate: jest.fn().mockReturnValue({
        toArray: jest.fn().mockResolvedValue([
          {
            _id: { userId, courseId },
            startedAt: completedAt,
            lastAccessedAt: completedAt,
            currentLessonId: lessonId,
            completedLessonIds: [lessonId],
            latestCompletedAt: completedAt,
          },
        ]),
      }),
      createIndex: jest.fn().mockResolvedValue('new-index'),
      indexes: jest.fn().mockResolvedValue([{ name: 'userId_1_lessonId_1' }]),
      dropIndex: jest.fn().mockResolvedValue(undefined),
    };
    const courseProgress = {
      bulkWrite: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      createIndex: jest.fn().mockResolvedValue('course-index'),
    };
    const courses = {
      find: jest.fn().mockReturnValue({
        toArray: jest
          .fn()
          .mockResolvedValue([
            { _id: courseId, modules: [{ lessons: [{ _id: lessonId }] }] },
          ]),
      }),
    };
    const connection = {
      collection: jest.fn((name: string) => {
        if (name === 'lessonprogresses') return lessonProgress;
        if (name === 'courseprogresses') return courseProgress;
        return courses;
      }),
    };

    await learningProgressTrackingMigration.up(connection as never);

    expect(courseProgress.bulkWrite).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          updateOne: expect.objectContaining({
            filter: { userId, courseId },
            update: expect.objectContaining({
              $set: expect.objectContaining({ completedAt }),
            }),
            upsert: true,
          }),
        }),
      ],
      { ordered: false },
    );
    expect(lessonProgress.createIndex).toHaveBeenCalledWith(
      { userId: 1, courseId: 1, lessonId: 1 },
      { unique: true, name: 'userId_1_courseId_1_lessonId_1' },
    );
    expect(lessonProgress.dropIndex).toHaveBeenCalledWith(
      'userId_1_lessonId_1',
    );
    expect(courseProgress.createIndex).toHaveBeenCalledTimes(2);
  });
});
