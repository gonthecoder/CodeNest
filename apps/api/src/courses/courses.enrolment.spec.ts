import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { CoursePaymentService } from './services/course-payment.service';
import { CourseUploadService } from './services/course-upload.service';
import { LearningService } from './services/courses.service';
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
  const payments = { updateOne: jest.fn() };
  const progress = { find: jest.fn() };
  const notifications = {
    createNotification: jest.fn(),
  };
  const service = new LearningService(
    courses as never,
    {} as never,
    progress as never,
    {} as never,
    notifications as never,
    {} as never,
    new CourseUploadService(
      courses as never,
      {} as never,
      new EnrolmentService(
        courses as never,
        enrolments as never,
        progress as never,
        notifications as never,
      ),
    ),
    new EnrolmentService(
      courses as never,
      enrolments as never,
      progress as never,
      notifications as never,
    ),
    new CoursePaymentService(
      courses as never,
      enrolments as never,
      payments as never,
      {} as never,
      notifications as never,
      new EnrolmentService(
        courses as never,
        enrolments as never,
        progress as never,
        notifications as never,
      ),
    ),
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
      priceCents: 0,
    });
    enrolments.updateOne.mockResolvedValue({ upsertedCount: 1 });
    enrolments.exists.mockResolvedValue(false);
    payments.updateOne.mockResolvedValue({ upsertedCount: 1 });
    progress.find.mockResolvedValue([]);
    notifications.createNotification.mockResolvedValue(undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('notifies the course tutor when a new free enrolment is created', async () => {
    await service.enrolFree(courseId.toString(), student);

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

    await service.enrolFree(courseId.toString(), student);

    expect(notifications.createNotification).not.toHaveBeenCalled();
  });

  it.each(['tutor', 'admin'] as const)(
    'enrols a %s in another tutor’s free course using their own user id',
    async (role) => {
      const learner = { ...student, role };
      await service.enrolFree(courseId.toString(), learner);

      expect(enrolments.updateOne).toHaveBeenCalledWith(
        { userId: studentId, courseId },
        { $setOnInsert: { userId: studentId, courseId, source: 'free' } },
        { upsert: true },
      );
    },
  );

  it('keeps the tutor’s own course in preview mode', async () => {
    await expect(
      service.enrolFree(courseId.toString(), {
        ...student,
        id: tutorId.toString(),
        role: 'tutor',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(enrolments.updateOne).not.toHaveBeenCalled();
  });

  it('serves the tutor’s own course as a read-only preview', async () => {
    courses.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue({
        _id: courseId,
        tutorId,
        status: 'draft',
        modules: [],
      }),
    });

    await expect(
      service.learningCourse(courseId.toString(), {
        ...student,
        id: tutorId.toString(),
        role: 'tutor',
      }),
    ).resolves.toMatchObject({ preview: true, progress: [] });
    expect(progress.find).not.toHaveBeenCalled();
    expect(enrolments.exists).not.toHaveBeenCalled();
  });

  it('serves another tutor’s enrolled course in learning mode', async () => {
    courses.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue({
        _id: courseId,
        tutorId,
        status: 'published',
        modules: [],
      }),
    });
    enrolments.exists.mockResolvedValue(true);

    await expect(
      service.learningCourse(courseId.toString(), {
        ...student,
        role: 'tutor',
      }),
    ).resolves.toMatchObject({ preview: false });
    expect(progress.find).toHaveBeenCalledWith({
      userId: student.id,
      courseId: courseId.toString(),
    });
  });

  it.each(['tutor', 'admin'] as const)(
    'starts a paid checkout for a %s learning another tutor’s course',
    async (role) => {
      courses.findOne.mockResolvedValue({
        _id: courseId,
        tutorId,
        title: 'Paid course',
        priceCents: 2500,
        currency: 'USD',
      });
      jest
        .spyOn(
          (service as unknown as { coursePayments: CoursePaymentService })
            .coursePayments as never,
          'stripe' as never,
        )
        .mockReturnValue({
          checkout: {
            sessions: {
              create: jest.fn().mockResolvedValue({
                id: 'cs_learner',
                url: 'https://checkout.example.test/session',
              }),
            },
          },
        } as never);

      await expect(
        service.checkout(courseId.toString(), { ...student, role }),
      ).resolves.toEqual({
        checkoutUrl: 'https://checkout.example.test/session',
      });
      expect(payments.updateOne).toHaveBeenCalledWith(
        { sessionId: 'cs_learner' },
        expect.objectContaining({
          $setOnInsert: expect.objectContaining({
            userId: studentId,
            courseId,
            status: 'pending',
          }),
        }),
        { upsert: true },
      );
    },
  );
});
