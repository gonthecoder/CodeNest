import { Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { CourseUploadService } from './services/course-upload.service';
import { LearningService } from './services/courses.service';
import { EnrolmentService } from './services/enrolment.service';
import { PUBLIC_COURSE_PROJECTION } from './utils/public-course.projection';

describe('Course enrolment and access contracts', () => {
  const courseId = new Types.ObjectId();
  const tutorId = new Types.ObjectId();
  const learnerId = new Types.ObjectId();
  const user = {
    id: learnerId.toString(),
    role: 'student' as const,
    email: 'learner@example.test',
  };
  const lessonId = new Types.ObjectId();
  const secondLessonId = new Types.ObjectId();
  const matrix = (['student', 'tutor', 'admin'] as const).flatMap((role) =>
    [false, true].flatMap((own) =>
      (['published', 'draft'] as const).flatMap((status) =>
        [0, 2500].flatMap((priceVnd) =>
          [false, true].map((enrolled) => ({
            role,
            own,
            status,
            priceVnd,
            enrolled,
          })),
        ),
      ),
    ),
  );

  function fixture() {
    const course = {
      _id: courseId,
      tutorId,
      status: 'published',
      priceVnd: 0,
      modules: [
        {
          lessons: [
            { _id: lessonId, storagePath: 'video.mp4' },
            { _id: secondLessonId, storagePath: '' },
          ],
        },
      ],
      // Stands in for a Mongoose document, which learningCourse converts to a plain object.
      toObject(): Record<string, unknown> {
        return Object.fromEntries(
          Object.entries(this).filter(([key]) => key !== 'toObject'),
        );
      },
    };
    const courses = {
      findOne: jest.fn().mockResolvedValue(course),
      findById: jest.fn().mockReturnValue(
        Object.assign(Promise.resolve(course), {
          populate: jest.fn().mockResolvedValue(course),
        }),
      ),
    };
    const enrolments = {
      exists: jest.fn().mockResolvedValue(false),
      updateOne: jest.fn().mockResolvedValue({ upsertedCount: 1 }),
      find: jest.fn(),
    };
    const progress = { find: jest.fn().mockResolvedValue([]) };
    const notifications = {
      createNotification: jest.fn().mockResolvedValue(undefined),
    };
    const signed = {
      url: 'https://storage.example.test/signed',
      expiresAt: new Date('2026-01-01T00:15:00Z'),
    };
    const storage = { signedGet: jest.fn().mockResolvedValue(signed) };
    const enrolmentService = new EnrolmentService(
      courses as never,
      enrolments as never,
      progress as never,
      notifications as never,
    );
    const uploadService = new CourseUploadService(
      courses as never,
      storage as never,
      enrolmentService,
    );
    const service = new LearningService(
      courses as never,
      {} as never,
      storage as never,
      notifications as never,
      {} as never,
      enrolmentService,
      {} as never,
      {} as never,
    );
    return {
      course,
      courses,
      enrolments,
      progress,
      notifications,
      service,
      enrolmentService,
      uploadService,
      storage,
      signed,
    };
  }

  it.each(matrix)(
    'preserves role=$role own=$own status=$status price=$priceVnd enrolled=$enrolled',
    async ({ role, own, status, priceVnd, enrolled }) => {
      const f = fixture();
      const actor = { ...user, role };
      Object.assign(f.course, {
        tutorId: own ? learnerId : tutorId,
        status,
        priceVnd,
      });
      f.courses.findOne.mockResolvedValue(
        status === 'published' ? f.course : null,
      );
      f.enrolments.exists.mockResolvedValue(enrolled);
      f.enrolments.updateOne.mockResolvedValue({
        upsertedCount: enrolled ? 0 : 1,
      });

      await expect(
        f.enrolmentService.hasCourseAccess(f.course as never, actor),
      ).resolves.toBe(own || enrolled);
      if (own) expect(f.enrolments.exists).not.toHaveBeenCalled();
      else
        expect(f.enrolments.exists).toHaveBeenCalledWith({
          userId: actor.id,
          courseId,
        });

      const enrolment = f.enrolmentService.enrolFree(
        courseId.toString(),
        actor,
      );
      if (status !== 'published')
        await expect(enrolment).rejects.toMatchObject({
          code: 'COURSE_NOT_FOUND',
        });
      else if (priceVnd)
        await expect(enrolment).rejects.toThrow(
          'This course requires checkout.',
        );
      else if (own)
        await expect(enrolment).rejects.toThrow(
          'Tutors already have access to their own courses.',
        );
      else {
        await expect(enrolment).resolves.toEqual({
          message: 'You are enrolled in this free course.',
        });
        expect(f.enrolments.updateOne).toHaveBeenCalledWith(
          { userId: learnerId, courseId },
          { $setOnInsert: { userId: learnerId, courseId, source: 'free' } },
          { upsert: true },
        );
        expect(f.notifications.createNotification).toHaveBeenCalledTimes(
          enrolled ? 0 : 1,
        );
      }
      expect(f.courses.findOne).toHaveBeenCalledWith({
        _id: courseId.toString(),
        status: 'published',
      });
      if (status !== 'published' || priceVnd || own) {
        expect(f.enrolments.updateOne).not.toHaveBeenCalled();
        expect(f.notifications.createNotification).not.toHaveBeenCalled();
      }

      const playback = f.uploadService.videoUrl(
        courseId.toString(),
        lessonId.toString(),
        actor,
      );
      if (!own && !enrolled) {
        await expect(playback).rejects.toMatchObject({
          code: 'LESSON_NOT_FOUND',
        });
        expect(f.storage.signedGet).not.toHaveBeenCalled();
      } else {
        await expect(playback).resolves.toEqual({
          videoUrl: f.signed.url,
          expiresAt: f.signed.expiresAt,
        });
        expect(f.storage.signedGet).toHaveBeenCalledWith('video.mp4');
      }

      const learning = f.service.learningCourse(courseId.toString(), actor);
      if (status !== 'published' && !own && !enrolled)
        await expect(learning).rejects.toMatchObject({
          code: 'COURSE_NOT_FOUND',
        });
      else if (!own && !enrolled)
        await expect(learning).rejects.toMatchObject({
          code: 'COURSE_ACCESS_DENIED',
        });
      else {
        const preview = role === 'tutor' && own;
        await expect(learning).resolves.toEqual({
          course: expect.objectContaining({ _id: courseId, status }),
          preview,
        });
      }
      expect(f.progress.find).not.toHaveBeenCalled();
    },
  );

  it('signs a video only for a lesson in the course that grants access', async () => {
    const f = fixture();
    const otherCourseId = new Types.ObjectId();
    const otherLessonId = new Types.ObjectId();
    const otherCourse = {
      ...f.course,
      _id: otherCourseId,
      modules: [
        {
          lessons: [
            {
              _id: otherLessonId,
              storagePath: 'private-other-course-fixture.mp4',
            },
          ],
        },
      ],
    };
    f.courses.findById.mockImplementation((id: string) =>
      Promise.resolve(id === courseId.toString() ? f.course : otherCourse),
    );
    f.enrolments.exists.mockImplementation(
      async (filter: { userId: string; courseId: Types.ObjectId }) =>
        filter.userId === user.id && filter.courseId.equals(courseId),
    );

    await expect(
      f.uploadService.videoUrl(
        courseId.toString(),
        otherLessonId.toString(),
        user,
      ),
    ).rejects.toHaveProperty(
      'message',
      'This lesson has no uploaded video yet.',
    );
    await expect(
      f.uploadService.videoUrl(
        otherCourseId.toString(),
        otherLessonId.toString(),
        user,
      ),
    ).rejects.toMatchObject({
      code: 'LESSON_NOT_FOUND',
      message: 'Lesson not found.',
    });
    expect(f.storage.signedGet).not.toHaveBeenCalled();

    await expect(
      f.uploadService.videoUrl(courseId.toString(), lessonId.toString(), user),
    ).resolves.toStrictEqual({
      videoUrl: f.signed.url,
      expiresAt: f.signed.expiresAt,
    });
    expect(f.courses.findById.mock.calls).toEqual([
      [courseId.toString()],
      [otherCourseId.toString()],
      [courseId.toString()],
    ]);
    expect(f.storage.signedGet).toHaveBeenCalledTimes(1);
    expect(f.storage.signedGet).toHaveBeenCalledWith('video.mp4');
  });

  it.each([
    { source: 'free', priceVnd: 0 },
    { source: 'paid', priceVnd: 2500 },
  ])(
    'keeps learning and video access for an existing $source enrolment when the course is hidden',
    async ({ source, priceVnd }) => {
      const f = fixture();
      Object.assign(f.course, { status: 'hidden', priceVnd });
      f.enrolments.exists.mockResolvedValue({
        userId: learnerId,
        courseId,
        source,
      });

      await expect(
        f.service.learningCourse(courseId.toString(), user),
      ).resolves.toMatchObject({ course: { status: 'hidden' } });
      await expect(
        f.uploadService.videoUrl(
          courseId.toString(),
          lessonId.toString(),
          user,
        ),
      ).resolves.toStrictEqual({
        videoUrl: f.signed.url,
        expiresAt: f.signed.expiresAt,
      });
      expect(f.storage.signedGet).toHaveBeenCalledWith('video.mp4');
    },
  );

  it('ends learning and video access for enrolled learners once access is revoked', async () => {
    const f = fixture();
    Object.assign(f.course, { status: 'hidden', accessRevoked: true });
    f.enrolments.exists.mockResolvedValue(true);

    await expect(
      f.service.learningCourse(courseId.toString(), user),
    ).rejects.toMatchObject({ code: 'COURSE_NOT_FOUND' });
    await expect(
      f.uploadService.videoUrl(courseId.toString(), lessonId.toString(), user),
    ).rejects.toMatchObject({ code: 'LESSON_NOT_FOUND' });
    expect(f.storage.signedGet).not.toHaveBeenCalled();

    const owner = { ...user, id: tutorId.toString(), role: 'tutor' as const };
    await expect(
      f.service.learningCourse(courseId.toString(), owner),
    ).resolves.toMatchObject({ preview: true });
  });

  it('keeps lesson storage keys out of the learning course and flags which lessons have video', async () => {
    const f = fixture();
    f.enrolments.exists.mockResolvedValue(true);

    const { course } = await f.service.learningCourse(
      courseId.toString(),
      user,
    );

    expect(JSON.stringify(course)).not.toMatch(/storagePath|video\.mp4/);
    expect(course.modules[0].lessons.map((lesson) => lesson.hasVideo)).toEqual([
      true,
      false,
    ]);
  });

  it.each(['published', 'draft', 'pending_review', 'hidden'])(
    'lists existing %s enrolments as outlines with current-curriculum progress',
    async (status) => {
      const f = fixture();
      const outline = {
        ...f.course,
        status,
        modules: [{ lessons: [{ _id: lessonId }, { _id: secondLessonId }] }],
      };
      const id = new Types.ObjectId();
      const items = [
        { _id: id, courseId: outline, source: 'free' },
        { _id: new Types.ObjectId(), courseId: null, source: 'paid' },
      ];
      const query = {
        populate: jest.fn().mockReturnThis(),
        sort: jest.fn().mockResolvedValue(items),
      };
      f.enrolments.find.mockReturnValue(query);
      f.progress.find.mockResolvedValue([
        {
          courseId,
          lessonId,
          completed: true,
          updatedAt: new Date('2026-01-01'),
        },
        {
          courseId,
          lessonId,
          completed: true,
          updatedAt: new Date('2026-01-02'),
        },
        { courseId, lessonId: new Types.ObjectId(), completed: true },
        {
          courseId: new Types.ObjectId(),
          lessonId: secondLessonId,
          completed: true,
        },
      ]);
      await expect(f.enrolmentService.listEnrolments(user)).resolves.toEqual([
        {
          id: id.toString(),
          source: 'free',
          course: outline,
          completedLessons: 1,
          lessonCount: 2,
          progressPercent: 50,
        },
      ]);
      expect(f.enrolments.find).toHaveBeenCalledWith({ userId: user.id });
      expect(f.progress.find).toHaveBeenCalledWith({ userId: user.id });
      expect(query.populate).toHaveBeenCalledWith({
        path: 'courseId',
        match: { accessRevoked: { $ne: true } },
        select: PUBLIC_COURSE_PROJECTION,
        populate: [
          { path: 'tutorId', select: 'displayName' },
          { path: 'tagIds', select: 'name slug description' },
        ],
      });
      expect(query.sort).toHaveBeenCalledWith({ createdAt: -1 });
    },
  );

  it('returns success and keeps course access when notifying the tutor fails', async () => {
    const f = fixture();
    let enrolled = false;
    f.enrolments.updateOne.mockImplementation(async () => {
      const upsertedCount = enrolled ? 0 : 1;
      enrolled = true;
      return { upsertedCount };
    });
    f.enrolments.exists.mockImplementation(async () => enrolled);
    f.notifications.createNotification.mockRejectedValue(
      new Error('Private notification failure details'),
    );
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    try {
      await expect(
        f.enrolmentService.enrolFree(courseId.toString(), user),
      ).resolves.toEqual({ message: 'You are enrolled in this free course.' });
      await expect(
        f.service.learningCourse(courseId.toString(), user),
      ).resolves.toEqual({
        course: expect.objectContaining({ _id: courseId }),
        preview: false,
      });
      await expect(
        f.enrolmentService.enrolFree(courseId.toString(), user),
      ).resolves.toEqual({ message: 'You are enrolled in this free course.' });
      expect(f.enrolments.updateOne.mock.invocationCallOrder[0]).toBeLessThan(
        f.notifications.createNotification.mock.invocationCallOrder[0],
      );
      expect(f.notifications.createNotification).toHaveBeenCalledTimes(1);
      expect(f.notifications.createNotification).toHaveBeenCalledWith({
        recipientId: tutorId.toString(),
        actorId: learnerId.toString(),
        type: 'COURSE_ENROLLED',
        title: 'A learner enrolled in your course',
        entityType: 'course',
        entityId: courseId.toString(),
        metadata: { source: 'free' },
        dedupeKey: `course-enrolled:${courseId}:${learnerId}`,
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        'Free course enrolment saved, but notifying the tutor failed.',
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('does not notify after a persistence failure', async () => {
    const f = fixture();
    const error = new Error('write failed');
    f.enrolments.updateOne.mockRejectedValue(error);
    await expect(
      f.enrolmentService.enrolFree(courseId.toString(), user),
    ).rejects.toBe(error);
    expect(f.notifications.createNotification).not.toHaveBeenCalled();
  });
});
