import { type Connection, Types } from 'mongoose';

type ProgressGroup = {
  _id: { userId: Types.ObjectId; courseId: Types.ObjectId };
  startedAt: Date;
  lastAccessedAt: Date;
  currentLessonId: Types.ObjectId;
  completedLessonIds: (Types.ObjectId | null)[];
  latestCompletedAt?: Date;
};

export const learningProgressTrackingMigration = {
  version: '011-learning-progress-tracking',
  description:
    'Backfill course-level learning sessions and normalize lesson progress indexes.',
  async up(connection: Connection) {
    const lessonProgress = connection.collection('lessonprogresses');
    const courseProgress = connection.collection('courseprogresses');
    const courses = connection.collection('courses');

    await lessonProgress.updateMany(
      { completed: true, completedAt: { $exists: false } },
      [
        {
          $set: {
            completedAt: { $ifNull: ['$updatedAt', '$createdAt', '$$NOW'] },
          },
        },
      ],
    );
    await lessonProgress.updateMany(
      { completed: { $ne: true }, completedAt: { $exists: true } },
      { $unset: { completedAt: '' } },
    );

    const groups = await lessonProgress
      .aggregate<ProgressGroup>([
        { $sort: { updatedAt: 1, createdAt: 1 } },
        {
          $group: {
            _id: { userId: '$userId', courseId: '$courseId' },
            startedAt: {
              $min: { $ifNull: ['$createdAt', '$updatedAt', '$$NOW'] },
            },
            lastAccessedAt: {
              $max: { $ifNull: ['$updatedAt', '$createdAt', '$$NOW'] },
            },
            currentLessonId: { $last: '$lessonId' },
            completedLessonIds: {
              $addToSet: { $cond: ['$completed', '$lessonId', null] },
            },
            latestCompletedAt: {
              $max: { $cond: ['$completed', '$completedAt', null] },
            },
          },
        },
      ])
      .toArray();

    const courseIds = [
      ...new Set(groups.map((group) => group._id.courseId.toString())),
    ].map((id) => new Types.ObjectId(id));
    const courseDocuments = await courses
      .find({ _id: { $in: courseIds } }, { projection: { modules: 1 } })
      .toArray();
    const lessonsByCourse = new Map<string, string[]>(
      courseDocuments.map((course) => [
        course._id.toString(),
        (course.modules || []).flatMap(
          (module: { lessons?: { _id?: Types.ObjectId }[] }) =>
            (module.lessons || []).flatMap((lesson) =>
              lesson._id ? [lesson._id.toString()] : [],
            ),
        ),
      ]),
    );

    if (groups.length) {
      await courseProgress.bulkWrite(
        groups.map((group) => {
          const currentLessonIds =
            lessonsByCourse.get(group._id.courseId.toString()) || [];
          const completed = new Set(
            group.completedLessonIds
              .filter((id): id is Types.ObjectId => Boolean(id))
              .map(String),
          );
          const courseCompleted =
            currentLessonIds.length > 0 &&
            currentLessonIds.every((id) => completed.has(id));
          return {
            updateOne: {
              filter: group._id,
              update: {
                $setOnInsert: {
                  userId: group._id.userId,
                  courseId: group._id.courseId,
                  startedAt: group.startedAt,
                },
                $set: {
                  currentLessonId: group.currentLessonId,
                  lastAccessedAt: group.lastAccessedAt,
                  ...(courseCompleted && group.latestCompletedAt
                    ? { completedAt: group.latestCompletedAt }
                    : {}),
                },
                ...(!courseCompleted ? { $unset: { completedAt: '' } } : {}),
              },
              upsert: true,
            },
          };
        }),
        { ordered: false },
      );
    }

    await lessonProgress.createIndex(
      { userId: 1, courseId: 1, lessonId: 1 },
      { unique: true, name: 'userId_1_courseId_1_lessonId_1' },
    );
    const lessonIndexes = await lessonProgress.indexes();
    if (lessonIndexes.some((index) => index.name === 'userId_1_lessonId_1'))
      await lessonProgress.dropIndex('userId_1_lessonId_1');

    await courseProgress.createIndex(
      { userId: 1, courseId: 1 },
      { unique: true, name: 'userId_1_courseId_1' },
    );
    await courseProgress.createIndex(
      { userId: 1, lastAccessedAt: -1 },
      { name: 'userId_1_lastAccessedAt_-1' },
    );
  },
} as const;
