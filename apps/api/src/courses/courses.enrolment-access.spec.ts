import { Types } from 'mongoose';
import { CoursePaymentService } from './services/course-payment.service';
import { CourseUploadService } from './services/course-upload.service';
import { LearningService } from './services/courses.service';
import { EnrolmentService } from './services/enrolment.service';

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
        [0, 2500].flatMap((priceCents) =>
          [false, true].map((enrolled) => ({
            role,
            own,
            status,
            priceCents,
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
      priceCents: 0,
      modules: [
        {
          lessons: [
            { _id: lessonId, storagePath: 'video.mp4' },
            { _id: secondLessonId, storagePath: '' },
          ],
        },
      ],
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
    const service = new LearningService(
      courses as never,
      {} as never,
      progress as never,
      storage as never,
      notifications as never,
      {} as never,
      new CourseUploadService(
        courses as never,
        storage as never,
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
        {} as never,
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
    return {
      course,
      courses,
      enrolments,
      progress,
      notifications,
      service,
      storage,
      signed,
    };
  }

  it.each(matrix)(
    'preserves role=$role own=$own status=$status price=$priceCents enrolled=$enrolled',
    async ({ role, own, status, priceCents, enrolled }) => {
      const f = fixture();
      const actor = { ...user, role };
      Object.assign(f.course, {
        tutorId: own ? learnerId : tutorId,
        status,
        priceCents,
      });
      f.courses.findOne.mockResolvedValue(
        status === 'published' ? f.course : null,
      );
      f.enrolments.exists.mockResolvedValue(enrolled);
      f.enrolments.updateOne.mockResolvedValue({
        upsertedCount: enrolled ? 0 : 1,
      });

      await expect(
        f.service.hasCourseAccess(f.course as never, actor),
      ).resolves.toBe(own || enrolled);
      if (own) expect(f.enrolments.exists).not.toHaveBeenCalled();
      else
        expect(f.enrolments.exists).toHaveBeenCalledWith({
          userId: actor.id,
          courseId,
        });

      const enrolment = f.service.enrolFree(courseId.toString(), actor);
      if (status !== 'published')
        await expect(enrolment).rejects.toMatchObject({
          code: 'COURSE_NOT_FOUND',
        });
      else if (priceCents)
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
      if (status !== 'published' || priceCents || own) {
        expect(f.enrolments.updateOne).not.toHaveBeenCalled();
        expect(f.notifications.createNotification).not.toHaveBeenCalled();
      }

      const playback = f.service.videoUrl(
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
      if (status !== 'published' && !own)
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
          course: f.course,
          preview,
          progress: [],
        });
        if (!preview)
          expect(f.progress.find).toHaveBeenCalledWith({
            userId: actor.id,
            courseId: courseId.toString(),
          });
      }
      if (
        (role === 'tutor' && own) ||
        (!own && (status !== 'published' || !enrolled))
      )
        expect(f.progress.find).not.toHaveBeenCalled();
    },
  );

  it.each(['published', 'draft', 'pending_review'])(
    'lists existing %s enrolments with current-curriculum progress, without a status filter',
    async (status) => {
      const f = fixture();
      f.course.status = status;
      const id = new Types.ObjectId();
      const items = [
        { _id: id, courseId: f.course, source: 'free' },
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
      await expect(f.service.listEnrolments(user)).resolves.toEqual([
        {
          id: id.toString(),
          source: 'free',
          course: f.course,
          completedLessons: 1,
          lessonCount: 2,
          progressPercent: 50,
        },
      ]);
      expect(f.enrolments.find).toHaveBeenCalledWith({ userId: user.id });
      expect(f.progress.find).toHaveBeenCalledWith({ userId: user.id });
      expect(query.populate).toHaveBeenCalledWith({
        path: 'courseId',
        populate: [
          { path: 'tutorId', select: 'displayName' },
          { path: 'tagIds', select: 'name slug description' },
        ],
      });
      expect(query.sort).toHaveBeenCalledWith({ createdAt: -1 });
    },
  );

  it('preserves an enrolment when its notification fails and propagates that failure', async () => {
    const f = fixture();
    const error = new Error('notification failed');
    f.notifications.createNotification.mockRejectedValue(error);
    await expect(f.service.enrolFree(courseId.toString(), user)).rejects.toBe(
      error,
    );
    expect(f.enrolments.updateOne).toHaveBeenCalledTimes(1);
    expect(f.enrolments.updateOne.mock.invocationCallOrder[0]).toBeLessThan(
      f.notifications.createNotification.mock.invocationCallOrder[0],
    );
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
  });

  it('does not notify after a persistence failure', async () => {
    const f = fixture();
    const error = new Error('write failed');
    f.enrolments.updateOne.mockRejectedValue(error);
    await expect(f.service.enrolFree(courseId.toString(), user)).rejects.toBe(
      error,
    );
    expect(f.notifications.createNotification).not.toHaveBeenCalled();
  });
});
