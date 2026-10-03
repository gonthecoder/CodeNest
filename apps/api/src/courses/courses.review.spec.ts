import { Types } from 'mongoose';
import { CoursePaymentService } from './services/course-payment.service';
import { CourseUploadService } from './services/course-upload.service';
import { LearningService } from './services/courses.service';
import { EnrolmentService } from './services/enrolment.service';

describe('LearningService course review submission', () => {
  const tutorId = new Types.ObjectId();
  const courseId = new Types.ObjectId();
  const courses = { findById: jest.fn() };
  const tags = { countDocuments: jest.fn() };
  const progress = { deleteMany: jest.fn() };
  const storage = { delete: jest.fn() };
  const notifications = {
    activeAdminIds: jest.fn(),
    createManyNotifications: jest.fn(),
    recipientsFollowingTags: jest.fn(),
    courseEnrolleeIds: jest.fn(),
  };
  const service = new LearningService(
    courses as never,
    tags as never,
    progress as never,
    storage as never,
    notifications as never,
    {} as never,
    new CourseUploadService(
      courses as never,
      storage as never,
      new EnrolmentService(
        courses as never,
        {} as never,
        progress as never,
        notifications as never,
      ),
    ),
    new EnrolmentService(
      courses as never,
      {} as never,
      progress as never,
      notifications as never,
    ),
    new CoursePaymentService(
      courses as never,
      {} as never,
      {} as never,
      {} as never,
      notifications as never,
      new EnrolmentService(
        courses as never,
        {} as never,
        progress as never,
        notifications as never,
      ),
    ),
  );

  beforeEach(() => {
    jest.clearAllMocks();
    notifications.activeAdminIds.mockResolvedValue([
      new Types.ObjectId().toString(),
    ]);
    notifications.createManyNotifications.mockResolvedValue([]);
    tags.countDocuments.mockResolvedValue(1);
  });

  it('submits a tutor course for review and notifies active admins', async () => {
    const course = {
      _id: courseId,
      tutorId,
      tagIds: [new Types.ObjectId()],
      modules: [{ lessons: [{ title: 'Lesson one' }] }],
      status: 'draft',
      submittedAt: undefined as Date | undefined,
      reviewNote: 'Old note',
      reviewedAt: new Date(),
      reviewedBy: new Types.ObjectId(),
      get: jest.fn().mockReturnValue(3),
      save: jest.fn().mockImplementation(function (this: unknown) {
        return Promise.resolve(this);
      }),
    };
    courses.findById.mockResolvedValue(course);

    await service.publish(courseId.toString(), {
      id: tutorId.toString(),
      role: 'tutor',
      email: 'tutor@example.test',
    });

    expect(course.status).toBe('pending_review');
    expect(course.submittedAt).toBeInstanceOf(Date);
    expect(course.reviewNote).toBe('');
    expect(course.reviewedAt).toBeUndefined();
    expect(course.reviewedBy).toBeUndefined();
    expect(notifications.createManyNotifications).toHaveBeenCalledWith([
      expect.objectContaining({
        actorId: tutorId.toString(),
        type: 'COURSE_REVIEW_PENDING',
        entityId: courseId.toString(),
        dedupeKey: expect.stringContaining(
          `course-review-pending:${courseId.toString()}:`,
        ),
      }),
    ]);
    expect(notifications.recipientsFollowingTags).not.toHaveBeenCalled();
  });

  it('retries the idempotent admin notification while already pending', async () => {
    const submittedAt = new Date('2026-09-12T00:00:00.000Z');
    courses.findById.mockResolvedValue({
      tutorId,
      modules: [{ lessons: [{}] }],
      status: 'pending_review',
      submittedAt,
    });

    await service.publish(courseId.toString(), {
      id: tutorId.toString(),
      role: 'tutor',
      email: 'tutor@example.test',
    });

    expect(notifications.activeAdminIds).toHaveBeenCalled();
    expect(notifications.createManyNotifications).toHaveBeenCalledWith([
      expect.objectContaining({
        dedupeKey: `course-review-pending:${courseId.toString()}:${submittedAt.toISOString()}`,
      }),
    ]);
  });

  it('returns published course changes to review before exposing them again', async () => {
    const moduleId = new Types.ObjectId();
    const lessonId = new Types.ObjectId();
    const tagId = new Types.ObjectId();
    const course = {
      _id: courseId,
      tutorId,
      tagIds: [tagId],
      modules: [
        {
          _id: moduleId,
          title: 'Module one',
          lessons: [
            {
              _id: lessonId,
              title: 'Lesson one',
              description: 'Description',
              transcript: 'Transcript',
              durationSeconds: 300,
              storagePath: '',
            },
          ],
        },
      ],
      status: 'published',
      submittedAt: undefined as Date | undefined,
      reviewNote: '',
      reviewedAt: new Date(),
      reviewedBy: new Types.ObjectId(),
      isModified: jest.fn().mockReturnValue(true),
      get: jest.fn().mockReturnValue(5),
      save: jest.fn().mockImplementation(function (this: unknown) {
        return Promise.resolve(this);
      }),
    };
    courses.findById.mockResolvedValue(course);

    await service.update(
      courseId.toString(),
      { id: tutorId.toString(), role: 'tutor', email: 'tutor@example.test' },
      {
        title: 'Updated course',
        summary: 'An updated course summary',
        description: 'An updated course description',
        difficulty: 'beginner',
        priceCents: 0,
        tagIds: [tagId.toString()],
        modules: [
          {
            _id: moduleId.toString(),
            title: 'Module one',
            lessons: [
              {
                _id: lessonId.toString(),
                title: 'Updated lesson',
                description: 'Description',
                transcript: 'Transcript',
                durationSeconds: 300,
              },
            ],
          },
        ],
      },
    );

    expect(course.status).toBe('pending_review');
    expect(notifications.activeAdminIds).toHaveBeenCalled();
    expect(notifications.createManyNotifications).toHaveBeenCalledWith([
      expect.objectContaining({
        type: 'COURSE_REVIEW_PENDING',
        dedupeKey: expect.stringContaining(
          `course-review-pending:${courseId.toString()}:`,
        ),
      }),
    ]);
    expect(notifications.courseEnrolleeIds).not.toHaveBeenCalled();
  });
});
