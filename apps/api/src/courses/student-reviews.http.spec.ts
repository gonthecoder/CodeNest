import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import type { AddressInfo } from 'node:net';
import { JwtAuthGuard } from '../common';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { StudentReviewsController } from './controllers/student-reviews.controller';
import { CourseStudentReviewsService } from './services/course-student-reviews.service';

describe('student review HTTP trust boundaries', () => {
  let app: INestApplication;
  let base: string;
  const courseId = String(new Types.ObjectId());
  const userId = String(new Types.ObjectId());
  const jwt = new JwtService({ secret: 'student-review-http-fixture' });
  const users = { findOne: jest.fn() };
  const service = {
    list: jest.fn(),
    mine: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  let available = true;
  let role = 'student';
  const call = (
    method: string,
    path = '',
    body?: unknown,
    authenticated = true,
  ) =>
    fetch(`${base}/courses/${courseId}/student-reviews${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(authenticated
          ? {
              Authorization:
                'Bearer ' + jwt.sign({ id: userId, role: 'admin' }),
            }
          : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [StudentReviewsController],
      providers: [
        JwtAuthGuard,
        { provide: JwtService, useValue: jwt },
        { provide: getModelToken('User'), useValue: users },
        { provide: CourseStudentReviewsService, useValue: service },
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
  afterAll(() => app.close());
  beforeEach(() => {
    jest.clearAllMocks();
    available = true;
    role = 'student';
    users.findOne.mockReturnValue({
      select: () => ({
        lean: async () =>
          available
            ? {
                _id: new Types.ObjectId(userId),
                email: 'private@example.test',
                role,
              }
            : null,
      }),
    });
    service.list.mockResolvedValue({
      items: [],
      averageRating: null,
      reviewCount: 0,
      page: 1,
      pageCount: 1,
    });
    service.create.mockResolvedValue({ id: 'review', rating: 5 });
    service.mine.mockResolvedValue({
      review: null,
      eligible: true,
      reason: null,
    });
    service.update.mockResolvedValue({ id: 'review', rating: 3 });
    service.remove.mockResolvedValue({ message: 'Your review was deleted.' });
  });

  it('allows public reads and transforms bounded pagination with default sorting', async () => {
    expect(
      (await call('GET', '?page=2&limit=50', undefined, false)).status,
    ).toBe(200);
    expect(service.list).toHaveBeenCalledWith(courseId, {
      page: 2,
      limit: 50,
      sort: 'newest',
    });
  });
  it.each([
    ['GET', '/me'],
    ['POST', ''],
    ['PATCH', '/me'],
    ['DELETE', '/me'],
  ])('requires authentication for %s %s', async (method, path) => {
    expect(
      (
        await call(
          method,
          path,
          method === 'POST' ? { rating: 5 } : undefined,
          false,
        )
      ).status,
    ).toBe(401);
    expect(service.create).not.toHaveBeenCalled();
    expect(service.remove).not.toHaveBeenCalled();
  });
  it.each(['student', 'tutor', 'admin'])(
    'uses the current authenticated %s identity, never the JWT role or request ownership fields',
    async (currentRole) => {
      role = currentRole;
      expect(
        (
          await call('POST', '', {
            rating: 5,
            comment: '  This course helped me.  ',
          })
        ).status,
      ).toBe(201);
      expect(service.create).toHaveBeenCalledWith(
        courseId,
        { id: userId, role: currentRole, email: 'private@example.test' },
        { rating: 5, comment: 'This course helped me.' },
      );
      expect(users.findOne).toHaveBeenCalledWith({
        _id: userId,
        deactivated: false,
        emailVerified: true,
      });
    },
  );
  it.each(['GET', 'POST', 'PATCH', 'DELETE'])(
    'blocks deactivated or deleted accounts on %s',
    async (method) => {
      available = false;
      expect(
        (
          await call(
            method,
            method === 'POST' ? '' : '/me',
            method === 'POST' ? { rating: 5 } : undefined,
          )
        ).status,
      ).toBe(401);
    },
  );
  it.each([
    { rating: 0 },
    { rating: 6 },
    { rating: 1.2 },
    { rating: '5' },
    { rating: null },
    {},
    { rating: 5, userId: String(new Types.ObjectId()) },
    { rating: 5, comment: null },
    { rating: 5, comment: 'short' },
    { rating: 5, comment: 'x'.repeat(2001) },
  ])('rejects invalid or unauthorized create payload %s', async (body) => {
    expect((await call('POST', '', body)).status).toBe(400);
    expect(service.create).not.toHaveBeenCalled();
  });
  it.each([
    'page=0',
    'page=1.5',
    'page=1000001',
    'limit=0',
    'limit=51',
    'limit=1.5',
    'limit=',
    'sort=oldest',
    'userId=another',
  ])('rejects invalid query %s', async (query) => {
    expect((await call('GET', '?' + query)).status).toBe(400);
    expect(service.list).not.toHaveBeenCalled();
  });
  it('validates partial patches and rejects forged ownership on update/delete', async () => {
    expect((await call('PATCH', '/me', { rating: 3 })).status).toBe(200);
    expect(service.update).toHaveBeenCalledWith(
      courseId,
      expect.objectContaining({ id: userId }),
      { rating: 3 },
    );
    for (const body of [
      { rating: null },
      { comment: null },
      { userId: 'other', rating: 5 },
    ])
      expect((await call('PATCH', '/me', body)).status).toBe(400);
    expect((await call('DELETE', '/another-user')).status).toBe(404);
    expect((await call('DELETE', '/me')).status).toBe(200);
    expect(service.remove).toHaveBeenCalledWith(
      courseId,
      expect.objectContaining({ id: userId }),
    );
  });
  it('rejects malformed course identifiers before calling the service', async () => {
    expect(
      (await fetch(`${base}/courses/invalid/student-reviews`)).status,
    ).toBe(400);
    expect(service.list).not.toHaveBeenCalled();
  });
});
