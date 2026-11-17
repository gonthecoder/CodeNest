import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import { ROLES_KEY } from '../common';
import { AdminCoursesService } from './admin-courses.service';
import { AdminController } from './admin.controller';
import { UpdateCoursePlatformFeeDto } from './dto/admin-courses.dto';

describe('AdminCoursesService', () => {
  const adminId = new Types.ObjectId();
  const tutorId = new Types.ObjectId();
  const courseId = new Types.ObjectId();
  const users = { find: jest.fn() };
  const courseListQuery = {
    populate: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn(),
  };
  const courses = {
    findById: jest.fn(),
    find: jest.fn(),
    countDocuments: jest.fn(),
    updateOne: jest.fn(),
  };
  const payments = { aggregate: jest.fn() };
  const notifications = {
    recipientsFollowingTags: jest.fn(),
    courseEnrolleeIds: jest.fn(),
    createNotification: jest.fn(),
    createManyNotifications: jest.fn(),
  };
  const service = new AdminCoursesService(
    users as never,
    courses as never,
    notifications as never,
    payments as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    courses.find.mockReturnValue(courseListQuery);
    courses.countDocuments.mockResolvedValue(1);
    courseListQuery.lean.mockResolvedValue([
      { _id: courseId, title: 'Pending course' },
    ]);
    payments.aggregate.mockResolvedValue([]);
    notifications.recipientsFollowingTags.mockResolvedValue([
      new Types.ObjectId().toString(),
    ]);
    notifications.createManyNotifications.mockResolvedValue([]);
    notifications.createNotification.mockResolvedValue(undefined);
    notifications.courseEnrolleeIds.mockResolvedValue([
      new Types.ObjectId().toString(),
    ]);
  });

  const pendingCourse = () => ({
    _id: courseId,
    tutorId,
    tagIds: [new Types.ObjectId()],
    status: 'pending_review',
    reviewNote: '',
    accessRevoked: undefined as boolean | undefined,
    reviewedAt: undefined as Date | undefined,
    reviewedBy: undefined as Types.ObjectId | undefined,
    save: jest.fn().mockImplementation(function (this: unknown) {
      return Promise.resolve(this);
    }),
  });

  it('lists the pending review queue with pagination', async () => {
    const result = await service.list({
      status: 'pending_review',
      page: 2,
      limit: 5,
    });

    expect(courses.find).toHaveBeenCalledWith({ status: 'pending_review' });
    expect(courseListQuery.skip).toHaveBeenCalledWith(5);
    expect(courseListQuery.limit).toHaveBeenCalledWith(5);
    expect(result.pagination).toEqual({
      page: 2,
      limit: 5,
      total: 1,
      totalPages: 1,
    });
    expect(result.items[0]).toMatchObject({
      platformFeePercent: 10,
      platformFeeVnd: 0,
    });
    expect(result.totalPlatformFeeVnd).toBe(0);
  });

  it('keeps overall fees independent of course filters and pagination', async () => {
    payments.aggregate.mockResolvedValue([
      {
        total: [{ amount: 25000 }],
        courses: [{ _id: courseId, amount: 10000 }],
      },
    ]);
    const result = await service.list({
      status: 'published',
      page: 2,
      limit: 5,
    });
    expect(result.totalPlatformFeeVnd).toBe(25000);
    expect(result.items[0].platformFeeVnd).toBe(10000);
    expect(payments.aggregate.mock.calls[0][0][0].$match).toMatchObject({
      status: 'paid',
      currency: 'VND',
    });
    expect(payments.aggregate.mock.calls[0][0][1].$facet.total).toEqual([
      { $group: { _id: null, amount: { $sum: '$platformFeeVnd' } } },
    ]);
  });

  it('updates only the selected course fee and leaves recorded payment snapshots alone', async () => {
    courses.updateOne.mockResolvedValue({ matchedCount: 1 });
    await expect(
      service.updatePlatformFee(courseId.toString(), 5),
    ).resolves.toEqual({ platformFeePercent: 5 });
    expect(courses.updateOne).toHaveBeenCalledWith(
      { _id: courseId.toString() },
      { $set: { platformFeePercent: 5 } },
      { runValidators: true },
    );
    expect(payments.aggregate).not.toHaveBeenCalled();
    courses.updateOne.mockResolvedValue({ matchedCount: 0 });
    await expect(
      service.updatePlatformFee(courseId.toString(), 5),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('requires an admin role and validates integral 5–10 percent fees at the route boundary', async () => {
    expect(Reflect.getMetadata(ROLES_KEY, AdminController)).toEqual(['admin']);
    const pipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    const validate = (platformFeePercent: unknown) =>
      pipe.transform(
        { platformFeePercent },
        { type: 'body', metatype: UpdateCoursePlatformFeeDto },
      );
    for (const percent of [5, 10])
      await expect(validate(percent)).resolves.toMatchObject({
        platformFeePercent: percent,
      });
    for (const percent of [4, 11, 5.5, '10', null, undefined])
      await expect(validate(percent)).rejects.toBeInstanceOf(
        BadRequestException,
      );
  });

  it('approves a pending course and only then notifies interested students', async () => {
    const course = pendingCourse();
    courses.findById.mockResolvedValue(course);

    await service.moderate(
      courseId.toString(),
      'approve',
      undefined,
      adminId.toString(),
    );

    expect(course.status).toBe('published');
    expect(course.reviewedAt).toBeInstanceOf(Date);
    expect(course.reviewedBy?.toString()).toBe(adminId.toString());
    expect(notifications.recipientsFollowingTags).toHaveBeenCalledWith(
      course.tagIds.map((tagId) => tagId.toString()),
      tutorId.toString(),
    );
    expect(notifications.createManyNotifications).toHaveBeenCalledWith([
      expect.objectContaining({
        actorId: tutorId.toString(),
        type: 'COURSE_PUBLISHED',
        entityId: courseId.toString(),
      }),
    ]);
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: tutorId.toString(),
        actorId: adminId.toString(),
        type: 'COURSE_APPROVED',
        entityId: courseId.toString(),
        metadata: { decision: 'approve', reviewNote: '' },
      }),
    );
  });

  it('requires a reason to reject or hide a course', async () => {
    courses.findById.mockResolvedValue(pendingCourse());

    await expect(
      service.moderate(courseId.toString(), 'reject', ' ', adminId.toString()),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('notifies the tutor when a course is rejected with review feedback', async () => {
    const course = pendingCourse();
    courses.findById.mockResolvedValue(course);

    await service.moderate(
      courseId.toString(),
      'reject',
      'Add captions to the lesson video.',
      adminId.toString(),
    );

    expect(course.status).toBe('rejected');
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: tutorId.toString(),
        actorId: adminId.toString(),
        type: 'COURSE_REJECTED',
        metadata: {
          decision: 'reject',
          reviewNote: 'Add captions to the lesson video.',
        },
      }),
    );
    expect(notifications.createManyNotifications).not.toHaveBeenCalled();
  });

  it('notifies enrolled students after approving changes to an existing course', async () => {
    const course = {
      ...pendingCourse(),
      publishedAt: new Date('2026-09-01T00:00:00.000Z'),
      get: jest.fn().mockReturnValue(4),
    };
    courses.findById.mockResolvedValue(course);

    await service.moderate(
      courseId.toString(),
      'approve',
      undefined,
      adminId.toString(),
    );

    expect(notifications.courseEnrolleeIds).toHaveBeenCalledWith(
      courseId.toString(),
      tutorId.toString(),
    );
    expect(notifications.createManyNotifications).toHaveBeenCalledWith([
      expect.objectContaining({
        type: 'COURSE_UPDATED',
        dedupeKey: `course-updated:${courseId.toString()}:4`,
      }),
    ]);
    expect(notifications.recipientsFollowingTags).not.toHaveBeenCalled();
  });

  it('does not report a failed moderation action after the course was saved', async () => {
    const course = pendingCourse();
    courses.findById.mockResolvedValue(course);
    notifications.recipientsFollowingTags.mockRejectedValueOnce(
      new Error('notification transport unavailable'),
    );

    await expect(
      service.moderate(
        courseId.toString(),
        'approve',
        undefined,
        adminId.toString(),
      ),
    ).resolves.toBe(course);
    expect(course.status).toBe('published');
  });

  it('hides an approved course from catalogue queries', async () => {
    const course = {
      ...pendingCourse(),
      status: 'published',
    };
    courses.findById.mockResolvedValue(course);

    await service.moderate(
      courseId.toString(),
      'hide',
      'Content policy issue',
      adminId.toString(),
    );

    expect(course.status).toBe('hidden');
    expect(course.reviewNote).toBe('Content policy issue');
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: tutorId.toString(),
        type: 'COURSE_HIDDEN',
        metadata: {
          decision: 'hide',
          reviewNote: 'Content policy issue',
        },
      }),
    );
    expect(notifications.createManyNotifications).not.toHaveBeenCalled();
  });

  it.each([
    { revokeAccess: undefined, revoked: false },
    { revokeAccess: false, revoked: false },
    { revokeAccess: true, revoked: true },
  ])(
    'sets accessRevoked=$revoked when hiding with revokeAccess=$revokeAccess',
    async ({ revokeAccess, revoked }) => {
      const course = { ...pendingCourse(), status: 'published' };
      courses.findById.mockResolvedValue(course);

      await service.moderate(
        courseId.toString(),
        'hide',
        'Content policy issue',
        adminId.toString(),
        revokeAccess,
      );

      expect(course.accessRevoked).toBe(revoked);
    },
  );

  it.each([
    { revokeAccess: true, revoked: true },
    { revokeAccess: undefined, revoked: false },
  ])(
    'updates accessRevoked to $revoked when an already hidden course is hidden again with revokeAccess=$revokeAccess',
    async ({ revokeAccess, revoked }) => {
      const course = {
        ...pendingCourse(),
        status: 'hidden',
        accessRevoked: !revoked,
      };
      courses.findById.mockResolvedValue(course);

      await service.moderate(
        courseId.toString(),
        'hide',
        'Confirmed policy violation',
        adminId.toString(),
        revokeAccess,
      );

      expect(course.status).toBe('hidden');
      expect(course.accessRevoked).toBe(revoked);
      expect(course.reviewNote).toBe('Confirmed policy violation');
    },
  );

  it.each(['draft', 'pending_review', 'rejected'])(
    'refuses to hide a %s course',
    async (status) => {
      courses.findById.mockResolvedValue({ ...pendingCourse(), status });

      await expect(
        service.moderate(
          courseId.toString(),
          'hide',
          'Not allowed here',
          adminId.toString(),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it('restores access when a revoked course is approved again', async () => {
    const course = { ...pendingCourse(), accessRevoked: true };
    courses.findById.mockResolvedValue(course);

    await service.moderate(
      courseId.toString(),
      'approve',
      undefined,
      adminId.toString(),
      true,
    );

    expect(course.accessRevoked).toBe(false);
  });
});
