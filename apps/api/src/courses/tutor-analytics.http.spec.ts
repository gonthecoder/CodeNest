import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import type { AddressInfo } from 'node:net';
import { JwtAuthGuard, RolesGuard } from '../common';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { TutorAnalyticsController } from './controllers/tutor-analytics.controller';
import { TutorAnalyticsService } from './services/tutor-analytics.service';

describe('Tutor analytics HTTP authorization', () => {
  let app: INestApplication;
  let base: string;
  const tutorId = String(new Types.ObjectId());
  const jwt = new JwtService({ secret: 'tutor-analytics-http-fixture' });
  const users = { findOne: jest.fn() };
  const analytics = { overview: jest.fn() };
  let available = true;
  let role = 'tutor';
  const get = (token?: string, query = '') =>
    fetch(`${base}/tutor/analytics${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TutorAnalyticsController],
      providers: [
        JwtAuthGuard,
        RolesGuard,
        { provide: JwtService, useValue: jwt },
        { provide: getModelToken('User'), useValue: users },
        { provide: TutorAnalyticsService, useValue: analytics },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });
  afterAll(() => app.close());
  beforeEach(() => {
    jest.clearAllMocks();
    available = true;
    role = 'tutor';
    users.findOne.mockReturnValue({
      select: () => ({
        lean: async () =>
          available
            ? {
                _id: new Types.ObjectId(tutorId),
                role,
                email: 'private@example.test',
              }
            : null,
      }),
    });
    analytics.overview.mockResolvedValue({
      summary: { totalCourses: 0 },
      courses: [],
      topics: [],
      recentReviews: [],
    });
  });

  it('requires a valid access token', async () => {
    for (const token of [
      undefined,
      'invalid',
      jwt.sign({ id: tutorId }, { expiresIn: -1 }),
    ])
      expect((await get(token)).status).toBe(401);
    expect(analytics.overview).not.toHaveBeenCalled();
  });

  it.each(['student', 'admin'])(
    'denies the current %s account even with a tutor role in the token',
    async (currentRole) => {
      role = currentRole;
      expect((await get(jwt.sign({ id: tutorId, role: 'tutor' }))).status).toBe(
        403,
      );
      expect(analytics.overview).not.toHaveBeenCalled();
    },
  );

  it('rejects unavailable accounts before analytics runs', async () => {
    available = false;
    expect((await get(jwt.sign({ id: tutorId, role: 'tutor' }))).status).toBe(
      401,
    );
    expect(users.findOne).toHaveBeenCalledWith({
      _id: tutorId,
      deactivated: false,
      emailVerified: true,
    });
    expect(analytics.overview).not.toHaveBeenCalled();
  });

  it('uses only the authenticated tutor identity regardless of forged scope or token role', async () => {
    const response = await get(
      jwt.sign({ id: tutorId, role: 'student' }),
      `?tutorId=${new Types.ObjectId()}&courseId=${new Types.ObjectId()}`,
    );
    expect(response.status).toBe(200);
    expect(analytics.overview).toHaveBeenCalledWith({
      id: tutorId,
      role: 'tutor',
      email: 'private@example.test',
    });
    expect(await response.json()).toEqual({
      summary: { totalCourses: 0 },
      courses: [],
      topics: [],
      recentReviews: [],
    });
  });

  it('does not create an unapproved per-student or course drilldown route', async () => {
    const token = jwt.sign({ id: tutorId, role: 'tutor' });
    for (const path of ['/students', '/courses/' + new Types.ObjectId()])
      expect(
        (
          await fetch(`${base}/tutor/analytics${path}`, {
            headers: { Authorization: `Bearer ${token}` },
          })
        ).status,
      ).toBe(404);
    expect(analytics.overview).not.toHaveBeenCalled();
  });
});
