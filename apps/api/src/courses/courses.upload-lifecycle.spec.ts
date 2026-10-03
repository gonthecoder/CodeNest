import { ForbiddenException, Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { CoursePaymentService } from './services/course-payment.service';
import { CourseUploadService } from './services/course-upload.service';
import { LearningService } from './services/courses.service';
import { EnrolmentService } from './services/enrolment.service';

describe('Course upload lifecycle contracts', () => {
  const courseId = new Types.ObjectId().toString();
  const lessonId = new Types.ObjectId().toString();
  const uploadId = new Types.ObjectId().toString();
  const user = {
    id: new Types.ObjectId().toString(),
    role: 'tutor' as const,
    email: 'tutor@example.test',
  };
  const dto = {
    fileName: '../unsafe demo.mp4',
    contentType: 'video/mp4' as const,
    sizeBytes: 1234,
  };
  const parts = [{ partNumber: 1, etag: 'one' }];

  function fixture() {
    const lesson = {
      _id: new Types.ObjectId(lessonId),
      storagePath: 'previous.mp4',
    };
    const course = {
      _id: new Types.ObjectId(courseId),
      tutorId: new Types.ObjectId(user.id),
      modules: [{ lessons: [lesson] }],
      save: jest.fn().mockResolvedValue(undefined),
    };
    const courses = {
      findById: jest.fn().mockResolvedValue(course),
      updateOne: jest.fn(),
    };
    const storage = {
      createVideoUpload: jest
        .fn()
        .mockResolvedValue({ uploadId, objectPath: 'new.mp4' }),
      signedPartUrls: jest
        .fn()
        .mockResolvedValue({ parts: [{ partNumber: 1, uploadUrl: 'signed' }] }),
      completeVideoUpload: jest
        .fn()
        .mockResolvedValue({ objectPath: 'new.mp4' }),
      abortVideoUpload: jest
        .fn()
        .mockResolvedValue({ message: 'Upload aborted.' }),
      delete: jest.fn().mockResolvedValue(undefined),
    };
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
    function invoke(action: string, actor = user) {
      if (action === 'create')
        return service.createUpload(courseId, lessonId, actor, dto);
      if (action === 'parts')
        return service.uploadPartUrls(courseId, lessonId, uploadId, actor, {
          partNumbers: [1],
        });
      if (action === 'complete')
        return service.completeUpload(courseId, lessonId, uploadId, actor, {
          parts,
        });
      return service.abortUpload(courseId, lessonId, uploadId, actor);
    }
    return { lesson, course, courses, storage, service, invoke };
  }

  afterEach(() => jest.restoreAllMocks());

  it.each(['create', 'parts', 'complete', 'abort'])(
    '%s rejects missing course, missing lesson and another owner before storage',
    async (action) => {
      const f = fixture();
      f.courses.findById.mockResolvedValueOnce(null);
      await expect(f.invoke(action)).rejects.toMatchObject({
        code: 'COURSE_NOT_FOUND',
      });
      f.course.modules = [{ lessons: [] }];
      await expect(f.invoke(action)).rejects.toMatchObject({
        code: 'LESSON_NOT_FOUND',
      });
      await expect(
        f.invoke(action, { ...user, id: new Types.ObjectId().toString() }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      for (const call of Object.values(f.storage))
        expect(call).not.toHaveBeenCalled();
      expect(f.course.save).not.toHaveBeenCalled();
    },
  );

  it.each(['video/mp4', 'video/webm'] as const)(
    'creates %s with the server path and forwards storage response',
    async (contentType) => {
      jest.spyOn(Date, 'now').mockReturnValue(1700000000000);
      const f = fixture();
      await expect(
        f.service.createUpload(courseId, lessonId, user, {
          ...dto,
          contentType,
        }),
      ).resolves.toEqual({ uploadId, objectPath: 'new.mp4' });
      expect(f.storage.createVideoUpload).toHaveBeenCalledWith({
        ownerId: user.id,
        courseId,
        lessonId,
        objectPath: `courses/${courseId}/lessons/${lessonId}/1700000000000----unsafe-demo-mp4.${contentType === 'video/mp4' ? 'mp4' : 'webm'}`,
        contentType,
        sizeBytes: dto.sizeBytes,
      });
    },
  );

  it.each([
    ['a'.repeat(80), 'a'.repeat(48)],
    ['', 'lesson'],
  ])(
    'preserves safe filename truncation and fallback: %s',
    async (fileName, safeName) => {
      jest.spyOn(Date, 'now').mockReturnValue(1700000000000);
      const f = fixture();
      await f.service.createUpload(courseId, lessonId, user, {
        ...dto,
        fileName,
      });
      expect(f.storage.createVideoUpload).toHaveBeenCalledWith(
        expect.objectContaining({
          objectPath: `courses/${courseId}/lessons/${lessonId}/1700000000000-${safeName}.mp4`,
        }),
      );
    },
  );

  it('forwards part order and ownership unchanged', async () => {
    const f = fixture();
    await expect(
      f.service.uploadPartUrls(courseId, lessonId, uploadId, user, {
        partNumbers: [2, 1],
      }),
    ).resolves.toEqual({ parts: [{ partNumber: 1, uploadUrl: 'signed' }] });
    expect(f.storage.signedPartUrls).toHaveBeenCalledWith(
      uploadId,
      user.id,
      courseId,
      lessonId,
      [2, 1],
    );
  });

  it.each([{ partNumbers: [] }, { partNumbers: [1, 1] }])(
    'rejects invalid requested part numbers %j before signing',
    async ({ partNumbers }) => {
      const f = fixture();
      await expect(
        f.service.uploadPartUrls(courseId, lessonId, uploadId, user, {
          partNumbers,
        }),
      ).rejects.toThrow('Choose one or more distinct upload parts.');
      expect(f.storage.signedPartUrls).not.toHaveBeenCalled();
    },
  );

  it.each([
    { invalidParts: [] },
    {
      invalidParts: [
        { partNumber: 1, etag: 'a' },
        { partNumber: 1, etag: 'b' },
      ],
    },
  ])(
    'rejects invalid completed parts %j before finalization',
    async ({ invalidParts }) => {
      const f = fixture();
      await expect(
        f.service.completeUpload(courseId, lessonId, uploadId, user, {
          parts: invalidParts,
        }),
      ).rejects.toThrow('Every uploaded part must be listed once.');
      expect(f.storage.completeVideoUpload).not.toHaveBeenCalled();
      expect(f.course.save).not.toHaveBeenCalled();
    },
  );

  it('saves replacement before starting old-object cleanup, without waiting for cleanup', async () => {
    const f = fixture();
    const events: string[] = [];
    f.storage.completeVideoUpload.mockImplementation(async () => {
      events.push('complete');
      return { objectPath: 'new.mp4' };
    });
    f.course.save.mockImplementation(async () => {
      expect(f.lesson.storagePath).toBe('new.mp4');
      events.push('save');
    });
    let finish!: () => void;
    f.storage.delete.mockImplementation(() => {
      events.push('delete');
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    await expect(f.invoke('complete')).resolves.toEqual({
      message: 'Video upload completed.',
      objectPath: 'new.mp4',
    });
    expect(events).toEqual(['complete', 'save', 'delete']);
    expect(f.storage.completeVideoUpload).toHaveBeenCalledWith(
      uploadId,
      user.id,
      courseId,
      lessonId,
      parts,
    );
    expect(f.storage.delete).toHaveBeenCalledWith('previous.mp4');
    finish();
  });

  it.each(['', 'new.mp4'])(
    'does not delete an empty or unchanged previous path: %s',
    async (previous) => {
      const f = fixture();
      f.lesson.storagePath = previous;
      await f.invoke('complete');
      expect(f.storage.delete).not.toHaveBeenCalled();
    },
  );

  it('reports save failure after rolling back the field and attempting new-object cleanup', async () => {
    const f = fixture();
    const failure = new Error('write failed');
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    f.course.save.mockRejectedValue(failure);
    f.storage.delete.mockRejectedValue(new Error('cleanup failed'));
    await expect(f.invoke('complete')).rejects.toBe(failure);
    expect(f.lesson.storagePath).toBe('previous.mp4');
    expect(f.storage.delete).toHaveBeenCalledTimes(1);
    expect(f.storage.delete).toHaveBeenCalledWith('new.mp4');
    expect(warn).toHaveBeenCalledWith(
      `media.cleanup.incomplete courseId=${courseId} objectPath=new.mp4`,
    );
  });

  it('logs old-object cleanup failure without changing completion success', async () => {
    const f = fixture();
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    f.storage.delete.mockRejectedValue(new Error('cleanup failed'));
    await expect(f.invoke('complete')).resolves.toEqual({
      message: 'Video upload completed.',
      objectPath: 'new.mp4',
    });
    expect(f.lesson.storagePath).toBe('new.mp4');
    expect(warn).toHaveBeenCalledWith(
      `media.cleanup.incomplete courseId=${courseId} objectPath=previous.mp4`,
    );
  });

  it('does not save or clean up when storage completion fails', async () => {
    const f = fixture();
    const error = new Error('provider rejected completion');
    f.storage.completeVideoUpload.mockRejectedValue(error);
    await expect(f.invoke('complete')).rejects.toBe(error);
    expect(f.lesson.storagePath).toBe('previous.mp4');
    expect(f.course.save).not.toHaveBeenCalled();
    expect(f.storage.delete).not.toHaveBeenCalled();
  });

  it('forwards abort ownership and response without detaching the existing video', async () => {
    const f = fixture();
    await expect(f.invoke('abort')).resolves.toEqual({
      message: 'Upload aborted.',
    });
    expect(f.storage.abortVideoUpload).toHaveBeenCalledWith(
      uploadId,
      user.id,
      courseId,
      lessonId,
    );
    expect(f.lesson.storagePath).toBe('previous.mp4');
    expect(f.course.save).not.toHaveBeenCalled();
  });

  it.each(['create', 'parts', 'abort'])(
    'preserves storage failure for %s',
    async (action) => {
      const f = fixture();
      const error = new Error('storage unavailable');
      for (const call of Object.values(f.storage))
        call.mockRejectedValue(error);
      await expect(f.invoke(action)).rejects.toBe(error);
      expect(f.course.save).not.toHaveBeenCalled();
      expect(f.storage.delete).not.toHaveBeenCalled();
    },
  );
});
