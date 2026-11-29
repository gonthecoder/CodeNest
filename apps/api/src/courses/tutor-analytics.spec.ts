import { Types } from 'mongoose';
import { TutorAnalyticsService } from './services/tutor-analytics.service';

const id = (value: number) =>
  new Types.ObjectId(value.toString(16).padStart(24, '0'));
const course = (value: number, lessons: number[], status = 'published') => ({
  _id: id(value),
  title: `Course ${value}`,
  status,
  modules: [{ lessons: lessons.map((value) => ({ _id: id(value) })) }],
});
function cursor<T>(rows: T[], failure?: Error) {
  async function* records() {
    yield* rows;
    if (failure) throw failure;
  }
  return Object.assign(records(), {
    close: jest.fn().mockResolvedValue(undefined),
  });
}
function query<T>(rows: T[]) {
  return {
    select: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(rows),
  };
}

describe('TutorAnalyticsService aggregate metrics', () => {
  const tutor = {
    id: String(id(100)),
    role: 'tutor' as const,
    email: 'private@example.test',
  };
  const courses = { find: jest.fn() };
  const enrolments = { aggregate: jest.fn() };
  const lessons = { aggregate: jest.fn() };
  const quizzes = { find: jest.fn() };
  const attempts = { aggregate: jest.fn() };
  const tags = { find: jest.fn() };
  const reviews = { analytics: jest.fn() };
  const payments = { aggregate: jest.fn() };
  const service = new TutorAnalyticsService(
    courses as never,
    enrolments as never,
    lessons as never,
    quizzes as never,
    attempts as never,
    tags as never,
    reviews as never,
    payments as never,
  );
  let progressCursor: ReturnType<typeof cursor>;
  let attemptCursor: ReturnType<typeof cursor>;

  beforeEach(() => {
    jest.clearAllMocks();
    courses.find.mockReturnValue(query([course(1, [10, 11])]));
    enrolments.aggregate.mockResolvedValue([{ courses: [], summary: [] }]);
    payments.aggregate.mockResolvedValue([]);
    progressCursor = cursor([]);
    attemptCursor = cursor([]);
    lessons.aggregate.mockImplementation(() => ({
      cursor: () => progressCursor,
    }));
    attempts.aggregate.mockImplementation(() => ({
      cursor: () => attemptCursor,
    }));
    quizzes.find.mockReturnValue(query([]));
    tags.find.mockReturnValue(query([]));
    reviews.analytics.mockResolvedValue({
      summary: { averageRating: null, reviewCount: 0 },
      courses: new Map(),
      recentReviews: [],
    });
  });

  it('returns honest no-data metrics without querying learner collections for a tutor with no courses', async () => {
    courses.find.mockReturnValue(query([]));
    await expect(service.overview(tutor)).resolves.toEqual({
      summary: {
        totalCourses: 0,
        uniqueStudents: 0,
        totalEnrollments: 0,
        eligibleEnrollments: 0,
        completedEnrollments: 0,
        completionRate: null,
        averageQuizScore: null,
        quizAttemptCount: 0,
        averageRating: null,
        reviewCount: 0,
        tutorRevenueVnd: 0,
      },
      courses: [],
      topics: [],
      recentReviews: [],
    });
    expect(courses.find).toHaveBeenCalledWith({
      tutorId: tutor.id,
      $expr: { $eq: [{ $type: '$tutorId' }, 'objectId'] },
    });
    for (const model of [enrolments, lessons, attempts, payments])
      expect(model.aggregate).not.toHaveBeenCalled();
    expect(reviews.analytics).not.toHaveBeenCalled();
    expect(quizzes.find).not.toHaveBeenCalled();
  });

  it('sums snapshotted paid Sandbox revenue in the authenticated tutor and course scope', async () => {
    courses.find.mockReturnValue(query([course(1, []), course(2, [])]));
    payments.aggregate.mockResolvedValue([{ _id: id(1), amount: 90000 }]);
    const result = await service.overview(tutor);

    expect(payments.aggregate.mock.calls[0][0]).toMatchObject([
      {
        $match: {
          status: 'paid',
          currency: 'VND',
          tutorId: id(100),
          courseId: { $in: [id(1), id(2)] },
        },
      },
      { $group: { _id: '$courseId', amount: { $sum: '$tutorRevenueVnd' } } },
    ]);
    expect(result.summary.tutorRevenueVnd).toBe(90000);
    expect(result.courses.map((item) => item.tutorRevenueVnd)).toEqual([
      90000, 0,
    ]);
  });

  it('includes every owned course status and leaves empty course metrics null', async () => {
    const statuses = [
      'published',
      'draft',
      'pending_review',
      'rejected',
      'hidden',
    ];
    courses.find.mockReturnValue(
      query(statuses.map((status, index) => course(index + 1, [], status))),
    );
    const result = await service.overview(tutor);
    expect(result.summary).toMatchObject({
      totalCourses: 5,
      completionRate: null,
      averageQuizScore: null,
      averageRating: null,
    });
    expect(result.courses.map((item) => item.status)).toEqual(statuses);
    for (const item of result.courses)
      expect(item).toMatchObject({
        enrollments: 0,
        completedEnrollments: 0,
        completionRate: null,
      });
    expect(attempts.aggregate).not.toHaveBeenCalled();
    expect(progressCursor.close).toHaveBeenCalledTimes(1);
  });

  it('includes NOT_STARTED enrolments but excludes zero-lesson courses from completion and uses current curriculum', async () => {
    courses.find.mockReturnValue(
      query([course(1, [10, 11]), course(2, [20], 'hidden'), course(3, [])]),
    );
    enrolments.aggregate.mockResolvedValue([
      {
        courses: [
          { _id: id(1), enrollments: 3 },
          { _id: id(2), enrollments: 2 },
          { _id: id(3), enrollments: 1 },
        ],
        summary: [{ uniqueStudents: 4, totalEnrollments: 6 }],
      },
    ]);
    progressCursor = cursor([
      { courseId: id(1), lessonIds: [id(10), id(11), id(99)] },
      { courseId: id(1), lessonIds: [id(10)] },
      { courseId: id(1), lessonIds: [id(99)] },
      { courseId: id(2), lessonIds: [id(20)] },
      { courseId: id(2), lessonIds: [id(20), id(20)] },
      { courseId: id(3), lessonIds: [id(99)] },
    ]);
    const result = await service.overview(tutor);
    expect(result.summary).toMatchObject({
      totalCourses: 3,
      uniqueStudents: 4,
      totalEnrollments: 6,
      eligibleEnrollments: 5,
      completedEnrollments: 3,
      completionRate: 60,
    });
    expect(result.courses.map((item) => item.completionRate)).toEqual([
      33.3,
      100,
      null,
    ]);
    const progressPipeline = lessons.aggregate.mock.calls[0][0];
    expect(progressPipeline[0]).toEqual({
      $match: {
        courseId: { $in: [id(1), id(2), id(3)] },
        completed: true,
        $expr: {
          $and: [
            { $eq: [{ $type: '$courseId' }, 'objectId'] },
            { $eq: [{ $type: '$userId' }, 'objectId'] },
            { $eq: [{ $type: '$lessonId' }, 'objectId'] },
            { $eq: [{ $type: '$completed' }, 'bool'] },
          ],
        },
      },
    });
    expect(progressPipeline).toContainEqual({
      $match: { 'enrolment.0': { $exists: true } },
    });
    expect(
      progressPipeline.find((stage: { $lookup?: unknown }) => stage.$lookup)
        .$lookup,
    ).toMatchObject({
      from: 'enrolments',
      let: { userId: '$userId', courseId: '$courseId' },
      pipeline: expect.arrayContaining([
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ['$userId', '$$userId'] },
                { $eq: ['$courseId', '$$courseId'] },
              ],
            },
          },
        },
      ]),
    });
    expect(enrolments.aggregate).toHaveBeenCalledTimes(1);
    expect(enrolments.aggregate.mock.calls[0][0][0]).toEqual({
      $match: {
        courseId: { $in: [id(1), id(2), id(3)] },
        $expr: {
          $and: [
            { $eq: [{ $type: '$userId' }, 'objectId'] },
            { $eq: [{ $type: '$courseId' }, 'objectId'] },
          ],
        },
      },
    });
    expect(lessons.aggregate).toHaveBeenCalledTimes(1);
  });

  it('uses only selected valid attempts, active topic names and weighted raw overall scores', async () => {
    courses.find.mockReturnValue(query([course(1, [10]), course(2, [20])]));
    quizzes.find.mockReturnValue(
      query([
        { _id: id(50), courseId: id(1) },
        { _id: id(51), courseId: id(2) },
      ]),
    );
    tags.find.mockReturnValue(
      query([
        { _id: id(70), name: 'Renamed topic' },
        { _id: id(71), name: 'Other topic' },
      ]),
    );
    attemptCursor = cursor([
      {
        courseId: id(1),
        score: 0,
        tagScores: { [String(id(70))]: 30, [String(id(99))]: 100 },
      },
      {
        courseId: id(1),
        score: 0,
        tagScores: { [String(id(70))]: '100', [String(id(71))]: -1 },
      },
      {
        courseId: id(1),
        score: 1,
        tagScores: new Map([
          [String(id(70)), 90],
          [String(id(71)), 80],
        ]),
      },
      { courseId: id(2), score: 1, tagScores: { [String(id(71))]: 100 } },
      { courseId: id(1), score: '100', tagScores: { [String(id(70))]: 100 } },
    ]);
    const result = await service.overview(tutor);
    expect(result.summary).toMatchObject({
      averageQuizScore: 1,
      quizAttemptCount: 4,
    });
    expect(result.courses.map((item) => item.averageQuizScore)).toEqual([0, 1]);
    expect(result.topics).toEqual([
      {
        topicId: String(id(71)),
        name: 'Other topic',
        averageScore: 90,
        attemptCount: 2,
      },
      {
        topicId: String(id(70)),
        name: 'Renamed topic',
        averageScore: 60,
        attemptCount: 2,
      },
    ]);
    expect(quizzes.find).toHaveBeenCalledWith({
      tutorId: tutor.id,
      courseId: { $in: [id(1), id(2)] },
      $expr: {
        $and: [
          { $eq: [{ $type: '$tutorId' }, 'objectId'] },
          { $eq: [{ $type: '$courseId' }, 'objectId'] },
        ],
      },
    });
    expect(tags.find).toHaveBeenCalledWith({ active: true });
    const pipeline = attempts.aggregate.mock.calls[0][0];
    expect(pipeline[0]).toEqual({
      $match: {
        quizId: { $in: [id(50), id(51)] },
        score: { $gte: 0, $lte: 100 },
        $expr: {
          $and: [
            { $eq: [{ $type: '$quizId' }, 'objectId'] },
            { $eq: [{ $type: '$studentId' }, 'objectId'] },
            { $in: [{ $type: '$score' }, ['double', 'int', 'long']] },
          ],
        },
      },
    });
    expect(pipeline[1]).toEqual({
      $sort: { quizId: 1, studentId: 1, createdAt: -1, _id: -1 },
    });
    expect(pipeline[2].$group).toEqual({
      _id: { quizId: '$quizId', studentId: '$studentId' },
      score: { $first: '$score' },
      tagScores: { $first: '$tagScores' },
    });
    expect(pipeline).toContainEqual({
      $match: { 'enrolment.0': { $exists: true } },
    });
    expect(pipeline.at(-1)).toEqual({
      $project: { _id: 0, courseId: 1, score: 1, tagScores: 1 },
    });
    expect(JSON.stringify(result)).not.toMatch(
      /studentId|userId|answers|email|tagScores/,
    );
    expect(attemptCursor.close).toHaveBeenCalledTimes(1);
  });

  it('reuses canonical rating aggregates and scoped recent reviews without averaging rounded course ratings', async () => {
    const review = {
      id: String(id(90)),
      courseId: String(id(1)),
      rating: 5,
      comment: 'Helpful course.',
      createdAt: new Date(),
    };
    reviews.analytics.mockResolvedValue({
      summary: { averageRating: 4.3, reviewCount: 3 },
      courses: new Map([
        [String(id(1)), { averageRating: 4.3, reviewCount: 3 }],
      ]),
      recentReviews: [review],
    });
    const result = await service.overview(tutor);
    expect(reviews.analytics).toHaveBeenCalledWith([String(id(1))]);
    expect(result.summary).toMatchObject({
      averageRating: 4.3,
      reviewCount: 3,
    });
    expect(result.courses[0]).toMatchObject({
      averageRating: 4.3,
      reviewCount: 3,
    });
    expect(result.recentReviews).toEqual([review]);
  });

  it('closes the progress cursor and propagates failures instead of inventing empty metrics', async () => {
    const failure = new Error('Progress unavailable');
    progressCursor = cursor([], failure);
    await expect(service.overview(tutor)).rejects.toBe(failure);
    expect(progressCursor.close).toHaveBeenCalledTimes(1);
  });

  it('closes the attempt cursor when streaming fails', async () => {
    quizzes.find.mockReturnValue(query([{ _id: id(50), courseId: id(1) }]));
    const failure = new Error('Assessment unavailable');
    attemptCursor = cursor([], failure);
    await expect(service.overview(tutor)).rejects.toBe(failure);
    expect(attemptCursor.close).toHaveBeenCalledTimes(1);
  });
});
