import { ConflictException, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Types } from 'mongoose';
import { JwtAuthGuard, ROLES_KEY, RolesGuard } from '../common';
import { LearningController } from './controllers/learning.controller';
import { CoursePaymentService } from './services/course-payment.service';
import { CourseUploadService } from './services/course-upload.service';
import { LearningService } from './services/courses.service';
import { EnrolmentService } from './services/enrolment.service';

describe('LearningService lesson video removal', () => {
  const tutorId = new Types.ObjectId();
  const courseId = new Types.ObjectId();
  const lessonId = new Types.ObjectId();
  const path = `courses/${courseId}/lessons/${lessonId}/video.mp4`;
  const user = {
    id: tutorId.toString(),
    role: 'tutor' as const,
    email: 'tutor@example.com',
  };
  const courses = { findById: jest.fn(), updateOne: jest.fn() };
  const storage = { delete: jest.fn(), signedGet: jest.fn() };
  const service = new LearningService(
    courses as never,
    {} as never,
    {} as never,
    storage as never,
    {} as never,
    {} as never,
    new CourseUploadService(
      courses as never,
      storage as never,
      new EnrolmentService(
        courses as never,
        {} as never,
        {} as never,
        {} as never,
      ),
    ),
    new EnrolmentService(
      courses as never,
      {} as never,
      {} as never,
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
        {} as never,
        {} as never,
      ),
    ),
  );
  const lesson = {
    _id: lessonId,
    storagePath: path,
    title: 'Introduction',
    description: 'Description',
    transcript: 'Transcript',
    durationSeconds: 300,
  };
  const course = {
    _id: courseId,
    tutorId,
    modules: [{ lessons: [lesson] }],
    save: jest.fn(),
  };

  beforeEach(() => {
    jest.resetAllMocks();
    lesson.storagePath = path;
    course.modules = [{ lessons: [lesson] }];
    courses.findById.mockResolvedValue(course);
    courses.updateOne.mockImplementation(async (_filter, update, options) => {
      if (options.arrayFilters[0]['lesson.storagePath'] !== lesson.storagePath)
        return { modifiedCount: 0 };
      lesson.storagePath =
        update.$set['modules.$[].lessons.$[lesson].storagePath'];
      return { modifiedCount: 1 };
    });
    course.save.mockResolvedValue(course);
    storage.delete.mockResolvedValue(undefined);
  });

  it('detaches the video, awaits R2 deletion and leaves lesson metadata intact', async () => {
    const metadata = { ...lesson };
    let finishDelete!: () => void;
    storage.delete.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishDelete = resolve;
        }),
    );
    let finished = false;
    const removal = service
      .removeVideo(courseId.toString(), lessonId.toString(), user)
      .then(() => {
        finished = true;
      });
    // Allow the ownership lookup and database update to finish, but not R2 deletion.
    await new Promise((resolve) => setImmediate(resolve));
    expect(lesson).toEqual({ ...metadata, storagePath: '' });
    expect(courses.updateOne).toHaveBeenCalledWith(
      {
        _id: courseId.toString(),
        modules: {
          $elemMatch: {
            lessons: { $elemMatch: { _id: lessonId, storagePath: path } },
          },
        },
      },
      { $set: { 'modules.$[].lessons.$[lesson].storagePath': '' } },
      {
        arrayFilters: [{ 'lesson._id': lessonId, 'lesson.storagePath': path }],
      },
    );
    expect(storage.delete).toHaveBeenCalledWith(path);
    expect(finished).toBe(false);
    finishDelete();
    await removal;
    expect(finished).toBe(true);
  });

  it('is idempotent when no video remains', async () => {
    lesson.storagePath = '';
    await service.removeVideo(courseId.toString(), lessonId.toString(), user);
    expect(course.save).not.toHaveBeenCalled();
    expect(courses.updateOne).not.toHaveBeenCalled();
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it('no longer issues playback URLs for the removed video', async () => {
    await service.removeVideo(courseId.toString(), lessonId.toString(), user);
    await expect(
      service.videoUrl(courseId.toString(), lessonId.toString(), user),
    ).rejects.toThrow('This lesson has no uploaded video yet.');
    expect(storage.signedGet).not.toHaveBeenCalled();
  });

  it('protects the removal endpoint with authentication and tutor authorization', () => {
    const handler = LearningController.prototype.removeVideo;
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(
      ':courseId/lessons/:lessonId/video',
    );
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([
      JwtAuthGuard,
      RolesGuard,
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual(['tutor']);
    const learning = { removeVideo: jest.fn() };
    const controller = new LearningController(learning as never);
    controller.removeVideo(courseId.toString(), lessonId.toString(), user);
    expect(learning.removeVideo).toHaveBeenCalledWith(
      courseId.toString(),
      lessonId.toString(),
      user,
    );
  });

  it('does not delete R2 media if the database write fails', async () => {
    courses.updateOne.mockRejectedValue(new Error('Database unavailable'));
    await expect(
      service.removeVideo(courseId.toString(), lessonId.toString(), user),
    ).rejects.toThrow('Database unavailable');
    expect(storage.delete).not.toHaveBeenCalled();
    expect(lesson.storagePath).toBe(path);
  });

  it('does not detach or delete a video replaced concurrently', async () => {
    courses.updateOne.mockResolvedValueOnce({ modifiedCount: 0 });
    await expect(
      service.removeVideo(courseId.toString(), lessonId.toString(), user),
    ).rejects.toThrow(ConflictException);
    expect(storage.delete).not.toHaveBeenCalled();
    expect(lesson.storagePath).toBe(path);
  });

  it('restores the stored path for retry if R2 deletion fails, without overwriting a replacement', async () => {
    storage.delete.mockRejectedValue(new Error('R2 unavailable'));
    await expect(
      service.removeVideo(courseId.toString(), lessonId.toString(), user),
    ).rejects.toThrow('R2 unavailable');
    expect(courses.updateOne).toHaveBeenCalledWith(
      { _id: courseId.toString() },
      { $set: { 'modules.$[].lessons.$[lesson].storagePath': path } },
      { arrayFilters: [{ 'lesson._id': lessonId, 'lesson.storagePath': '' }] },
    );
  });

  it('still reports the deletion failure if restoring the path also fails', async () => {
    storage.delete.mockRejectedValue(new Error('R2 unavailable'));
    courses.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockRejectedValueOnce(new Error('Database unavailable'));
    await expect(
      service.removeVideo(courseId.toString(), lessonId.toString(), user),
    ).rejects.toThrow('R2 unavailable');
  });

  it('keeps a concurrent replacement when deletion fails and rollback sees a changed path', async () => {
    storage.delete.mockImplementation(async () => {
      lesson.storagePath = 'concurrent-replacement.mp4';
      throw new Error('R2 unavailable');
    });
    await expect(
      service.removeVideo(courseId.toString(), lessonId.toString(), user),
    ).rejects.toThrow('R2 unavailable');
    expect(lesson.storagePath).toBe('concurrent-replacement.mp4');
    expect(courses.updateOne).toHaveBeenCalledTimes(2);
    expect(courses.updateOne).toHaveBeenLastCalledWith(
      { _id: courseId.toString() },
      { $set: { 'modules.$[].lessons.$[lesson].storagePath': path } },
      { arrayFilters: [{ 'lesson._id': lessonId, 'lesson.storagePath': '' }] },
    );
  });

  it('rejects another tutor before touching the lesson or R2', async () => {
    await expect(
      service.removeVideo(courseId.toString(), lessonId.toString(), {
        ...user,
        id: new Types.ObjectId().toString(),
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(course.save).not.toHaveBeenCalled();
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it.each(['missing course', 'missing lesson'])(
    'rejects %s without deleting media',
    async (missing) => {
      if (missing === 'missing course')
        courses.findById.mockResolvedValue(null);
      else course.modules = [{ lessons: [] }];
      await expect(
        service.removeVideo(courseId.toString(), lessonId.toString(), user),
      ).rejects.toThrow();
      expect(course.save).not.toHaveBeenCalled();
      expect(storage.delete).not.toHaveBeenCalled();
    },
  );
});
