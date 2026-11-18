import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { Types } from 'mongoose';
import { AssessmentAnalyticsService } from '../assessment/services/assessment-analytics.service';
import { AvatarService } from '../auth/avatar.service';
import { ProfileController } from '../auth/controllers/profile.controller';
import { ProfileDto } from '../auth/dto/profile.dto';
import { LearningDataService } from '../auth/services/learning-data.service';
import { ProfileOverviewService } from '../auth/services/profile-overview.service';
import { ProfileService } from '../auth/services/profile.service';
import { JwtAuthGuard } from '../common';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { LearningProgressService } from '../courses/services/learning-progress.service';
import { LearningContextController } from './controllers/learning-context.controller';
import { LearningContextService } from './services/learning-context.service';
import { LearningSourcesController } from './controllers/learning-sources.controller';
import { LearningSourcesService } from './services/learning-sources.service';

const id = (n: number) => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const query = (value: unknown) => ({
  select: () => ({ lean: async () => value }),
});

describe('private learning context and goal HTTP boundaries', () => {
  let app: INestApplication;
  let base: string;
  const jwt = new JwtService({ secret: 'learning-context-http-test-secret' });
  const records = new Map<
    string,
    {
      _id: Types.ObjectId;
      learningGoal: string;
      skillLevel: string;
      followedTags: Types.ObjectId[];
      email: string;
      role: string;
    }
  >();
  const users = {
    findOne: jest.fn((filter: { _id: string }) =>
      query(records.get(filter._id) || null),
    ),
    findById: jest.fn((userId: string) => query(records.get(userId) || null)),
  };
  const auth = {
    updateProfile: jest.fn(async (userId: string, dto: ProfileDto) => {
      const user = records.get(userId)!;
      if (dto.learningGoal !== undefined) user.learningGoal = dto.learningGoal;
      return { learningGoal: user.learningGoal };
    }),
  };
  const analytics = {
    performance: jest.fn().mockResolvedValue({
      assessmentSummary: {
        attemptCount: 0,
        averageScore: null,
        topicPerformance: [],
      },
    }),
  };
  const progress = { listMyLearningProgress: jest.fn().mockResolvedValue([]) };
  const sources = {
    forUser: jest.fn().mockResolvedValue({ mode: 'RULE_BASED', sources: [] }),
  };
  const request = (
    path: string,
    user?: number,
    body?: unknown,
    method = 'PATCH',
  ) =>
    fetch(base + path, {
      method: body === undefined ? 'GET' : method,
      headers: {
        'Content-Type': 'application/json',
        ...(user === undefined
          ? {}
          : {
              Authorization: `Bearer ${jwt.sign({ id: String(id(user)), role: 'admin' })}`,
            }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        LearningContextController,
        ProfileController,
        LearningSourcesController,
      ],
      providers: [
        LearningContextService,
        JwtAuthGuard,
        { provide: JwtService, useValue: jwt },
        { provide: getModelToken('User'), useValue: users },
        { provide: getModelToken('Tag'), useValue: { find: jest.fn() } },
        { provide: AssessmentAnalyticsService, useValue: analytics },
        { provide: LearningProgressService, useValue: progress },
        { provide: ProfileService, useValue: auth },
        { provide: ProfileOverviewService, useValue: {} },
        { provide: AvatarService, useValue: {} },
        { provide: LearningDataService, useValue: {} },
        { provide: LearningSourcesService, useValue: sources },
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
    records.clear();
    for (const n of [1, 2])
      records.set(String(id(n)), {
        _id: id(n),
        learningGoal: `Private goal ${n}`,
        skillLevel: 'beginner',
        followedTags: [],
        email: `private${n}@example.test`,
        role: 'student',
      });
  });

  it('requires authentication and rejects a disabled/missing account', async () => {
    expect((await request('/me/learning-context')).status).toBe(401);
    expect((await request('/me/learning-context', 3)).status).toBe(401);
    expect(
      (await request('/me', undefined, { learningGoal: 'Learn APIs' })).status,
    ).toBe(401);
  });

  it('ignores a supplied user ID and returns only authenticated owner evidence', async () => {
    const response = await request(`/me/learning-context?userId=${id(2)}`, 1);
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.goal).toBe('Private goal 1');
    expect(body).not.toHaveProperty('email');
    expect(body).not.toHaveProperty('id');
    expect(analytics.performance).toHaveBeenCalledWith(String(id(1)));
    expect(progress.listMyLearningProgress).toHaveBeenCalledWith(
      expect.objectContaining({ id: String(id(1)), role: 'student' }),
    );
  });

  it('normalizes and saves a goal for the owner; another account stays unchanged', async () => {
    const response = await request('/me', 1, {
      learningGoal: '  Build Node.js APIs  ',
    });
    expect(response.status).toBe(200);
    expect(auth.updateProfile).toHaveBeenCalledWith(
      String(id(1)),
      expect.objectContaining({ learningGoal: 'Build Node.js APIs' }),
    );
    expect(
      (
        (await (await request('/me/learning-context', 1)).json()) as {
          goal: string;
        }
      ).goal,
    ).toBe('Build Node.js APIs');
    expect(
      (
        (await (await request('/me/learning-context', 2)).json()) as {
          goal: string;
        }
      ).goal,
    ).toBe('Private goal 2');
  });

  it('allows explicitly clearing a goal and keeps it unchanged when omitted', async () => {
    expect((await request('/me', 1, {})).status).toBe(200);
    expect(records.get(String(id(1)))!.learningGoal).toBe('Private goal 1');
    expect((await request('/me', 1, { learningGoal: '   ' })).status).toBe(200);
    expect(
      (
        (await (await request('/me/learning-context', 1)).json()) as {
          goal: null;
        }
      ).goal,
    ).toBeNull();
  });

  it.each([null, 42, [], {}, 'x'.repeat(501)])(
    'rejects invalid goal %p without writing',
    async (learningGoal) => {
      expect((await request('/me', 1, { learningGoal })).status).toBe(400);
      expect(auth.updateProfile).not.toHaveBeenCalled();
    },
  );

  it('rejects client supplied ownership and score fields', async () => {
    expect(
      (
        await request('/me', 1, {
          learningGoal: 'APIs',
          userId: String(id(2)),
          score: 100,
        })
      ).status,
    ).toBe(400);
    expect(auth.updateProfile).not.toHaveBeenCalled();
  });

  it('accepts the 500-character boundary', async () => {
    expect(
      (await request('/me', 1, { learningGoal: 'x'.repeat(500) })).status,
    ).toBe(200);
  });

  it('authenticates retrieval, derives ownership from JWT and trims the query', async () => {
    expect(
      (await request('/me/learning-sources', undefined, {}, 'POST')).status,
    ).toBe(401);
    expect(
      (await request('/me/learning-sources', 1, { query: '  React  ' }, 'POST'))
        .status,
    ).toBe(200);
    expect(sources.forUser).toHaveBeenCalledWith(
      expect.objectContaining({ id: String(id(1)), role: 'student' }),
      'React',
    );
    expect((await request('/me/learning-sources', 1, {}, 'POST')).status).toBe(
      200,
    );
    expect(sources.forUser).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: String(id(1)) }),
      undefined,
    );
  });

  it.each([
    { query: null },
    { query: [] },
    { query: '  ' },
    { query: 'x'.repeat(1001) },
    { query: 'React', score: 100 },
    { userId: String(id(2)) },
  ])('rejects invalid retrieval input %p', async (body) => {
    expect(
      (await request('/me/learning-sources', 1, body, 'POST')).status,
    ).toBe(400);
    expect(sources.forUser).not.toHaveBeenCalled();
  });
});
