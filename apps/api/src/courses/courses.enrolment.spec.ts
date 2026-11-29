import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { CoursePaymentService } from './services/course-payment.service';
import { LearningService } from './services/learning.service';
import { EnrolmentService } from './services/enrolment.service';

describe('LearningService free enrolment notifications', () => {
  const courseId = new Types.ObjectId();
  const tutorId = new Types.ObjectId();
  const studentId = new Types.ObjectId();
  const courses = {
    findOne: jest.fn(),
    findById: jest.fn(),
  };
  const enrolments = {
    updateOne: jest.fn(),
    exists: jest.fn(),
  };
  const payments = { findOneAndUpdate: jest.fn(), updateOne: jest.fn() };
  const progress = { find: jest.fn() };
  const notifications = {
    createNotification: jest.fn(),
  };
  const enrolmentService = new EnrolmentService(
    courses as never,
    enrolments as never,
    progress as never,
    notifications as never,
  );
  const paymentService = new CoursePaymentService(
    courses as never,
    enrolments as never,
    payments as never,
    {} as never,
    notifications as never,
    enrolmentService,
  );
  const service = new LearningService(
    courses as never,
    {} as never,
    {} as never,
    notifications as never,
    {} as never,
    enrolmentService,
    {} as never,
    {} as never,
  );
  const student = {
    id: studentId.toString(),
    role: 'student' as const,
    email: 'student@example.test',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    courses.findOne.mockResolvedValue({
      _id: courseId,
      tutorId,
      priceVnd: 0,
    });
    enrolments.updateOne.mockResolvedValue({ upsertedCount: 1 });
    enrolments.exists.mockResolvedValue(false);
    payments.findOneAndUpdate.mockImplementation(
      (_filter: unknown, update: { $setOnInsert: unknown }) => ({
        orFail: () => Promise.resolve(update.$setOnInsert),
      }),
    );
    payments.updateOne.mockResolvedValue({ modifiedCount: 0 });
    progress.find.mockResolvedValue([]);
    notifications.createNotification.mockResolvedValue(undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('notifies the course tutor when a new free enrolment is created', async () => {
    await enrolmentService.enrolFree(courseId.toString(), student);

    expect(notifications.createNotification).toHaveBeenCalledWith({
      recipientId: tutorId.toString(),
      actorId: studentId.toString(),
      type: 'COURSE_ENROLLED',
      title: 'A learner enrolled in your course',
      entityType: 'course',
      entityId: courseId.toString(),
      metadata: { source: 'free' },
      dedupeKey: `course-enrolled:${courseId.toString()}:${studentId.toString()}`,
    });
  });

  it('does not notify the tutor when the enrolment already exists', async () => {
    enrolments.updateOne.mockResolvedValue({ upsertedCount: 0 });

    await enrolmentService.enrolFree(courseId.toString(), student);

    expect(notifications.createNotification).not.toHaveBeenCalled();
  });

  it.each(['tutor', 'admin'] as const)(
    'enrols a %s in another tutor’s free course using their own user id',
    async (role) => {
      const learner = { ...student, role };
      await enrolmentService.enrolFree(courseId.toString(), learner);

      expect(enrolments.updateOne).toHaveBeenCalledWith(
        { userId: studentId, courseId },
        { $setOnInsert: { userId: studentId, courseId, source: 'free' } },
        { upsert: true },
      );
    },
  );

  it('keeps the tutor’s own course in preview mode', async () => {
    await expect(
      enrolmentService.enrolFree(courseId.toString(), {
        ...student,
        id: tutorId.toString(),
        role: 'tutor',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(enrolments.updateOne).not.toHaveBeenCalled();
  });

  it('serves the tutor’s own course as a read-only preview', async () => {
    const course = { _id: courseId, tutorId, status: 'draft', modules: [] };
    courses.findById.mockReturnValue({
      populate: jest
        .fn()
        .mockResolvedValue({ ...course, toObject: () => course }),
    });

    await expect(
      service.learningCourse(courseId.toString(), {
        ...student,
        id: tutorId.toString(),
        role: 'tutor',
      }),
    ).resolves.toMatchObject({ preview: true });
    expect(progress.find).not.toHaveBeenCalled();
    expect(enrolments.exists).not.toHaveBeenCalled();
  });

  it('serves another tutor’s enrolled course in learning mode', async () => {
    const course = { _id: courseId, tutorId, status: 'published', modules: [] };
    courses.findById.mockReturnValue({
      populate: jest
        .fn()
        .mockResolvedValue({ ...course, toObject: () => course }),
    });
    enrolments.exists.mockResolvedValue(true);

    await expect(
      service.learningCourse(courseId.toString(), {
        ...student,
        role: 'tutor',
      }),
    ).resolves.toMatchObject({ preview: false });
    expect(progress.find).not.toHaveBeenCalled();
  });

  it.each(['tutor', 'admin'] as const)(
    'starts a paid checkout for a %s learning another tutor’s course',
    async (role) => {
      courses.findOne.mockResolvedValue({
        _id: courseId,
        tutorId,
        title: 'Paid course',
        priceVnd: 100000,
        currency: 'VND',
      });
      jest.replaceProperty(process, 'env', {
        ...process.env,
        SEPAY_MERCHANT_ID: 'merchant_fixture',
        SEPAY_SECRET_KEY: 'spsk_test_fixture',
        SEPAY_IPN_SECRET_KEY: 'ipn-fixture-secret',
        SEPAY_CALLBACK_ORIGIN: 'https://callback.example.test',
      });

      await expect(
        paymentService.checkout(courseId.toString(), { ...student, role }),
      ).resolves.toMatchObject({
        sessionId: expect.stringMatching(/^CN-[a-f0-9]{24}$/),
      });
      expect(payments.findOneAndUpdate).toHaveBeenCalledWith(
        { checkoutKey: `${studentId}:${courseId}` },
        {
          $setOnInsert: expect.objectContaining({
            userId: studentId,
            courseId,
            status: 'pending',
          }),
        },
        expect.objectContaining({ upsert: true }),
      );
    },
  );
});
