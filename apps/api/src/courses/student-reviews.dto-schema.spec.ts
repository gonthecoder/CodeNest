import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { createConnection, Types } from 'mongoose';
import { ListStudentReviewsQueryDto } from './dto/student-review-query.dto';
import {
  CreateStudentReviewDto,
  UpdateStudentReviewDto,
} from './dto/student-review.dto';
import { CourseStudentReviewSchema } from './schemas/course-student-review.schema';

const validation = { whitelist: true, forbidNonWhitelisted: true };

describe('Student review validation and schema', () => {
  const connection = createConnection();
  const Review = connection.model(
    'ReviewValidationFixture',
    CourseStudentReviewSchema,
  );
  const references = {
    courseId: new Types.ObjectId(),
    userId: new Types.ObjectId(),
  };
  afterAll(() => connection.close());

  it.each([undefined, null, 0, 6, -1, 1.5, '5', true])(
    'rejects invalid API rating %s',
    async (rating) => {
      expect(
        await validate(
          plainToInstance(CreateStudentReviewDto, { rating }),
          validation,
        ),
      ).not.toEqual([]);
    },
  );
  it.each([1, 2, 3, 4, 5])(
    'accepts integer rating %i without a comment',
    async (rating) => {
      expect(
        await validate(
          plainToInstance(CreateStudentReviewDto, { rating }),
          validation,
        ),
      ).toEqual([]);
    },
  );
  it.each([null, 4, 'short', 'x'.repeat(2001)])(
    'rejects invalid comment %s',
    async (comment) => {
      expect(
        await validate(
          plainToInstance(CreateStudentReviewDto, { rating: 5, comment }),
          validation,
        ),
      ).not.toEqual([]);
    },
  );
  it('trims comments and accepts whitespace-only as an optional empty comment', async () => {
    for (const [input, expected] of [
      ['  Helpful course!  ', 'Helpful course!'],
      ['   ', ''],
    ]) {
      const dto = plainToInstance(CreateStudentReviewDto, {
        rating: 5,
        comment: input,
      });
      expect(await validate(dto, validation)).toEqual([]);
      expect(dto.comment).toBe(expected);
    }
  });
  it('counts Unicode characters consistently in API and schema validation', async () => {
    const comment = '🌟'.repeat(2000);
    expect(
      await validate(
        plainToInstance(CreateStudentReviewDto, { rating: 5, comment }),
        validation,
      ),
    ).toEqual([]);
    expect(
      new Review({ ...references, rating: 5, comment }).validateSync(),
    ).toBeUndefined();
  });
  it.each([
    { userId: String(references.userId) },
    { courseId: String(references.courseId) },
    { author: 'someone' },
  ])('rejects client ownership fields %s', async (extra) => {
    expect(
      await validate(
        plainToInstance(CreateStudentReviewDto, { rating: 5, ...extra }),
        validation,
      ),
    ).not.toEqual([]);
  });
  it('validates partial updates without allowing nulls', async () => {
    for (const input of [{ rating: 1 }, { comment: '' }])
      expect(
        await validate(
          plainToInstance(UpdateStudentReviewDto, input),
          validation,
        ),
      ).toEqual([]);
    for (const input of [{ rating: null }, { comment: null }])
      expect(
        await validate(
          plainToInstance(UpdateStudentReviewDto, input),
          validation,
        ),
      ).not.toEqual([]);
  });
  it.each([
    { page: '0' },
    { page: '1.5' },
    { page: '1000001' },
    { limit: '0' },
    { limit: '51' },
    { limit: '' },
    { limit: 'abc' },
    { sort: 'oldest' },
    { userId: 'other' },
  ])('rejects invalid pagination/sort %s', async (input) => {
    expect(
      await validate(
        plainToInstance(ListStudentReviewsQueryDto, input),
        validation,
      ),
    ).not.toEqual([]);
  });
  it('provides bounded pagination defaults and all three sort orders', async () => {
    expect(new ListStudentReviewsQueryDto()).toEqual({
      page: 1,
      limit: 10,
      sort: 'newest',
    });
    for (const sort of ['newest', 'highest', 'lowest'])
      expect(
        await validate(
          plainToInstance(ListStudentReviewsQueryDto, { sort, limit: '50' }),
          validation,
        ),
      ).toEqual([]);
  });
  it.each([0, 6, 2.5, undefined])(
    'enforces rating at the schema boundary: %s',
    (rating) => {
      expect(
        new Review({ ...references, rating }).validateSync()?.errors.rating,
      ).toBeDefined();
    },
  );
  it('requires canonical references, trims comments and declares timestamps', () => {
    const missing = new Review({ rating: 3 }).validateSync();
    expect(missing?.errors.courseId).toBeDefined();
    expect(missing?.errors.userId).toBeDefined();
    const review = new Review({
      ...references,
      rating: 5,
      comment: '  A useful course  ',
    });
    expect(review.validateSync()).toBeUndefined();
    expect(review.comment).toBe('A useful course');
    expect(CourseStudentReviewSchema.options.timestamps).toBe(true);
    expect(CourseStudentReviewSchema.path('createdAt')).toBeDefined();
    expect(CourseStudentReviewSchema.path('updatedAt')).toBeDefined();
  });
  it('rejects short/long schema comments and declares a unique user/course index and real sort indexes', () => {
    for (const comment of ['short', 'x'.repeat(2001)])
      expect(
        new Review({ ...references, rating: 5, comment }).validateSync()?.errors
          .comment,
      ).toBeDefined();
    expect(CourseStudentReviewSchema.indexes()).toEqual(
      expect.arrayContaining([
        [{ userId: 1, courseId: 1 }, expect.objectContaining({ unique: true })],
        [{ courseId: 1, createdAt: -1, _id: -1 }, expect.any(Object)],
        [
          { courseId: 1, rating: -1, createdAt: -1, _id: -1 },
          expect.any(Object),
        ],
        [
          { courseId: 1, rating: 1, createdAt: -1, _id: -1 },
          expect.any(Object),
        ],
      ]),
    );
  });
});
