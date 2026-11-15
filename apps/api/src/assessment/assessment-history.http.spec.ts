import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import type { AddressInfo } from 'node:net';
import { JwtAuthGuard } from '../common';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { AssessmentController } from './controllers/assessment.controller';
import { AssessmentAnalyticsService } from './services/assessment-analytics.service';
import { AssessmentService } from './services/assessment.service';

const id = (value: number) =>
  new Types.ObjectId(value.toString(16).padStart(24, '0'));
function query<T>(items: T[]) {
  let rows = items;
  const result = {
    select: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn(),
    limit: jest.fn(),
    lean: jest.fn().mockReturnThis(),
    maxTimeMS: jest.fn().mockReturnThis(),
    then: (
      resolve: (value: T[]) => unknown,
      reject?: (error: unknown) => unknown,
    ) => Promise.resolve(rows).then(resolve, reject),
    cursor: () => {
      async function* cursor() {
        yield* rows;
      }
      return Object.assign(cursor(), {
        close: jest.fn().mockResolvedValue(undefined),
      });
    },
  };
  result.sort.mockImplementation(
    (order: { createdAt?: 1 | -1; _id: 1 | -1 }) => {
      const sortable = (row: T) =>
        row as { createdAt?: Date; _id: Types.ObjectId };
      rows = [...rows].sort((a, b) => {
        const diff =
          (sortable(a).createdAt?.getTime() ?? 0) -
          (sortable(b).createdAt?.getTime() ?? 0);
        return (
          (order.createdAt ?? 0) * diff ||
          order._id *
            String(sortable(a)._id).localeCompare(String(sortable(b)._id))
        );
      });
      return result;
    },
  );
  result.skip.mockImplementation((count: number) => {
    rows = rows.slice(count);
    return result;
  });
  result.limit.mockImplementation((count: number) => {
    rows = rows.slice(0, count);
    return result;
  });
  return result;
}

describe('personal assessment HTTP contract', () => {
  let app: INestApplication;
  let base: string;
  const jwt = new JwtService({ secret: 'assessment-http-fixture-secret' });
  const tag = {
    _id: id(20),
    name: 'JavaScript',
    slug: 'javascript',
    active: true,
  };
  const records = [
    {
      _id: id(42),
      quizId: id(50),
      studentId: id(1),
      score: 100,
      tagScores: { [String(tag._id)]: 100 },
      createdAt: new Date('2026-10-16'),
      answers: [{ answerIndex: 2 }],
    },
    {
      _id: id(41),
      quizId: id(51),
      studentId: id(1),
      score: 0,
      tagScores: { [String(tag._id)]: 0 },
      createdAt: new Date('2026-10-16'),
    },
    {
      _id: id(40),
      quizId: id(50),
      studentId: id(2),
      score: 30,
      tagScores: { [String(tag._id)]: 30 },
      createdAt: new Date('2026-10-15'),
    },
  ];
  let rows = [...records];
  const practiceQuiz = (value: number, questions: number[]) => ({
    _id: id(value),
    tagIds: [tag._id],
    tutorId: id(90),
    updatedAt: new Date('2026-10-10'),
    questionIds: questions.map(id),
    published: true,
  });
  const practiceQuestion = (value: number, difficulty: string) => ({
    _id: id(value),
    tagId: tag._id,
    tutorId: id(90),
    updatedAt: new Date('2026-10-10'),
    difficulty,
    answerIndex: 2,
    options: ['Choice A', 'Choice B', 'Choice C', 'Choice D'],
    stem: 'How does operation ' + value + ' behave?',
    source: 'manual',
    status: 'approved',
  });
  const practiceAttempt = (
    value: number,
    quizId: number,
    questions: number[],
    correct: number,
    userId = 1,
  ) => {
    const score = Math.round((correct / questions.length) * 100);
    return {
      _id: id(value),
      quizId: id(quizId),
      studentId: id(userId),
      score,
      tagScores: { [String(tag._id)]: score },
      createdAt: new Date('2026-10-16'),
      answers: questions.map((question, i) => ({
        questionId: id(question),
        answerIndex: i < correct ? 2 : 1,
      })),
    };
  };
  const attempts = { find: jest.fn(), countDocuments: jest.fn() };
  const quizzes = { find: jest.fn() };
  const courses = { find: jest.fn() };
  const tags = { find: jest.fn() };
  const questions = { find: jest.fn() };
  const users = { findOne: jest.fn() };
  let lastQuery: ReturnType<typeof query>;
  const token = (user = 1) =>
    jwt.sign({ id: String(id(user)), role: 'student' });
  const get = (path: string, user?: number) =>
    fetch(base + path, {
      headers:
        user === undefined ? {} : { Authorization: `Bearer ${token(user)}` },
    });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AssessmentController],
      providers: [
        AssessmentAnalyticsService,
        JwtAuthGuard,
        { provide: AssessmentService, useValue: {} },
        { provide: JwtService, useValue: jwt },
        ...Object.entries({
          QuizAttempt: attempts,
          Quiz: quizzes,
          Course: courses,
          Tag: tags,
          QuestionBankItem: questions,
          User: users,
        }).map(([name, model]) => ({
          provide: getModelToken(name),
          useValue: model,
        })),
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    rows = [...records];
    users.findOne.mockImplementation((filter: { _id: string }) => ({
      select: () => ({
        lean: async () =>
          filter._id === String(id(3))
            ? null
            : {
                _id: new Types.ObjectId(filter._id),
                role: 'student',
                email: 'private@test.example',
                skillLevel: 'advanced',
              },
      }),
    }));
    attempts.find.mockImplementation(
      (filter: { studentId: string; quizId?: { $in: string[] } }) => {
        lastQuery = query(
          rows.filter(
            (record) =>
              String(record.studentId) === String(filter.studentId) &&
              (!filter.quizId ||
                filter.quizId.$in.includes(String(record.quizId))),
          ),
        );
        return lastQuery;
      },
    );
    attempts.countDocuments.mockImplementation(
      async (filter: { studentId: string }) =>
        rows.filter(
          (record) => String(record.studentId) === String(filter.studentId),
        ).length,
    );
    quizzes.find.mockReturnValue(
      query([
        {
          _id: id(50),
          title: 'Quiz title',
          courseId: id(60),
          tutorId: id(90),
          published: false,
        },
      ]),
    );
    courses.find.mockReturnValue(
      query([
        { _id: id(60), title: 'Course title', reviewNote: 'private note' },
      ]),
    );
    tags.find.mockReturnValue(query([tag]));
    questions.find.mockReturnValue(query([]));
  });

  it.each([
    '/me/quiz-history',
    '/me/assessment-performance',
    '/me/skill-estimates',
  ])('rejects missing auth on %s', async (path) => {
    expect((await get(path)).status).toBe(401);
    expect(attempts.find).not.toHaveBeenCalled();
  });
  it('rejects disabled/unavailable accounts using current database state', async () => {
    expect((await get('/me/quiz-history', 3)).status).toBe(401);
    expect(users.findOne).toHaveBeenCalledWith({
      _id: String(id(3)),
      deactivated: false,
      emailVerified: true,
    });
    expect(attempts.find).not.toHaveBeenCalled();
  });

  describe('provisional skill estimates', () => {
    const primary = [100, 101, 102, 103, 104];
    const extended = [100, 101, 102, 104, 105];
    const catalogue = [practiceQuiz(52, primary), practiceQuiz(53, extended)];
    const bank = [
      ...primary.map((item, i) =>
        practiceQuestion(item, i < 3 ? 'beginner' : 'intermediate'),
      ),
      practiceQuestion(105, 'intermediate'),
    ];

    beforeEach(() => {
      quizzes.find.mockReturnValue(query(catalogue));
      questions.find.mockReturnValue(query(bank));
    });

    it('uses the authenticated owner and the first valid answer on a timestamp tie', async () => {
      const untouched = { ...practiceAttempt(43, 52, primary, 5), score: 80 };
      const alternate = practiceAttempt(46, 53, extended, 5);
      const first = practiceAttempt(44, 52, primary, 0);
      rows = [
        alternate,
        untouched,
        practiceAttempt(42, 52, primary, 5, 2),
        practiceAttempt(45, 52, primary, 5),
        first,
      ];

      const response = await get('/me/skill-estimates?studentId=' + id(2), 1);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(await response.json()).toEqual({
        selfReportedLevel: 'advanced',
        policyVersion: 'provisional-mvp-v1',
        topics: [
          {
            topicId: String(tag._id),
            topicName: 'JavaScript',
            practiceQuizId: String(id(52)),
            provisionalLevel: null,
            confidence: null,
            status: 'INSUFFICIENT_DATA',
            correct: 1,
            total: 6,
            sampleSize: 6,
            byDifficulty: {
              beginner: { correct: 0, total: 3 },
              intermediate: { correct: 1, total: 3 },
            },
            reasonCodes: ['LOW_SCORE'],
            lastEvidenceAt: alternate.createdAt.toISOString(),
          },
        ],
      });
      expect(attempts.find).toHaveBeenCalledWith({
        studentId: String(id(1)),
        quizId: { $in: [String(id(52)), String(id(53))] },
        createdAt: { $type: 'date' },
      });
      expect(lastQuery.sort).toHaveBeenCalledWith({ createdAt: 1, _id: 1 });
      expect(lastQuery.limit).toHaveBeenCalledWith(1001);
      expect(questions.find).toHaveBeenCalledTimes(1);

      const other = await get('/me/skill-estimates', 2);
      expect(await other.json()).toMatchObject({
        topics: [
          {
            provisionalLevel: 'intermediate',
            confidence: 'low',
            sampleSize: 5,
            correct: 5,
            practiceQuizId: String(id(53)),
          },
        ],
      });
      expect((await get('/me/skill-estimates', 3)).status).toBe(401);
    });

    it('returns insufficient data after the existing clear scope removes owner attempts', async () => {
      rows = [
        practiceAttempt(44, 52, primary, 4),
        practiceAttempt(45, 52, primary, 5, 2),
      ];
      const read = async () => (await get('/me/skill-estimates', 1)).json();
      expect(await read()).toMatchObject({
        topics: [{ sampleSize: 5, correct: 4 }],
      });

      // Existing clear-learning-data contract deletes attempts matching studentId.
      rows = rows.filter((row) => String(row.studentId) !== String(id(1)));
      expect(await read()).toMatchObject({
        selfReportedLevel: 'advanced',
        topics: [
          {
            provisionalLevel: null,
            confidence: null,
            correct: 0,
            total: 0,
            lastEvidenceAt: null,
            reasonCodes: ['NOT_ENOUGH_DISTINCT_QUESTIONS'],
          },
        ],
      });
    });

    it('ignores empty, malformed, inconsistent or stale evidence from legacy attempts', async () => {
      const attempt = practiceAttempt(44, 52, primary, 5);
      const malformed = {
        ...attempt,
        answers: [attempt.answers[0], ...attempt.answers.slice(0, 4)],
      };
      rows = [
        ...records,
        { ...attempt, _id: id(43), quizId: id(999) },
        { ...malformed, _id: id(44) },
        { ...attempt, _id: id(45), createdAt: new Date('2026-10-09') },
        { ...attempt, _id: id(46), answers: [{ answerIndex: 2 }] },
        { ...attempt, _id: id(47), score: 0 },
        { ...attempt, _id: id(48), tagScores: { [String(tag._id)]: 0 } },
        { ...attempt, _id: id(49), createdAt: new Date('invalid') },
      ];
      const response = await get('/me/skill-estimates', 1);
      expect(await response.json()).toMatchObject({
        topics: [
          {
            sampleSize: 0,
            provisionalLevel: null,
            practiceQuizId: String(id(52)),
          },
        ],
      });
    });

    it('has no CTA or level if quiz metadata or membership cannot be corroborated', async () => {
      quizzes.find.mockReturnValue(
        query([
          practiceQuiz(52, primary.slice(0, 4)),
          practiceQuiz(53, [100, 101, 102, 103, 999]),
          { ...practiceQuiz(54, primary), tagIds: [tag._id, id(999)] },
          { ...practiceQuiz(55, primary), tutorId: id(999) },
        ]),
      );
      tags.find.mockReturnValue(query([tag]));
      expect(await (await get('/me/skill-estimates', 1)).json()).toMatchObject({
        topics: [
          {
            practiceQuizId: null,
            provisionalLevel: null,
            reasonCodes: ['NO_ELIGIBLE_PRACTICE'],
          },
        ],
      });
      expect(quizzes.find).toHaveBeenCalledWith({
        published: true,
        tagIds: { $in: [String(tag._id)], $size: 1 },
        'questionIds.4': { $exists: true },
      });
      expect(tags.find).toHaveBeenCalledWith({ active: true });
      expect(questions.find).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'approved',
          source: { $in: ['manual', 'seed'] },
        }),
      );
      expect(attempts.find).not.toHaveBeenCalled();
    });
  });
  it('returns only the authenticated owner, with stable order and safe projections', async () => {
    const response = await get('/me/quiz-history', 1);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({ page: 1, total: 2, pageCount: 1 });
    expect(result.items.map((item: { id: string }) => item.id)).toEqual([
      String(id(42)),
      String(id(41)),
    ]);
    expect(lastQuery.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(lastQuery.select).toHaveBeenCalledWith(
      '_id quizId score tagScores createdAt',
    );
    expect(result.items[0]).toEqual({
      id: String(id(42)),
      quiz: { id: String(id(50)), title: 'Quiz title' },
      course: { id: String(id(60)), title: 'Course title' },
      score: 100,
      tagScores: [
        {
          tag: { _id: String(tag._id), name: tag.name, slug: tag.slug },
          score: 100,
        },
      ],
      createdAt: '2026-10-16T00:00:00.000Z',
    });
    expect(quizzes.find).toHaveBeenCalledTimes(1);
    expect(courses.find).toHaveBeenCalledTimes(1);
    const other = await (await get('/me/quiz-history', 2)).json();
    expect(other.items.map((item: { id: string }) => item.id)).toEqual([
      String(id(40)),
    ]);
  });
  it('paginates and returns an empty out-of-range page with the actual total', async () => {
    const result = await (
      await get('/me/quiz-history?page=2&limit=1', 1)
    ).json();
    expect(result).toMatchObject({ page: 2, total: 2, pageCount: 2 });
    expect(result.items[0].id).toBe(String(id(41)));
    expect(lastQuery.skip).toHaveBeenCalledWith(1);
    expect(lastQuery.limit).toHaveBeenCalledWith(1);
    const empty = await (
      await get('/me/quiz-history?page=3&limit=1', 1)
    ).json();
    expect(empty.items).toEqual([]);
    expect(empty.total).toBe(2);
  });
  it.each([
    'page=0',
    'page=-1',
    'page=1.5',
    'page=abc',
    'page=1000001',
    'limit=0',
    'limit=51',
    'limit=1.5',
    'limit=',
    'userId=another-student',
  ])('rejects invalid or unapproved query %s', async (query) => {
    expect((await get('/me/quiz-history?' + query, 1)).status).toBe(400);
    expect(attempts.find).not.toHaveBeenCalled();
  });
  it('aggregates the owner only and resets metrics after deleted evidence', async () => {
    const result = await (await get('/me/assessment-performance', 1)).json();
    expect(result.assessmentSummary).toMatchObject({
      attemptCount: 2,
      averageScore: 50,
    });
    expect(result.assessmentSummary.topicPerformance[0]).toMatchObject({
      averageScore: 50,
      latestScore: 100,
      bestScore: 100,
      attemptCount: 2,
    });
    rows = rows.filter((record) => String(record.studentId) !== String(id(1)));
    expect(await (await get('/me/quiz-history', 1)).json()).toMatchObject({
      items: [],
      total: 0,
    });
    expect(
      (await (await get('/me/assessment-performance', 1)).json())
        .assessmentSummary,
    ).toEqual({
      attemptCount: 0,
      averageScore: null,
      topicPerformance: [],
      strengths: [],
      developmentAreas: [],
    });
  });
  it('retains scores with deleted quizzes/courses/tags and handles malformed legacy scores', async () => {
    quizzes.find.mockReturnValue(query([]));
    tags.find.mockReturnValue(query([]));
    rows = [{ ...records[0], score: Number.NaN }];
    const result = await (await get('/me/quiz-history', 1)).json();
    expect(result.items[0]).toMatchObject({
      quiz: { title: 'Assessment' },
      course: null,
      score: null,
      tagScores: [],
    });
    quizzes.find.mockReturnValue(
      query([{ _id: id(50), title: 'Renamed quiz', courseId: id(60) }]),
    );
    courses.find.mockReturnValue(query([]));
    expect(
      (await (await get('/me/quiz-history', 1)).json()).items[0],
    ).toMatchObject({ quiz: { title: 'Renamed quiz' }, course: null });
  });
  it('tolerates a malformed legacy course reference', async () => {
    quizzes.find.mockReturnValue(
      query([{ _id: id(50), title: 'Quiz', courseId: 'invalid' }]),
    );
    const response = await get('/me/quiz-history', 1);
    expect(response.status).toBe(200);
    expect((await response.json()).items[0].course).toBeNull();
    expect(courses.find).not.toHaveBeenCalled();
  });

  it('returns an error on database failure rather than an empty success', async () => {
    attempts.find.mockImplementation(() => {
      throw new Error('database failed');
    });
    expect((await get('/me/quiz-history', 1)).status).toBe(500);
  });
});
