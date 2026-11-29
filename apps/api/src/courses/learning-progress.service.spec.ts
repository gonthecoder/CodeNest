import { Types } from 'mongoose';
import {
  CourseAccessDeniedException,
  LessonNotFoundException,
} from '../common/exceptions';
import { LearningProgressService } from './services/learning-progress.service';

type Entry = {
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  lessonId: Types.ObjectId;
  watchedSeconds: number;
  completed: boolean;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};

describe('LearningProgressService', () => {
  const userId = new Types.ObjectId();
  const courseId = new Types.ObjectId();
  const lessonIds = [new Types.ObjectId(), new Types.ObjectId()];
  const student = {
    id: userId.toString(),
    role: 'student' as const,
    email: 'student@example.test',
  };
  const course = {
    _id: courseId,
    status: 'published',
    title: 'Course',
    summary: 'Summary',
    difficulty: 'beginner',
    modules: [
      {
        lessons: lessonIds.map((_id, index) => ({
          _id,
          title: `Lesson ${index + 1}`,
          durationSeconds: 100,
        })),
      },
    ],
  };
  let entries: Entry[];
  let session:
    | {
        userId: Types.ObjectId;
        courseId: Types.ObjectId;
        currentLessonId: Types.ObjectId;
        startedAt: Date;
        lastAccessedAt: Date;
        completedAt?: Date;
      }
    | undefined;
  let enrolled: boolean;

  const courses = { findOne: jest.fn() };
  const enrolments = { exists: jest.fn(), find: jest.fn() };
  const lessonProgress = {
    find: jest.fn(),
    updateOne: jest.fn(),
    deleteMany: jest.fn(),
  };
  const courseProgress = {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    find: jest.fn(),
    updateOne: jest.fn(),
    updateMany: jest.fn(),
  };
  const certificates = { issueIfEligible: jest.fn() };
  const service = new LearningProgressService(
    courses as never,
    enrolments as never,
    lessonProgress as never,
    courseProgress as never,
    certificates as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    entries = [];
    session = undefined;
    enrolled = true;
    courses.findOne.mockImplementation(async () => course);
    enrolments.exists.mockImplementation(async () => enrolled);
    lessonProgress.find.mockImplementation(async () => entries);
    courseProgress.findOne.mockImplementation(async () => session);
    courseProgress.findOneAndUpdate.mockImplementation(
      async (
        _filter: unknown,
        update: Record<string, Record<string, unknown>>,
      ) => {
        const now = update.$set.lastAccessedAt as Date;
        session ||= {
          ...(update.$setOnInsert as {
            userId: Types.ObjectId;
            courseId: Types.ObjectId;
            startedAt: Date;
          }),
          currentLessonId: update.$set.currentLessonId as Types.ObjectId,
          lastAccessedAt: now,
        };
        session.currentLessonId = update.$set.currentLessonId as Types.ObjectId;
        session.lastAccessedAt = now;
        return session;
      },
    );
    lessonProgress.updateOne.mockImplementation(
      async (
        filter: Record<string, unknown>,
        update: Record<string, Record<string, unknown>>,
        options?: { upsert?: boolean },
      ) => {
        let entry = entries.find(
          (item) =>
            item.lessonId.toString() === filter.lessonId?.toString() &&
            item.courseId.toString() === filter.courseId?.toString(),
        );
        if (
          entry &&
          typeof filter.completedAt === 'object' &&
          filter.completedAt &&
          '$exists' in filter.completedAt &&
          (filter.completedAt as { $exists: boolean }).$exists === false &&
          entry.completedAt
        )
          return { modifiedCount: 0 };
        if (entry && typeof filter.completed === 'boolean') {
          if (entry.completed !== filter.completed) return { modifiedCount: 0 };
        }
        if (!entry && options?.upsert) {
          const now = new Date();
          entry = {
            userId,
            courseId,
            lessonId: filter.lessonId as Types.ObjectId,
            watchedSeconds: 0,
            completed: false,
            createdAt: now,
            updatedAt: now,
          };
          entries.push(entry);
        }
        if (!entry) return { modifiedCount: 0 };
        if (update.$set) Object.assign(entry, update.$set);
        if (update.$max?.watchedSeconds !== undefined)
          entry.watchedSeconds = Math.max(
            entry.watchedSeconds,
            update.$max.watchedSeconds as number,
          );
        if (update.$unset?.completedAt !== undefined)
          entry.completedAt = undefined;
        entry.updatedAt = new Date();
        return { modifiedCount: 1 };
      },
    );
    courseProgress.updateOne.mockImplementation(
      async (
        _filter: unknown,
        update: Record<string, Record<string, unknown>>,
      ) => {
        if (session && update.$set?.completedAt)
          session.completedAt = update.$set.completedAt as Date;
        if (session && update.$unset?.completedAt !== undefined)
          session.completedAt = undefined;
        return { modifiedCount: 1 };
      },
    );
    lessonProgress.deleteMany.mockResolvedValue({ deletedCount: 1 });
    courseProgress.updateMany.mockResolvedValue({ modifiedCount: 1 });
  });

  it('returns NOT_STARTED and zero percent before the first activity', async () => {
    await expect(
      service.getCourseProgress(courseId.toString(), student),
    ).resolves.toMatchObject({
      status: 'NOT_STARTED',
      progressPercentage: 0,
      completedLessonsCount: 0,
      totalLessons: 2,
      currentLessonId: null,
    });
  });

  it.each(['hidden', 'pending_review'])(
    'keeps progress available for an enrolled learner while the course is %s',
    async (status) => {
      courses.findOne.mockResolvedValue({ ...course, status });

      await expect(
        service.getCourseProgress(courseId.toString(), student),
      ).resolves.toMatchObject({ totalLessons: 2 });
      expect(courses.findOne).toHaveBeenCalledWith({
        _id: courseId.toString(),
        accessRevoked: { $ne: true },
      });
    },
  );

  it('treats a revoked course as not found', async () => {
    courses.findOne.mockResolvedValue(null);

    await expect(
      service.getCourseProgress(courseId.toString(), student),
    ).rejects.toMatchObject({ code: 'COURSE_NOT_FOUND' });
  });

  it('creates a course session when the first lesson is opened', async () => {
    const result = await service.updateCurrentLesson(
      courseId.toString(),
      lessonIds[0].toString(),
      student,
    );

    expect(result).toMatchObject({
      status: 'IN_PROGRESS',
      currentLessonId: lessonIds[0].toString(),
    });
    expect(result.startedAt).toBeInstanceOf(Date);
    expect(result.lastAccessedAt).toBeInstanceOf(Date);
  });

  it('marks lessons idempotently and completes the course at 2/2', async () => {
    const first = await service.setLessonCompletion(
      courseId.toString(),
      lessonIds[0].toString(),
      student,
      true,
    );
    const duplicate = await service.setLessonCompletion(
      courseId.toString(),
      lessonIds[0].toString(),
      student,
      true,
    );
    expect(certificates.issueIfEligible).not.toHaveBeenCalled();
    const completed = await service.setLessonCompletion(
      courseId.toString(),
      lessonIds[1].toString(),
      student,
      true,
    );

    expect(first.progressPercentage).toBe(50);
    expect(duplicate.completedLessonsCount).toBe(1);
    expect(entries).toHaveLength(2);
    expect(completed).toMatchObject({
      status: 'COMPLETED',
      progressPercentage: 100,
      completedLessonsCount: 2,
    });
    expect(completed.completedAt).toBeInstanceOf(Date);
    expect(certificates.issueIfEligible).toHaveBeenCalledTimes(1);
    expect(certificates.issueIfEligible).toHaveBeenCalledWith(
      student.id,
      courseId.toString(),
    );
  });

  it('returns a completed course to IN_PROGRESS when a lesson is unmarked', async () => {
    await service.setLessonCompletion(
      courseId.toString(),
      lessonIds[0].toString(),
      student,
      true,
    );
    await service.setLessonCompletion(
      courseId.toString(),
      lessonIds[1].toString(),
      student,
      true,
    );

    const result = await service.setLessonCompletion(
      courseId.toString(),
      lessonIds[0].toString(),
      student,
      false,
    );

    expect(result).toMatchObject({
      status: 'IN_PROGRESS',
      progressPercentage: 50,
      completedAt: null,
    });
    expect(certificates.issueIfEligible).toHaveBeenCalledTimes(1);
  });

  it('auto-completes a lesson at 80% watched', async () => {
    const result = await service.updateWatchTime(
      courseId.toString(),
      lessonIds[0].toString(),
      student,
      80,
    );

    expect(result).toMatchObject({
      status: 'IN_PROGRESS',
      completedLessonsCount: 1,
      progressPercentage: 50,
    });
    expect(entries[0]).toMatchObject({ watchedSeconds: 80, completed: true });
    const upsert = lessonProgress.updateOne.mock.calls[0][1];
    expect(upsert.$set.completed).toBe(true);
    expect(upsert.$setOnInsert).toBeUndefined();
    expect(certificates.issueIfEligible).not.toHaveBeenCalled();
    await expect(
      service.updateWatchTime(
        courseId.toString(),
        lessonIds[1].toString(),
        student,
        80,
      ),
    ).resolves.toMatchObject({ status: 'COMPLETED' });
    expect(certificates.issueIfEligible).toHaveBeenCalledWith(
      student.id,
      courseId.toString(),
    );
  });

  it('uses the reported video duration when it differs from the lesson duration', async () => {
    const recordWatchTime = (seconds: number) =>
      service.updateWatchTime(
        courseId.toString(),
        lessonIds[0].toString(),
        student,
        seconds,
        50,
      );

    expect(await recordWatchTime(39)).toMatchObject({
      completedLessonsCount: 0,
    });
    expect(await recordWatchTime(40)).toMatchObject({
      completedLessonsCount: 1,
    });
  });

  it('retries a concurrent first progress write after a duplicate-key race', async () => {
    lessonProgress.updateOne.mockImplementationOnce(async () => {
      const now = new Date();
      entries.push({
        userId,
        courseId,
        lessonId: lessonIds[0],
        watchedSeconds: 0,
        completed: false,
        createdAt: now,
        updatedAt: now,
      });
      throw { code: 11000 };
    });

    const result = await service.setLessonCompletion(
      courseId.toString(),
      lessonIds[0].toString(),
      student,
      true,
    );

    expect(result.completedLessonsCount).toBe(1);
    expect(lessonProgress.updateOne.mock.calls[0][2]).toEqual({
      upsert: true,
    });
    expect(lessonProgress.updateOne.mock.calls[1][2]).toBeUndefined();
  });

  it('rejects lessons outside the course and students without enrolment', async () => {
    await expect(
      service.updateCurrentLesson(
        courseId.toString(),
        new Types.ObjectId().toString(),
        student,
      ),
    ).rejects.toBeInstanceOf(LessonNotFoundException);

    enrolled = false;
    await expect(
      service.getCourseProgress(courseId.toString(), student),
    ).rejects.toBeInstanceOf(CourseAccessDeniedException);
  });

  it.each(['student', 'tutor', 'admin'] as const)(
    'lets an enrolled %s update only their own learning progress',
    async (role) => {
      const learner = { ...student, role };
      const result = await service.updateWatchTime(
        courseId.toString(),
        lessonIds[0].toString(),
        learner,
        80,
      );

      expect(result.completedLessonsCount).toBe(1);
      expect(enrolments.exists).toHaveBeenCalledWith({
        userId: learner.id,
        courseId,
      });
      expect(lessonProgress.updateOne.mock.calls[0][0]).toEqual({
        userId,
        courseId,
        lessonId: lessonIds[0],
      });
    },
  );

  it('does not write progress during tutor preview without enrolment', async () => {
    enrolled = false;
    await expect(
      service.updateCurrentLesson(
        courseId.toString(),
        lessonIds[0].toString(),
        { ...student, role: 'tutor' },
      ),
    ).rejects.toBeInstanceOf(CourseAccessDeniedException);
    expect(lessonProgress.updateOne).not.toHaveBeenCalled();
    expect(courseProgress.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('cleans removed lessons and repairs current lesson references', async () => {
    await service.handleCurriculumChange(
      courseId.toString(),
      [lessonIds[1].toString()],
      [lessonIds[0].toString()],
    );

    expect(lessonProgress.deleteMany).toHaveBeenCalledWith({
      courseId,
      lessonId: { $in: [lessonIds[0]] },
    });
    expect(courseProgress.updateMany).toHaveBeenCalledTimes(2);
    expect(courseProgress.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ courseId }),
      { $set: { currentLessonId: lessonIds[1] } },
    );
  });

  it('lists only accessible courses with canonical statuses, current lesson titles and activity order', async () => {
    const pendingId = new Types.ObjectId();
    const completedId = new Types.ObjectId();
    enrolments.find.mockReturnValue({
      populate: jest.fn().mockReturnThis(),
      sort: jest.fn().mockResolvedValue([
        { courseId: course, source: 'free', createdAt: new Date('2026-10-01') },
        {
          courseId: { ...course, _id: pendingId },
          source: 'free',
          createdAt: new Date('2026-10-17'),
        },
        {
          courseId: { ...course, _id: completedId },
          source: 'paid',
          createdAt: new Date('2026-10-02'),
        },
        { courseId: null, source: 'free', createdAt: new Date('2026-10-18') },
      ]),
    });
    lessonProgress.find.mockResolvedValue(
      lessonIds.map((lessonId) => ({
        userId,
        courseId: completedId,
        lessonId,
        completed: true,
        completedAt: new Date('2026-10-16'),
      })),
    );
    courseProgress.find.mockResolvedValue([
      {
        courseId,
        currentLessonId: lessonIds[1],
        startedAt: new Date('2026-10-01'),
        lastAccessedAt: new Date('2026-10-18'),
      },
      {
        courseId: completedId,
        currentLessonId: lessonIds[1],
        startedAt: new Date('2026-10-02'),
        lastAccessedAt: new Date('2026-10-16'),
      },
    ]);
    const result = await service.listMyLearningProgress(student);
    expect(result.map((item) => item.courseId)).toEqual([
      courseId.toString(),
      pendingId.toString(),
      completedId.toString(),
    ]);
    expect(result.map((item) => item.status)).toEqual([
      'IN_PROGRESS',
      'NOT_STARTED',
      'COMPLETED',
    ]);
    expect(result[0]).toMatchObject({
      currentLessonId: lessonIds[1].toString(),
      currentLessonTitle: 'Lesson 2',
    });
    expect(result[2]).toMatchObject({
      progressPercentage: 100,
      completedLessonsCount: 2,
    });
  });

  it('breaks equal activity timestamps by course ID and handles no courses or lessons', async () => {
    const firstId = new Types.ObjectId('000000000000000000000001');
    const secondId = new Types.ObjectId('000000000000000000000002');
    const query = { populate: jest.fn().mockReturnThis(), sort: jest.fn() };
    enrolments.find.mockReturnValue(query);
    lessonProgress.find.mockResolvedValue([]);
    courseProgress.find.mockResolvedValue([]);
    query.sort.mockResolvedValueOnce([]);
    await expect(service.listMyLearningProgress(student)).resolves.toEqual([]);
    query.sort.mockResolvedValueOnce(
      [firstId, secondId].map((_id) => ({
        courseId: { ...course, _id, modules: [] },
        source: 'free',
        createdAt: new Date('2026-10-17'),
      })),
    );
    const result = await service.listMyLearningProgress(student);
    expect(result.map((item) => item.courseId)).toEqual([
      secondId.toString(),
      firstId.toString(),
    ]);
    expect(result[0]).toMatchObject({
      currentLessonId: null,
      currentLessonTitle: null,
      totalLessons: 0,
    });
  });

  it.each(['student', 'tutor', 'admin'] as const)(
    'returns the %s own compact My Learning projection without N+1 queries',
    async (role) => {
      const learner = { ...student, id: new Types.ObjectId().toString(), role };
      const enrolmentQuery = {
        populate: jest.fn().mockReturnThis(),
        sort: jest.fn().mockResolvedValue([
          {
            _id: new Types.ObjectId(),
            courseId: course,
            source: 'free',
            createdAt: new Date('2026-09-19T00:00:00.000Z'),
          },
        ]),
      };
      enrolments.find.mockReturnValue(enrolmentQuery);
      lessonProgress.find.mockResolvedValue([]);
      courseProgress.find.mockResolvedValue([]);

      await expect(service.listMyLearningProgress(learner)).resolves.toEqual([
        expect.objectContaining({
          courseId: courseId.toString(),
          title: 'Course',
          thumbnail: null,
          status: 'NOT_STARTED',
          progressPercentage: 0,
        }),
      ]);
      expect(courses.findOne).not.toHaveBeenCalled();
      expect(enrolments.find).toHaveBeenCalledWith({ userId: learner.id });
      expect(lessonProgress.find).toHaveBeenCalledWith({ userId: learner.id });
      expect(courseProgress.find).toHaveBeenCalledWith({ userId: learner.id });
      expect(enrolmentQuery.populate).toHaveBeenCalledWith({
        path: 'courseId',
        match: { accessRevoked: { $ne: true } },
      });
    },
  );
});
