import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthUser } from '../../common';
import { CourseNotFoundException } from '../../common/exceptions';
import { NotificationsService } from '../../notifications/notifications.service';
import { NotificationType } from '../../notifications/types/notification.types';
import { Course } from '../schemas/course.schema';
import { Enrolment } from '../schemas/enrolment.schema';
import { LessonProgress } from '../schemas/lesson-progress.schema';
import { summarizeLessonProgress } from '../utils/learning-progress';
import { PUBLIC_COURSE_PROJECTION } from '../utils/public-course.projection';

@Injectable()
export class EnrolmentService {
  private readonly logger = new Logger(EnrolmentService.name);

  constructor(
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    @InjectModel(LessonProgress.name)
    private readonly progress: Model<LessonProgress>,
    private readonly notifications: NotificationsService,
  ) {}

  async hasCourseAccess(
    course: Course & { _id: Types.ObjectId },
    user: AuthUser,
  ) {
    if (course.tutorId.toString() === user.id) return true;
    if (course.accessRevoked) return false;
    return Boolean(
      await this.enrolments.exists({ userId: user.id, courseId: course._id }),
    );
  }

  async listEnrolments(user: AuthUser) {
    const [items, progress] = await Promise.all([
      this.enrolments
        .find({ userId: user.id })
        .populate({
          path: 'courseId',
          // A revoked course populates as null and is skipped below.
          match: { accessRevoked: { $ne: true } },
          select: PUBLIC_COURSE_PROJECTION,
          populate: [
            { path: 'tutorId', select: 'displayName' },
            { path: 'tagIds', select: 'name slug description' },
          ],
        })
        .sort({ createdAt: -1 }),
      this.progress.find({ userId: user.id }),
    ]);
    return items.flatMap((item) => {
      const course = item.courseId as unknown as Course & {
        _id: Types.ObjectId;
      };
      if (!course?._id) return [];
      const lessonIds = course.modules
        .flatMap((module) => module.lessons)
        .map((lesson) => lesson._id?.toString())
        .filter((lessonId): lessonId is string => Boolean(lessonId));
      const summary = summarizeLessonProgress(
        lessonIds,
        progress.filter(
          (entry) => entry.courseId.toString() === course._id.toString(),
        ),
      );
      return [
        {
          id: item._id.toString(),
          source: item.source,
          course,
          completedLessons: summary.completedLessons,
          lessonCount: summary.lessonCount,
          progressPercent: summary.progressPercent,
        },
      ];
    });
  }

  async enrolFree(id: string, user: AuthUser) {
    const course = await this.courses.findOne({ _id: id, status: 'published' });
    if (!course) throw new CourseNotFoundException(id);
    if (course.priceVnd !== 0)
      throw new BadRequestException('This course requires checkout.');
    if (course.tutorId.toString() === user.id)
      throw new BadRequestException(
        'Tutors already have access to their own courses.',
      );
    const userId = new Types.ObjectId(user.id);
    const courseId = course._id;
    const enrolment = await this.enrolments.updateOne(
      { userId, courseId },
      { $setOnInsert: { userId, courseId, source: 'free' } },
      { upsert: true },
    );
    if (enrolment.upsertedCount === 1) {
      try {
        await this.notifyTutorOfEnrolment(
          courseId.toString(),
          course.tutorId.toString(),
          user.id,
          'free',
        );
      } catch {
        this.logger.warn(
          'Free course enrolment saved, but notifying the tutor failed.',
        );
      }
    }
    return { message: 'You are enrolled in this free course.' };
  }

  notifyTutorOfEnrolment(
    courseId: string,
    tutorId: string,
    learnerId: string,
    source: 'free' | 'paid',
  ) {
    return this.notifications.createNotification({
      recipientId: tutorId,
      actorId: learnerId,
      type: NotificationType.COURSE_ENROLLED,
      title:
        source === 'paid'
          ? 'A learner purchased your course'
          : 'A learner enrolled in your course',
      entityType: 'course',
      entityId: courseId,
      metadata: { source },
      dedupeKey: `course-enrolled:${courseId}:${learnerId}`,
    });
  }
}
