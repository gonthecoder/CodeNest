import { Types } from 'mongoose';
import { CoursePaymentService } from './services/course-payment.service';
import { CourseUploadService } from './services/course-upload.service';
import { LearningService } from './services/courses.service';
import { EnrolmentService } from './services/enrolment.service';

describe('LearningService course media cleanup', () => {
  const tutorId = new Types.ObjectId();
  const courseId = new Types.ObjectId();
  const lessonId = new Types.ObjectId();
  const user = {
    id: tutorId.toString(),
    role: 'tutor' as const,
    email: 'tutor@example.com',
  };
  const courses = { create: jest.fn(), findById: jest.fn() };
  const tags = { countDocuments: jest.fn().mockResolvedValue(1) };
  const progress = {
    deleteMany: jest.fn().mockResolvedValue({ deletedCount: 1 }),
  };
  const progressTracking = {
    handleCurriculumChange: jest.fn().mockResolvedValue(undefined),
  };
  const storage = {
    delete: jest.fn().mockResolvedValue(undefined),
    completeVideoUpload: jest.fn(),
  };
  const service = new LearningService(
    courses as never,
    tags as never,
    progress as never,
    storage as never,
    {} as never,
    progressTracking as never,
    new CourseUploadService(
      courses as never,
      storage as never,
      new EnrolmentService(
        courses as never,
        {} as never,
        progress as never,
        {} as never,
      ),
    ),
    new EnrolmentService(
      courses as never,
      {} as never,
      progress as never,
      {} as never,
    ),
    new CoursePaymentService(
      courses as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      new EnrolmentService(
        courses as never,
        {} as never,
        progress as never,
        {} as never,
      ),
    ),
  );
  const dto = {
    title: 'Secure course',
    summary: 'A sufficiently long course summary.',
    description: 'A sufficiently long course description.',
    tagIds: [new Types.ObjectId().toString()],
    difficulty: 'beginner' as const,
    priceCents: 0,
    modules: [],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    tags.countDocuments.mockResolvedValue(1);
    storage.delete.mockResolvedValue(undefined);
    progressTracking.handleCurriculumChange.mockResolvedValue(undefined);
  });

  it('removes stale progress and the owned object after a lesson is removed', async () => {
    const course = {
      _id: courseId,
      tutorId,
      modules: [
        {
          _id: new Types.ObjectId(),
          lessons: [
            {
              _id: lessonId,
              storagePath: `courses/${courseId}/lessons/${lessonId}/video.mp4`,
            },
          ],
        },
      ],
      isModified: jest.fn().mockReturnValue(true),
      save: jest.fn().mockImplementation(function (this: unknown) {
        return Promise.resolve(this);
      }),
    };
    courses.findById.mockResolvedValue(course);

    await service.update(courseId.toString(), user, dto);

    expect(progressTracking.handleCurriculumChange).toHaveBeenCalledWith(
      courseId.toString(),
      [],
      [lessonId.toString()],
    );
    expect(storage.delete).toHaveBeenCalledWith(
      `courses/${courseId}/lessons/${lessonId}/video.mp4`,
    );
  });

  it('deletes a completed replacement object when saving the course fails', async () => {
    const lesson = { _id: lessonId, storagePath: 'old.mp4' };
    const course = {
      _id: courseId,
      tutorId,
      modules: [{ lessons: [lesson] }],
      save: jest.fn().mockRejectedValue(new Error('write failed')),
    };
    courses.findById.mockResolvedValue(course);
    storage.completeVideoUpload.mockResolvedValue({ objectPath: 'new.mp4' });

    await expect(
      service.completeUpload(
        courseId.toString(),
        lessonId.toString(),
        new Types.ObjectId().toString(),
        user,
        { parts: [{ partNumber: 1, etag: 'etag' }] },
      ),
    ).rejects.toThrow('write failed');
    expect(lesson.storagePath).toBe('old.mp4');
    expect(storage.delete).toHaveBeenCalledWith('new.mp4');
  });

  it('does not accept client-selected embedded ids when creating a course', async () => {
    courses.create.mockImplementation(async (value) => value);
    const suppliedId = new Types.ObjectId().toString();

    const created = await service.create(user, {
      ...dto,
      modules: [
        {
          _id: suppliedId,
          title: 'Module',
          lessons: [{ _id: suppliedId, title: 'Lesson' }],
        },
      ],
    });

    expect(created.modules[0]._id).toBeUndefined();
    expect(created.modules[0].lessons[0]._id).toBeUndefined();
  });
});
