import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import type { AddressInfo } from 'node:net';
import { User } from '../auth/schemas/user.schema';
import { JwtAuthGuard } from '../common';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { renderCertificatePdf } from './certificate-pdf';
import { Certificate } from './certificate.schema';
import { CertificateService } from './certificate.service';
import { CertificatesController } from './certificates.controller';

jest.mock('./certificate-pdf', () => ({
  renderCertificatePdf: jest.fn(async () => Buffer.from('%PDF-1.7')),
}));

const userId = new Types.ObjectId().toString();
const otherUserId = new Types.ObjectId().toString();
const courseId = new Types.ObjectId();
const tutorId = new Types.ObjectId();
const lessonId = new Types.ObjectId();
const completedAt = new Date('2026-11-01T12:00:00Z');

function query(read: () => unknown) {
  return {
    select: jest.fn().mockReturnThis(),
    session: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    lean: jest.fn(async () => read()),
  };
}

function exists(value: unknown) {
  return Object.assign(Promise.resolve(value), {
    session: jest.fn().mockResolvedValue(value),
  });
}

function fixture() {
  const session = {};
  const connection = {
    transaction: jest.fn(async (work: (session: object) => Promise<void>) =>
      work(session),
    ),
  };
  const state = {
    enrollment: true,
    learner: { displayName: 'Nguyễn Thị Ánh' },
    tutor: { displayName: 'Trần Văn Bảo' },
    course: {
      title: 'Lập trình Web',
      tutorId,
      modules: [{ lessons: [{ _id: lessonId }] }],
    },
    completed: [{ lessonId, completed: true, completedAt }],
  };
  const saved: (Certificate & { _id: Types.ObjectId })[] = [];
  const certificates = {
    exists: jest.fn(() => exists(saved[0] || null)),
    init: jest.fn().mockResolvedValue(undefined),
    create: jest.fn(async ([certificate]: [Certificate]) => {
      saved.push({ ...certificate, _id: new Types.ObjectId() });
    }),
    find: jest.fn((filter: { userId: string }) =>
      query(() =>
        saved.filter((record) => record.userId.toString() === filter.userId),
      ),
    ),
    findOne: jest.fn((filter: { _id: string; userId: string }) =>
      query(() =>
        saved.find(
          (record) =>
            record._id.toString() === filter._id &&
            record.userId.toString() === filter.userId,
        ),
      ),
    ),
  };
  const users = {
    findOneAndUpdate: jest.fn(() => query(() => state.learner)),
    findById: jest.fn(() => query(() => state.tutor)),
  };
  const courses = { findOne: jest.fn(() => query(() => state.course)) };
  const enrolments = { exists: jest.fn(() => exists(state.enrollment)) };
  const lessonProgress = {
    find: jest.fn(() => query(() => state.completed)),
    distinct: jest.fn().mockResolvedValue([courseId]),
  };
  const courseProgress = { findOne: jest.fn(() => query(() => null)) };
  const service = new CertificateService(
    connection as never,
    certificates as never,
    users as never,
    courses as never,
    enrolments as never,
    lessonProgress as never,
    courseProgress as never,
  );
  return {
    service,
    session,
    state,
    saved,
    certificates,
    users,
    courses,
    enrolments,
  };
}

describe('course completion certificates', () => {
  it('issues from published, enrolled, active learner records and preserves the first snapshot', async () => {
    const f = fixture();
    await f.service.issueIfEligible(userId, String(courseId));
    expect(f.certificates.create).toHaveBeenCalledTimes(1);
    expect(f.certificates.create).toHaveBeenCalledWith(expect.any(Array), {
      session: f.session,
    });
    expect(f.courses.findOne).toHaveBeenCalledWith({
      _id: String(courseId),
      accessRevoked: { $ne: true },
    });
    expect(f.enrolments.exists).toHaveBeenCalledWith({
      userId,
      courseId: String(courseId),
    });
    expect(f.users.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: userId, deactivated: false, emailVerified: true },
      { $inc: { certificateRevision: 1 } },
      { new: true, session: f.session, timestamps: false },
    );
    expect(f.saved[0]).toMatchObject({
      certificateType: 'COURSE_COMPLETION',
      certificateCode: expect.stringMatching(/^CN-[A-F0-9]{32}$/),
      learnerNameSnapshot: 'Nguyễn Thị Ánh',
      courseTitleSnapshot: 'Lập trình Web',
      issuerSnapshot: { name: 'CodeNest', tutorName: 'Trần Văn Bảo' },
      completionBasis: { version: 1, totalLessons: 1, completedLessons: 1 },
      completedAt,
      issuedAt: expect.any(Date),
      status: 'issued',
    });

    f.state.course.title = 'Renamed course';
    f.state.course.modules[0].lessons.push({ _id: new Types.ObjectId() });
    f.state.learner.displayName = 'Renamed learner';
    await f.service.issueIfEligible(userId, String(courseId));
    expect(f.certificates.create).toHaveBeenCalledTimes(1);
    await expect(
      f.service.get(userId, String(f.saved[0]._id)),
    ).resolves.toMatchObject({
      courseTitleSnapshot: 'Lập trình Web',
      learnerNameSnapshot: 'Nguyễn Thị Ánh',
    });
  });

  it('skips courses without enrollment, publication, current lessons, or an active account', async () => {
    const withoutEnrollment = fixture();
    withoutEnrollment.state.enrollment = false;
    const hidden = fixture();
    hidden.courses.findOne.mockReturnValue(query(() => null));
    const empty = fixture();
    empty.state.course.modules = [];
    const inactive = fixture();
    inactive.users.findOneAndUpdate.mockReturnValue(query(() => null));
    for (const f of [withoutEnrollment, hidden, empty, inactive]) {
      await f.service.issueIfEligible(userId, String(courseId));
      expect(f.certificates.create).not.toHaveBeenCalled();
    }
  });

  it('does not issue when rounded 100% and removed lessons mask unfinished current lessons', async () => {
    const f = fixture();
    const lessons = Array.from({ length: 200 }, () => ({
      _id: new Types.ObjectId(),
    }));
    f.state.course.modules[0].lessons = lessons;
    f.state.completed.push(
      ...lessons.slice(0, 199).map(({ _id }) => ({
        lessonId: _id,
        completed: true,
        completedAt,
      })),
    );
    await f.service.issueIfEligible(userId, String(courseId));
    expect(f.certificates.create).not.toHaveBeenCalled();
    expect(f.users.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('reconciles historical lesson records and returns sanitized metadata for the owner', async () => {
    const f = fixture();
    const result = await f.service.list(userId);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).not.toHaveProperty('userId');
    expect(result.items[0]).toMatchObject({
      id: String(f.saved[0]._id),
      completedAt,
    });
    await expect(f.service.list(otherUserId)).resolves.toEqual({ items: [] });
    await expect(
      f.service.get(otherUserId, String(f.saved[0]._id)),
    ).rejects.toThrow('Certificate not found.');
  });

  it('uses JWT ownership for metadata and private PDF delivery', async () => {
    const f = fixture();
    await f.service.issueIfEligible(userId, String(courseId));
    const jwt = new JwtService({ secret: 'certificate-route-test' });
    const module = await Test.createTestingModule({
      controllers: [CertificatesController],
      providers: [
        JwtAuthGuard,
        { provide: JwtService, useValue: jwt },
        { provide: CertificateService, useValue: f.service },
        {
          provide: getModelToken(User.name),
          useValue: {
            findOne: ({ _id }: { _id: string }) =>
              query(() => ({
                _id,
                role: 'student',
                email: 'learner@example.test',
              })),
          },
        },
      ],
    }).compile();
    const app = module.createNestApplication({ logger: false });
    app.useGlobalFilters(new GlobalExceptionFilter());
    try {
      await app.listen(0, '127.0.0.1');
      const { port } = app.getHttpServer().address() as AddressInfo;
      const base = `http://127.0.0.1:${port}/me/certificates`;
      const certificate = f.saved[0];
      const url = `${base}/${certificate._id}`;
      const auth = (id: string) => ({
        headers: { Authorization: `Bearer ${jwt.sign({ id })}` },
      });

      expect((await fetch(base)).status).toBe(401);
      expect((await fetch(url, auth(otherUserId))).status).toBe(404);
      expect((await fetch(`${url}/pdf`, auth(otherUserId))).status).toBe(404);
      expect(renderCertificatePdf).not.toHaveBeenCalled();

      const detail = await fetch(url, auth(userId));
      expect(detail.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await detail.json()).toMatchObject({
        id: String(certificate._id),
        completedAt: completedAt.toISOString(),
      });
      const pdf = await fetch(`${url}/pdf`, auth(userId));
      expect(pdf.status).toBe(200);
      expect(pdf.headers.get('Cache-Control')).toBe('private, no-store');
      expect(pdf.headers.get('Content-Type')).toBe('application/pdf');
      expect(pdf.headers.get('Content-Disposition')).toBe(
        `attachment; filename="CodeNest-${certificate.certificateCode}.pdf"`,
      );
      expect(await pdf.text()).toBe('%PDF-1.7');

      jest
        .mocked(renderCertificatePdf)
        .mockRejectedValueOnce(new Error('Internal renderer detail'));
      const failure = await fetch(`${url}/pdf`, auth(userId));
      expect(failure.status).toBe(503);
      expect(failure.headers.get('Content-Disposition')).toBeNull();
      expect(await failure.json()).toMatchObject({
        code: 'CERTIFICATE_PDF_UNAVAILABLE',
        message:
          'The certificate PDF could not be generated. Please try again.',
      });
    } finally {
      await app.close();
    }
  });
});
