import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, UpdateQuery } from 'mongoose';
import { CertificateService } from '../../certificates/certificate.service';
import { AuthUser } from '../../common';
import {
  CourseAccessDeniedException,
  CourseNotFoundException,
  LessonNotFoundException,
} from '../../common/exceptions';
import { CourseProgress } from '../schemas/course-progress.schema';
import { Course } from '../schemas/course.schema';
import { Enrolment } from '../schemas/enrolment.schema';
import { LessonProgress } from '../schemas/lesson-progress.schema';
import {
  courseLessonIds,
  summarizeLessonProgress,
} from '../utils/learning-progress';

type CourseRecord = Course & { _id: Types.ObjectId };

type TimestampedLessonProgress = LessonProgress & {
  createdAt?: Date;
  updatedAt?: Date;
};

type TimestampedEnrolment = Enrolment & {
  _id: Types.ObjectId;
  createdAt?: Date;
};

type LessonProgressKey = {
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  lessonId: Types.ObjectId;
};

@Injectable()
export class LearningProgressService {
  private readonly logger = new Logger(LearningProgressService.name);

  constructor(
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    @InjectModel(LessonProgress.name)
    private readonly lessonProgress: Model<LessonProgress>,
    @InjectModel(CourseProgress.name)
    private readonly courseProgress: Model<CourseProgress>,
    private readonly certificates: CertificateService,
  ) {}

  private async accessibleCourse(courseId: string, user: AuthUser) {
    // Same rule as hasCourseAccess: enrolled learners keep access until an admin revokes it.
    const course = await this.courses.findOne({
      _id: courseId,
      accessRevoked: { $ne: true },
    });
    if (!course) throw new CourseNotFoundException(courseId);
    const enrolled = await this.enrolments.exists({
      userId: user.id,
      courseId: course._id,
    });
    if (!enrolled) throw new CourseAccessDeniedException(courseId);
    return course;
  }

  private requireLesson(course: Course, lessonId: string) {
    const lesson = course.modules
      .flatMap((module) => module.lessons)
      .find((item) => item._id?.toString() === lessonId);
    if (!lesson) throw new LessonNotFoundException(lessonId);
    return lesson;
  }

  private isDuplicateKey(error: unknown) {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    );
  }

  private async upsertLessonProgress(
    filter: LessonProgressKey,
    update: UpdateQuery<LessonProgress>,
  ) {
    try {
      return await this.lessonProgress.updateOne(filter, update, {
        upsert: true,
      });
    } catch (error) {
      if (!this.isDuplicateKey(error)) throw error;
      return this.lessonProgress.updateOne(filter, update);
    }
  }

  private response(
    course: CourseRecord,
    entries: TimestampedLessonProgress[],
    session?: CourseProgress | null,
  ) {
    const summary = summarizeLessonProgress(
      courseLessonIds(course),
      entries,
      session,
    );
    return {
      courseId: course._id.toString(),
      status: summary.status,
      progressPercentage: summary.progressPercent,
      completedLessons: summary.completedLessonEntries,
      currentLessonId: summary.currentLessonId,
      totalLessons: summary.lessonCount,
      completedLessonsCount: summary.completedLessons,
      lastAccessedAt: session?.lastAccessedAt || null,
      startedAt: session?.startedAt || null,
      completedAt: summary.completedAt || null,
    };
  }

  private async issueCertificate(userId: string, courseId: string) {
    try {
      await this.certificates.issueIfEligible(userId, courseId);
    } catch {
      // Saved learning progress is independent of the issuance retry from My Certificates.
      this.logger.warn(
        'Certificate issuance will be retried from My Certificates.',
      );
    }
  }

  private async touch(userId: string, courseId: string, lessonId: string) {
    const now = new Date();
    const filter = { userId, courseId };
    const update = {
      $set: {
        currentLessonId: new Types.ObjectId(lessonId),
        lastAccessedAt: now,
      },
      $setOnInsert: {
        userId: new Types.ObjectId(userId),
        courseId: new Types.ObjectId(courseId),
        startedAt: now,
      },
    };
    try {
      return await this.courseProgress.findOneAndUpdate(filter, update, {
        upsert: true,
        new: true,
      });
    } catch (error) {
      if (!this.isDuplicateKey(error)) throw error;
      return this.courseProgress.findOneAndUpdate(
        filter,
        {
          $set: update.$set,
        },
        { new: true },
      );
    }
  }

  async getCourseProgress(courseId: string, user: AuthUser) {
    const course = await this.accessibleCourse(courseId, user);
    const [entries, session] = await Promise.all([
      this.lessonProgress.find({ userId: user.id, courseId }),
      this.courseProgress.findOne({ userId: user.id, courseId }),
    ]);
    return this.response(
      course,
      entries as TimestampedLessonProgress[],
      session,
    );
  }

  async updateCurrentLesson(
    courseId: string,
    lessonId: string,
    user: AuthUser,
  ) {
    const course = await this.accessibleCourse(courseId, user);
    this.requireLesson(course, lessonId);
    const session = await this.touch(user.id, courseId, lessonId);
    const entries = await this.lessonProgress.find({
      userId: user.id,
      courseId,
    });
    return this.response(
      course,
      entries as TimestampedLessonProgress[],
      session,
    );
  }

  async setLessonCompletion(
    courseId: string,
    lessonId: string,
    user: AuthUser,
    completed: boolean,
  ) {
    const course = await this.accessibleCourse(courseId, user);
    this.requireLesson(course, lessonId);
    const filter = {
      userId: new Types.ObjectId(user.id),
      courseId: new Types.ObjectId(courseId),
      lessonId: new Types.ObjectId(lessonId),
    };
    if (completed) {
      await this.upsertLessonProgress(filter, {
        $set: { completed: true },
        $setOnInsert: { ...filter, watchedSeconds: 0 },
      });
      await this.lessonProgress.updateOne(
        { ...filter, completed: true, completedAt: { $exists: false } },
        { $set: { completedAt: new Date() } },
      );
    } else {
      await this.lessonProgress.updateOne(filter, {
        $set: { completed: false },
        $unset: { completedAt: '' },
      });
    }

    const session = await this.touch(user.id, courseId, lessonId);
    const entries = (await this.lessonProgress.find({
      userId: user.id,
      courseId,
    })) as TimestampedLessonProgress[];
    const summary = summarizeLessonProgress(
      courseLessonIds(course),
      entries,
      session,
    );
    if (!completed) {
      await this.courseProgress.updateOne(
        { userId: user.id, courseId },
        { $unset: { completedAt: '' } },
      );
      if (session) session.completedAt = undefined;
    } else if (summary.status === 'COMPLETED') {
      const completedAt = summary.completedAt || new Date();
      await this.courseProgress.updateOne(
        { userId: user.id, courseId, completedAt: { $exists: false } },
        { $set: { completedAt } },
      );
      if (session && !session.completedAt) session.completedAt = completedAt;
      await this.issueCertificate(user.id, courseId);
    }
    return this.response(course, entries, session);
  }

  async updateWatchTime(
    courseId: string,
    lessonId: string,
    user: AuthUser,
    watchedSecondsInput: number,
    videoDurationSeconds?: number,
  ) {
    const course = await this.accessibleCourse(courseId, user);
    const lesson = this.requireLesson(course, lessonId);
    const durationSeconds = videoDurationSeconds ?? lesson.durationSeconds;
    const watchedSeconds = Math.max(
      0,
      Math.min(
        Math.floor(watchedSecondsInput),
        durationSeconds || Math.floor(watchedSecondsInput),
      ),
    );
    const filter = {
      userId: new Types.ObjectId(user.id),
      courseId: new Types.ObjectId(courseId),
      lessonId: new Types.ObjectId(lessonId),
    };
    const autoComplete =
      durationSeconds > 0 && watchedSeconds / durationSeconds >= 0.8;
    const update = {
      $max: { watchedSeconds },
      $set: { ...filter, ...(autoComplete ? { completed: true } : {}) },
      ...(!autoComplete ? { $setOnInsert: { completed: false } } : {}),
    };
    await this.upsertLessonProgress(filter, update);
    if (autoComplete)
      await this.lessonProgress.updateOne(
        { ...filter, completed: true, completedAt: { $exists: false } },
        { $set: { completedAt: new Date() } },
      );

    const session = await this.touch(user.id, courseId, lessonId);
    const entries = (await this.lessonProgress.find({
      userId: user.id,
      courseId,
    })) as TimestampedLessonProgress[];
    const summary = summarizeLessonProgress(
      courseLessonIds(course),
      entries,
      session,
    );
    if (summary.status === 'COMPLETED') {
      const completedAt = summary.completedAt || new Date();
      await this.courseProgress.updateOne(
        { userId: user.id, courseId, completedAt: { $exists: false } },
        { $set: { completedAt } },
      );
      if (session && !session.completedAt) session.completedAt = completedAt;
      if (autoComplete) await this.issueCertificate(user.id, courseId);
    }
    return this.response(course, entries, session);
  }

  async listMyLearningProgress(user: AuthUser) {
    const [items, lessonEntries, sessions] = await Promise.all([
      this.enrolments
        .find({ userId: user.id })
        .populate({ path: 'courseId', match: { accessRevoked: { $ne: true } } })
        .sort({ createdAt: -1 }),
      this.lessonProgress.find({ userId: user.id }),
      this.courseProgress.find({ userId: user.id }),
    ]);
    const entriesByCourse = new Map<string, TimestampedLessonProgress[]>();
    for (const entry of lessonEntries as TimestampedLessonProgress[]) {
      const courseId = entry.courseId.toString();
      entriesByCourse.set(courseId, [
        ...(entriesByCourse.get(courseId) || []),
        entry,
      ]);
    }
    const sessionByCourse = new Map(
      sessions.map((session) => [session.courseId.toString(), session]),
    );
    return (items as unknown as TimestampedEnrolment[])
      .flatMap((item) => {
        const course = item.courseId as unknown as CourseRecord | null;
        if (!course?._id) return [];
        const courseId = course._id.toString();
        const progress = this.response(
          course,
          entriesByCourse.get(courseId) || [],
          sessionByCourse.get(courseId),
        );
        return [
          {
            ...progress,
            title: course.title,
            currentLessonTitle:
              course.modules
                .flatMap((module) => module.lessons)
                .find(
                  (lesson) =>
                    lesson._id?.toString() === progress.currentLessonId,
                )?.title || null,
            summary: course.summary,
            thumbnail: null,
            difficulty: course.difficulty,
            source: item.source,
            enrolledAt: item.createdAt || null,
          },
        ];
      })
      .sort(
        (left, right) =>
          new Date(right.lastAccessedAt || right.enrolledAt || 0).getTime() -
            new Date(left.lastAccessedAt || left.enrolledAt || 0).getTime() ||
          right.courseId.localeCompare(left.courseId),
      );
  }

  async handleCurriculumChange(
    courseId: string,
    currentLessonIds: string[],
    removedLessonIds: string[],
  ) {
    const courseObjectId = new Types.ObjectId(courseId);
    if (removedLessonIds.length)
      await this.lessonProgress.deleteMany({
        courseId: courseObjectId,
        lessonId: { $in: removedLessonIds.map((id) => new Types.ObjectId(id)) },
      });
    await this.courseProgress.updateMany(
      { courseId: courseObjectId },
      { $unset: { completedAt: '' } },
    );
    if (!removedLessonIds.length) return;
    const currentFallback = currentLessonIds[0];
    await this.courseProgress.updateMany(
      {
        courseId: courseObjectId,
        currentLessonId: {
          $in: removedLessonIds.map((id) => new Types.ObjectId(id)),
        },
      },
      currentFallback
        ? { $set: { currentLessonId: new Types.ObjectId(currentFallback) } }
        : { $unset: { currentLessonId: '' } },
    );
  }
}
