import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthUser, assertOwner } from '../common';
import {
  CourseAccessDeniedException,
  CourseNotFoundException,
  LessonNotFoundException,
} from '../common/exceptions';
import { NotificationsService } from '../notifications/notifications.service';
import { Course, LessonProgress, NotificationType, Tag } from '../schemas';
import { ObjectStorageService } from '../storage/object-storage.service';
import { CourseDto } from './dto/course.dto';
import { ProgressDto } from './dto/progress.dto';
import { CompleteUploadDto, PartNumbersDto, UploadDto } from './dto/upload.dto';
import { summarizeLessonProgress } from './learning-progress';
import { LearningProgressService } from './learning-progress.service';
import { CoursePaymentService } from './services/course-payment.service';
import { CourseUploadService } from './services/course-upload.service';
import { EnrolmentService } from './services/enrolment.service';

@Injectable()
export class LearningService {
  private readonly logger = new Logger(LearningService.name);
  constructor(
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(LessonProgress.name)
    private readonly progress: Model<LessonProgress>,
    private readonly storage: ObjectStorageService,
    private readonly notifications: NotificationsService,
    private readonly progressTracking: LearningProgressService,
    private readonly courseUploads: CourseUploadService,
    private readonly courseEnrolments: EnrolmentService,
    private readonly coursePayments: CoursePaymentService,
  ) {}

  private async validTags(tagIds: string[]) {
    const count = await this.tags.countDocuments({
      _id: { $in: tagIds },
      active: true,
    });
    if (!tagIds.length || count !== tagIds.length)
      throw new BadRequestException('Choose one or more active tags.');
  }

  async list(query: { tag?: string; q?: string }) {
    const filter: Record<string, unknown> = { status: 'published' };
    if (query.tag) filter.tagIds = query.tag;
    if (query.q) filter.$text = { $search: query.q };
    return this.courses
      .find(filter)
      .populate('tutorId', 'displayName')
      .populate('tagIds', 'name slug')
      .sort({ createdAt: -1 });
  }

  async detail(id: string) {
    const course = await this.courses
      .findOne({ _id: id, status: 'published' })
      .populate('tutorId', 'displayName')
      .populate('tagIds', 'name slug description');
    if (!course) throw new CourseNotFoundException(id);
    return course;
  }

  async mine(user: AuthUser) {
    return this.courses
      .find({ tutorId: user.id })
      .populate('tagIds', 'name slug')
      .sort({ updatedAt: -1 });
  }

  async create(user: AuthUser, dto: CourseDto) {
    await this.validTags(dto.tagIds);
    const modules = (dto.modules || []).map((module) => ({
      title: module.title,
      lessons: module.lessons.map((lesson) => ({
        title: lesson.title,
        description: lesson.description,
        transcript: lesson.transcript,
        durationSeconds: lesson.durationSeconds,
      })),
    }));
    return this.courses.create({
      ...dto,
      tutorId: user.id,
      currency: 'USD',
      modules,
    });
  }

  async update(id: string, user: AuthUser, dto: CourseDto) {
    const course = await this.courses.findById(id);
    if (!course) throw new CourseNotFoundException(id);
    assertOwner(course.tutorId, user);
    await this.validTags(dto.tagIds);
    const storedPaths = new Map(
      course.modules
        .flatMap((module) => module.lessons)
        .map((lesson) => [lesson._id?.toString(), lesson.storagePath] as const),
    );
    const storedModuleIds = new Set(
      course.modules.map((module) => module._id?.toString()).filter(Boolean),
    );
    const modules = (dto.modules || []).map(({ _id: moduleId, ...module }) => ({
      ...module,
      ...(moduleId && storedModuleIds.has(moduleId) ? { _id: moduleId } : {}),
      lessons: module.lessons.map(({ _id: lessonId, ...lesson }) => ({
        ...lesson,
        ...(lessonId && storedPaths.has(lessonId) ? { _id: lessonId } : {}),
        storagePath: lessonId ? storedPaths.get(lessonId) || '' : '',
      })),
    }));
    const retainedLessonIds = new Set(
      modules.flatMap((module) =>
        module.lessons.flatMap((lesson) => (lesson._id ? [lesson._id] : [])),
      ),
    );
    const removedLessons = [...storedPaths.entries()].filter(
      ([lessonId]) => lessonId && !retainedLessonIds.has(lessonId),
    );
    const removedLessonIds = removedLessons
      .map(([lessonId]) => lessonId)
      .filter((lessonId): lessonId is string => Boolean(lessonId));
    const wasPublished = course.status === 'published';
    const wasPendingReview = course.status === 'pending_review';
    Object.assign(course, dto, { modules, currency: 'USD' });
    const meaningfulUpdate = course.isModified();
    if (wasPublished && meaningfulUpdate) {
      course.status = 'pending_review';
      course.submittedAt = new Date();
      course.reviewNote = '';
      course.reviewedAt = undefined;
      course.reviewedBy = undefined;
    }
    const saved = await course.save();
    const savedLessonIds = saved.modules
      .flatMap((module) => module.lessons)
      .flatMap((lesson) => (lesson._id ? [lesson._id.toString()] : []));
    const lessonStructureChanged =
      savedLessonIds.length !== storedPaths.size ||
      savedLessonIds.some((lessonId) => !storedPaths.has(lessonId));
    if (lessonStructureChanged)
      await this.progressTracking.handleCurriculumChange(
        saved._id.toString(),
        savedLessonIds,
        removedLessonIds,
      );
    if (removedLessons.length) {
      const cleanup = await Promise.allSettled(
        removedLessons.flatMap(([, path]) =>
          path ? [this.storage.delete(path)] : [],
        ),
      );
      if (cleanup.some((result) => result.status === 'rejected'))
        this.logger.warn(
          `media.cleanup.incomplete courseId=${course._id.toString()}`,
        );
    }
    if (wasPublished && meaningfulUpdate) {
      await this.notifyAdminsOfCourseReview(
        id,
        user.id,
        saved.submittedAt,
        'Course changes are waiting for review',
      );
    } else if (wasPendingReview) {
      await this.notifyAdminsOfCourseReview(
        id,
        user.id,
        saved.submittedAt,
        'A course is waiting for review',
      );
    }
    return saved;
  }

  async publish(id: string, user: AuthUser) {
    const course = await this.courses.findById(id);
    if (!course) throw new CourseNotFoundException(id);
    assertOwner(course.tutorId, user);
    if (!course.modules.some((module) => module.lessons.length))
      throw new BadRequestException(
        'Add at least one lesson before publishing.',
      );
    if (course.status === 'published') return course;
    if (course.status === 'pending_review') {
      await this.notifyAdminsOfCourseReview(
        id,
        user.id,
        course.submittedAt,
        'A course is waiting for review',
      );
      return course;
    }
    course.status = 'pending_review';
    course.submittedAt = new Date();
    course.reviewNote = '';
    course.reviewedAt = undefined;
    course.reviewedBy = undefined;
    const saved = await course.save();
    await this.notifyAdminsOfCourseReview(
      id,
      user.id,
      saved.submittedAt,
      'A course is waiting for review',
    );
    return saved;
  }

  private async notifyAdminsOfCourseReview(
    courseId: string,
    tutorId: string,
    submittedAt: Date | undefined,
    title: string,
  ) {
    const adminIds = await this.notifications.activeAdminIds();
    const submission = submittedAt?.toISOString() || 'pending';
    await this.notifications.createManyNotifications(
      adminIds.map((recipientId) => ({
        recipientId,
        actorId: tutorId,
        type: NotificationType.COURSE_REVIEW_PENDING,
        title,
        entityType: 'course' as const,
        entityId: courseId,
        dedupeKey: `course-review-pending:${courseId}:${submission}`,
      })),
    );
  }

  async hasCourseAccess(
    course: Course & { _id: Types.ObjectId },
    user: AuthUser,
  ) {
    return this.courseEnrolments.hasCourseAccess(course, user);
  }

  async learningCourse(id: string, user: AuthUser) {
    const course = await this.courses
      .findById(id)
      .populate('tagIds', 'name slug');
    if (
      !course ||
      (course.status !== 'published' && course.tutorId.toString() !== user.id)
    )
      throw new CourseNotFoundException(id);
    if (!(await this.hasCourseAccess(course, user)))
      throw new CourseAccessDeniedException(id);
    const preview =
      user.role === 'tutor' && course.tutorId.toString() === user.id;
    const progress = preview
      ? []
      : await this.progress.find({ userId: user.id, courseId: id });
    const lessonIds = course.modules
      .flatMap((module) => module.lessons)
      .flatMap((lesson) => (lesson._id ? [lesson._id.toString()] : []));
    return {
      course,
      preview,
      progress: summarizeLessonProgress(lessonIds, progress).currentEntries,
    };
  }

  async listEnrolments(user: AuthUser) {
    return this.courseEnrolments.listEnrolments(user);
  }

  async enrolFree(id: string, user: AuthUser) {
    return this.courseEnrolments.enrolFree(id, user);
  }

  async updateProgress(
    courseId: string,
    lessonId: string,
    user: AuthUser,
    dto: ProgressDto,
  ) {
    return this.progressTracking.updateWatchTime(
      courseId,
      lessonId,
      user,
      dto.watchedSeconds,
    );
  }

  async createUpload(
    courseId: string,
    lessonId: string,
    user: AuthUser,
    dto: UploadDto,
  ) {
    return this.courseUploads.createUpload(courseId, lessonId, user, dto);
  }

  async uploadPartUrls(
    courseId: string,
    lessonId: string,
    uploadId: string,
    user: AuthUser,
    dto: PartNumbersDto,
  ) {
    return this.courseUploads.uploadPartUrls(
      courseId,
      lessonId,
      uploadId,
      user,
      dto,
    );
  }

  async completeUpload(
    courseId: string,
    lessonId: string,
    uploadId: string,
    user: AuthUser,
    dto: CompleteUploadDto,
  ) {
    return this.courseUploads.completeUpload(
      courseId,
      lessonId,
      uploadId,
      user,
      dto,
    );
  }

  async abortUpload(
    courseId: string,
    lessonId: string,
    uploadId: string,
    user: AuthUser,
  ) {
    return this.courseUploads.abortUpload(courseId, lessonId, uploadId, user);
  }

  async removeVideo(courseId: string, lessonId: string, user: AuthUser) {
    return this.courseUploads.removeVideo(courseId, lessonId, user);
  }

  async videoUrl(courseId: string, lessonId: string, user: AuthUser) {
    const course = await this.courses.findById(courseId);
    if (!course || !(await this.hasCourseAccess(course, user)))
      throw new LessonNotFoundException(lessonId);
    const lesson = course.modules
      .flatMap((module) => module.lessons)
      .find((item) => item._id?.toString() === lessonId);
    if (!lesson?.storagePath)
      throw new NotFoundException('This lesson has no uploaded video yet.');
    const signed = await this.storage.signedGet(lesson.storagePath);
    return { videoUrl: signed.url, expiresAt: signed.expiresAt };
  }

  async checkout(courseId: string, user: AuthUser) {
    return this.coursePayments.checkout(courseId, user);
  }

  async paymentStatus(sessionId: string, user: AuthUser) {
    return this.coursePayments.paymentStatus(sessionId, user);
  }

  async fulfilStripeWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ) {
    return this.coursePayments.fulfilStripeWebhook(rawBody, signature);
  }
}
