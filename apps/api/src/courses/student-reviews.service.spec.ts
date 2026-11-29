import { Types } from 'mongoose';
import { CourseAccessDeniedException } from '../common/exceptions';
import { AuthUser } from '../common';
import { ListStudentReviewsQueryDto } from './dto/student-review-query.dto';
import { CourseStudentReviewsService } from './services/course-student-reviews.service';
import { LearningService } from './services/learning.service';

describe('CourseStudentReviewsService', () => {
  const courseId = new Types.ObjectId();
  const userId = new Types.ObjectId();
  const tutorId = new Types.ObjectId();
  const actor: AuthUser = {
    id: String(userId),
    role: 'student',
    email: 'private@example.test',
  };
  const courses = { findOne: jest.fn() };
  const reviews = {
    create: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    deleteOne: jest.fn(),
    aggregate: jest.fn(),
  };
  const progress = { getCourseProgress: jest.fn() };
  const storage = { signedGet: jest.fn() };
  const service = new CourseStudentReviewsService(
    reviews as never,
    courses as never,
    progress as never,
    storage as never,
  );
  const record = {
    _id: new Types.ObjectId(),
    courseId,
    userId,
    rating: 5,
    comment: 'A helpful course!',
    createdAt: new Date('2026-10-01'),
    updatedAt: new Date('2026-10-01'),
  };
  const author = {
    _id: userId,
    displayName: 'Learner',
    avatarPath: 'private/avatar',
    email: 'private@example.test',
    deactivated: false,
  };

  beforeEach(() => {
    jest.resetAllMocks();
    courses.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: courseId, tutorId }),
    });
    progress.getCourseProgress.mockResolvedValue({
      status: 'IN_PROGRESS',
      progressPercentage: 0,
    });
    reviews.create.mockResolvedValue(record);
    reviews.findOne.mockResolvedValue(null);
    reviews.findOneAndUpdate.mockResolvedValue({ ...record, rating: 3 });
    reviews.deleteOne.mockResolvedValue({ deletedCount: 1 });
    reviews.aggregate.mockResolvedValue([]);
    storage.signedGet.mockResolvedValue({
      url: 'https://example.test/signed-avatar',
    });
  });

  it.each(['student', 'tutor', 'admin'] as const)(
    'allows an enrolled %s who started learning at 0%%',
    async (role) => {
      expect(
        await service.create(
          String(courseId),
          { ...actor, role },
          { rating: 5 },
        ),
      ).toMatchObject({ rating: 5 });
      expect(reviews.create).toHaveBeenCalledWith({
        courseId: String(courseId),
        userId: actor.id,
        rating: 5,
        comment: '',
      });
    },
  );
  it('allows completed learners', async () => {
    progress.getCourseProgress.mockResolvedValue({ status: 'COMPLETED' });
    await expect(
      service.create(String(courseId), actor, { rating: 5 }),
    ).resolves.toMatchObject({ rating: 5 });
  });
  it('rejects the course owner before checking enrolment', async () => {
    await expect(
      service.create(
        String(courseId),
        { ...actor, id: String(tutorId), role: 'tutor' },
        { rating: 5 },
      ),
    ).rejects.toThrow('own course');
    expect(progress.getCourseProgress).not.toHaveBeenCalled();
    expect(reviews.create).not.toHaveBeenCalled();
  });
  it('rejects non-enrolled and not-started learners using the same eligibility returned to the UI', async () => {
    for (const failure of ['enrolment', 'progress']) {
      if (failure === 'enrolment')
        progress.getCourseProgress.mockRejectedValue(
          new CourseAccessDeniedException(String(courseId)),
        );
      else
        progress.getCourseProgress.mockResolvedValue({ status: 'NOT_STARTED' });
      const mine = await service.mine(String(courseId), actor);
      expect(mine.eligible).toBe(false);
      await expect(
        service.create(String(courseId), actor, { rating: 5 }),
      ).rejects.toThrow(mine.reason!);
    }
    expect(reviews.create).not.toHaveBeenCalled();
  });
  it('does not turn a database/progress failure into an eligibility decision', async () => {
    progress.getCourseProgress.mockRejectedValue(
      new Error('database unavailable'),
    );
    await expect(service.mine(String(courseId), actor)).rejects.toThrow(
      'database unavailable',
    );
  });
  it('requires a published existing course for list, mine, create and update', async () => {
    courses.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue(null),
    });
    for (const action of [
      () => service.list(String(courseId), new ListStudentReviewsQueryDto()),
      () => service.mine(String(courseId), actor),
      () => service.create(String(courseId), actor, { rating: 3 }),
      () => service.update(String(courseId), actor, { rating: 2 }),
    ])
      await expect(action()).rejects.toThrow('Course not found');
    expect(courses.findOne).toHaveBeenCalledWith({
      _id: String(courseId),
      status: 'published',
    });
    expect(reviews.create).not.toHaveBeenCalled();
  });
  it('converts a racing duplicate create into a readable conflict and propagates other failures', async () => {
    reviews.create.mockRejectedValue({ code: 11000, keyValue: { userId } });
    await expect(
      service.create(String(courseId), actor, { rating: 3 }),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('already reviewed'),
    });
    reviews.create.mockRejectedValue(new Error('database unavailable'));
    await expect(
      service.create(String(courseId), actor, { rating: 3 }),
    ).rejects.toThrow('database unavailable');
  });
  it('returns an existing own review without rechecking progress after reset', async () => {
    reviews.findOne.mockResolvedValue(record);
    expect(await service.mine(String(courseId), actor)).toMatchObject({
      eligible: true,
      review: { id: String(record._id), rating: 5 },
    });
    expect(progress.getCourseProgress).not.toHaveBeenCalled();
  });
  it('updates only the current user, accepts rating-only/comment-only and does not require progress', async () => {
    for (const dto of [{ rating: 3 }, { comment: '' }]) {
      await service.update(String(courseId), actor, dto);
      expect(reviews.findOneAndUpdate).toHaveBeenLastCalledWith(
        { courseId: String(courseId), userId: actor.id },
        { $set: dto },
        { new: true, runValidators: true },
      );
    }
    expect(progress.getCourseProgress).not.toHaveBeenCalled();
  });
  it('rejects an empty patch and handles missing/other-owned reviews', async () => {
    await expect(service.update(String(courseId), actor, {})).rejects.toThrow(
      'Provide a rating',
    );
    reviews.findOneAndUpdate.mockResolvedValue(null);
    await expect(
      service.update(String(courseId), actor, { rating: 3 }),
    ).rejects.toThrow('Your review was not found');
    reviews.deleteOne.mockResolvedValue({ deletedCount: 0 });
    await expect(service.remove(String(courseId), actor)).rejects.toThrow(
      'Your review was not found',
    );
  });
  it('deletes only the owner, including on a hidden course, and allows a new eligible review', async () => {
    await service.remove(String(courseId), actor);
    expect(reviews.deleteOne).toHaveBeenCalledWith({
      courseId: String(courseId),
      userId: actor.id,
    });
    expect(courses.findOne).not.toHaveBeenCalled();
    await expect(
      service.create(String(courseId), actor, { rating: 5 }),
    ).resolves.toMatchObject({ rating: 5 });
  });
  it.each(['newest', 'highest', 'lowest'] as const)(
    'uses stable indexed %s order, bounded pagination and a safe author response',
    async (sort) => {
      reviews.aggregate.mockResolvedValue([
        {
          items: [{ ...record, author }],
          summary: [{ averageRating: 4.33333, reviewCount: 21 }],
        },
      ]);
      const result = await service.list(String(courseId), {
        page: 2,
        limit: 10,
        sort,
      });
      expect(result).toMatchObject({
        averageRating: 4.3,
        reviewCount: 21,
        page: 2,
        pageCount: 3,
        total: 21,
      });
      const pipeline = reviews.aggregate.mock.calls[0][0];
      expect(pipeline[1]).toEqual({
        $sort: {
          ...(sort !== 'newest' ? { rating: sort === 'highest' ? -1 : 1 } : {}),
          createdAt: -1,
          _id: -1,
        },
      });
      expect(pipeline.at(-1).$facet.items).toEqual([
        { $skip: 10 },
        { $limit: 10 },
      ]);
      expect(result.items[0].author).toEqual({
        id: String(userId),
        displayName: 'Learner',
        avatarUrl: 'https://example.test/signed-avatar',
      });
      expect(JSON.stringify(result)).not.toMatch(
        /email|avatarPath|userId|deactivated/,
      );
    },
  );
  it('anonymizes deactivated authors without changing their rating/count or signing their avatar', async () => {
    reviews.aggregate.mockResolvedValue([
      {
        items: [{ ...record, author: { ...author, deactivated: true } }],
        summary: [{ averageRating: 5, reviewCount: 1 }],
      },
    ]);
    expect(
      await service.list(String(courseId), new ListStudentReviewsQueryDto()),
    ).toMatchObject({
      averageRating: 5,
      reviewCount: 1,
      items: [{ author: { displayName: 'CodeNest learner' } }],
    });
    expect(storage.signedGet).not.toHaveBeenCalled();
  });
  it('handles empty results and unavailable avatar storage', async () => {
    expect(
      await service.list(String(courseId), new ListStudentReviewsQueryDto()),
    ).toMatchObject({
      items: [],
      averageRating: null,
      reviewCount: 0,
      pageCount: 1,
    });
    storage.signedGet.mockRejectedValue(new Error('storage unavailable'));
    reviews.aggregate.mockResolvedValue([
      {
        items: [{ ...record, author }],
        summary: [{ averageRating: 5, reviewCount: 1 }],
      },
    ]);
    expect(
      (await service.list(String(courseId), new ListStudentReviewsQueryDto()))
        .items[0].author,
    ).toEqual({ id: String(userId), displayName: 'Learner' });
  });
  it('batches catalogue summaries, rounds once and returns null for unrated courses', async () => {
    const emptyId = String(new Types.ObjectId());
    reviews.aggregate.mockResolvedValue([
      { _id: courseId, averageRating: 11 / 3, reviewCount: 3 },
    ]);
    const result = await service.summaries([String(courseId), emptyId]);
    expect(result.get(String(courseId))).toEqual({
      averageRating: 3.7,
      reviewCount: 3,
    });
    expect(result.get(emptyId)).toEqual({
      averageRating: null,
      reviewCount: 0,
    });
    expect(reviews.aggregate).toHaveBeenCalledTimes(1);
    expect(reviews.aggregate.mock.calls[0][0]).toContainEqual({
      $unwind: '$author',
    });
    reviews.aggregate.mockClear();
    expect(await service.summaries([])).toEqual(new Map());
    expect(reviews.aggregate).not.toHaveBeenCalled();
  });
  it('returns null ratings for empty courses and skips the query when no courses are owned', async () => {
    expect(await service.analytics([String(courseId)])).toEqual({
      summary: { averageRating: null, reviewCount: 0 },
      courses: new Map([
        [String(courseId), { averageRating: null, reviewCount: 0 }],
      ]),
      recentReviews: [],
    });
    expect(reviews.aggregate).toHaveBeenCalledTimes(1);
    reviews.aggregate.mockClear();
    expect(await service.analytics([])).toEqual({
      summary: { averageRating: null, reviewCount: 0 },
      courses: new Map(),
      recentReviews: [],
    });
    expect(reviews.aggregate).not.toHaveBeenCalled();
  });
  it('uses the raw weighted overall rating rather than averaging rounded course ratings', async () => {
    const secondId = new Types.ObjectId();
    const unratedId = String(new Types.ObjectId());
    reviews.aggregate.mockResolvedValue([
      {
        summary: [{ averageRating: 17 / 8, reviewCount: 8 }],
        courses: [
          { _id: courseId, averageRating: 7 / 6, reviewCount: 6 },
          { _id: secondId, averageRating: 5, reviewCount: 2 },
        ],
        recentReviews: [],
      },
    ]);
    const result = await service.analytics([
      String(courseId),
      String(secondId),
      unratedId,
    ]);
    expect(result.summary).toEqual({ averageRating: 2.1, reviewCount: 8 });
    expect(result.courses).toEqual(
      new Map([
        [String(courseId), { averageRating: 1.2, reviewCount: 6 }],
        [String(secondId), { averageRating: 5, reviewCount: 2 }],
        [unratedId, { averageRating: null, reviewCount: 0 }],
      ]),
    );
    const pipeline = reviews.aggregate.mock.calls[0][0];
    expect(pipeline[0]).toEqual({
      $match: {
        courseId: { $in: [courseId, secondId, new Types.ObjectId(unratedId)] },
        $expr: {
          $and: [
            { $eq: [{ $type: '$courseId' }, 'objectId'] },
            { $eq: [{ $type: '$userId' }, 'objectId'] },
          ],
        },
      },
    });
    expect(pipeline.at(-1).$facet.summary).toEqual([
      {
        $group: {
          _id: null,
          averageRating: { $avg: '$rating' },
          reviewCount: { $sum: 1 },
        },
      },
    ]);
    expect(reviews.aggregate).toHaveBeenCalledTimes(1);
    expect(courses.findOne).not.toHaveBeenCalled();
    expect(progress.getCourseProgress).not.toHaveBeenCalled();
  });
  it('uses the canonical missing-author exclusion without filtering deactivated authors', async () => {
    await service.analytics([String(courseId)]);
    const analyticsPipeline = reviews.aggregate.mock.calls[0][0];
    await service.summaries([String(courseId)]);
    const summariesPipeline = reviews.aggregate.mock.calls[1][0];
    expect(analyticsPipeline.slice(1, 3)).toEqual(
      summariesPipeline.slice(1, 3),
    );
    expect(analyticsPipeline[2]).toEqual({ $unwind: '$author' });
    expect(JSON.stringify(analyticsPipeline)).not.toContain(
      '"deactivated":false',
    );
    expect(storage.signedGet).not.toHaveBeenCalled();
  });
  it('bounds recent reviews, uses stable newest ordering and returns only anonymous Unicode-safe excerpts', async () => {
    const comment = `${'🙂'.repeat(239)}A🙂private suffix`;
    reviews.aggregate.mockResolvedValue([
      {
        summary: [{ averageRating: 5, reviewCount: 1 }],
        courses: [{ _id: courseId, averageRating: 5, reviewCount: 1 }],
        recentReviews: [
          { ...record, comment, author, privateProfile: 'secret' },
        ],
      },
    ]);
    const result = await service.analytics([String(courseId)]);
    expect(result.recentReviews).toEqual([
      {
        id: String(record._id),
        courseId: String(courseId),
        rating: 5,
        comment: `${'🙂'.repeat(239)}A`,
        createdAt: record.createdAt,
      },
    ]);
    expect([...result.recentReviews[0].comment]).toHaveLength(240);
    expect(JSON.stringify(result)).not.toMatch(
      /email|author|avatar|userId|privateProfile|private suffix/,
    );
    const recentPipeline =
      reviews.aggregate.mock.calls[0][0].at(-1).$facet.recentReviews;
    expect(recentPipeline).toEqual([
      { $sort: { createdAt: -1, _id: -1 } },
      { $limit: 5 },
      { $project: { courseId: 1, rating: 1, comment: 1, createdAt: 1 } },
    ]);
    expect(storage.signedGet).not.toHaveBeenCalled();
  });
  it('adds shared canonical ratings to catalogue and detail with one batch per response', async () => {
    const course = {
      _id: courseId,
      toObject: () => ({ _id: courseId, title: 'Course' }),
    };
    const query = {
      select: jest.fn().mockReturnThis(),
      populate: jest.fn().mockReturnThis(),
      sort: jest.fn().mockResolvedValue([course]),
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve(course).then(resolve),
    };
    const courseModel = {
      find: jest.fn().mockReturnValue(query),
      findOne: jest.fn().mockReturnValue(query),
    };
    const summaries = {
      summaries: jest
        .fn()
        .mockResolvedValue(
          new Map([[String(courseId), { averageRating: 4, reviewCount: 3 }]]),
        ),
    };
    const learning = new LearningService(
      courseModel as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      summaries as never,
      {} as never,
    );
    expect(await learning.list({})).toEqual([
      { _id: courseId, title: 'Course', averageRating: 4, reviewCount: 3 },
    ]);
    expect(summaries.summaries).toHaveBeenLastCalledWith([String(courseId)]);
    expect(await learning.detail(String(courseId))).toMatchObject({
      averageRating: 4,
      reviewCount: 3,
    });
    expect(await learning.detail(String(courseId).toUpperCase())).toMatchObject(
      { averageRating: 4, reviewCount: 3 },
    );
    expect(summaries.summaries).toHaveBeenLastCalledWith([String(courseId)]);
  });
});
