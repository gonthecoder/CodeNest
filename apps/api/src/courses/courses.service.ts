import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectConnection } from '@nestjs/mongoose';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Connection, Model, Types } from 'mongoose';
import Stripe from 'stripe';
import { assertOwner, AuthUser } from '../common';
import {
  Course,
  DIFFICULTIES,
  Enrolment,
  LessonProgress,
  Level,
  Payment,
  NotificationType,
  Tag,
} from '../schemas';
import { NotificationsService } from '../notifications/notifications.service';
import { ObjectStorageService } from '../storage/object-storage.service';
import { summarizeLessonProgress } from './learning-progress';
import { LearningProgressService } from './learning-progress.service';
import {
  CourseAccessDeniedException,
  CourseNotFoundException,
  LessonNotFoundException,
  PaymentAmountMismatchException,
  PaymentCurrencyMismatchException,
  PaymentMetadataMismatchException,
  PaymentNotCompletedException,
  PaymentNotFoundException,
  StripeSignatureVerificationException,
  StripeUnavailableException,
} from '../common/exceptions';

export class LessonDto {
  @IsOptional() @IsMongoId() _id?: string;
  @IsString() @Length(1, 160) title!: string;
  @IsOptional() @IsString() @Length(0, 2000) description?: string;
  @IsOptional() @IsString() @Length(0, 30_000) transcript?: string;
  @IsOptional() @IsInt() @Min(0) @Max(24 * 60 * 60) durationSeconds?: number;
}
export class CourseModuleDto {
  @IsOptional() @IsMongoId() _id?: string;
  @IsString() @Length(1, 160) title!: string;
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LessonDto)
  lessons!: LessonDto[];
}
export class CourseDto {
  @IsString() @Length(3, 160) title!: string;
  @IsString() @Length(10, 500) summary!: string;
  @IsString() @Length(20, 10000) description!: string;
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsMongoId({ each: true })
  tagIds!: string[];
  @IsIn(DIFFICULTIES) difficulty!: Level;
  @IsInt() @Min(0) @Max(999999) priceCents!: number;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CourseModuleDto)
  modules?: CourseModuleDto[];
}
export class ProgressDto {
  @IsInt() @Min(0) watchedSeconds!: number;
}
export class ListCoursesQueryDto {
  @IsOptional() @IsMongoId() tag?: string;
  @IsOptional() @IsString() @MaxLength(160) q?: string;
}
export class UploadDto {
  @IsString() @Length(1, 120) fileName!: string;
  @IsIn(['video/mp4', 'video/webm']) contentType!: 'video/mp4' | 'video/webm';
  @IsInt() @Min(1) @Max(200 * 1024 * 1024) sizeBytes!: number;
}
export class PartNumbersDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(10_000, { each: true })
  partNumbers!: number[];
}
export class CompletedPartDto {
  @IsInt() @Min(1) @Max(10_000) partNumber!: number;
  @IsString() @Length(1, 200) etag!: string;
}
export class CompleteUploadDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CompletedPartDto)
  parts!: CompletedPartDto[];
}

@Injectable()
export class LearningService {
  private readonly logger = new Logger(LearningService.name);
  constructor(
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    @InjectModel(LessonProgress.name)
    private readonly progress: Model<LessonProgress>,
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    @InjectConnection() private readonly connection: Connection,
    private readonly storage: ObjectStorageService,
    private readonly notifications: NotificationsService,
    private readonly progressTracking: LearningProgressService,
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
    if (course.tutorId.toString() === user.id) return true;
    return Boolean(
      await this.enrolments.exists({ userId: user.id, courseId: course._id }),
    );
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
    const [items, progress] = await Promise.all([
      this.enrolments
        .find({ userId: user.id })
        .populate({
          path: 'courseId',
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
    if (course.priceCents !== 0)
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
    if (enrolment.upsertedCount === 1)
      await this.notifyTutorOfEnrolment(
        courseId.toString(),
        course.tutorId.toString(),
        user.id,
        'free',
      );
    return { message: 'You are enrolled in this free course.' };
  }

  private notifyTutorOfEnrolment(
    courseId: string,
    tutorId: string,
    learnerId: string,
    source: 'free' | 'paid',
  ) {
    return this.notifications.createNotification({
      recipientId: tutorId,
      actorId: learnerId,
      type: NotificationType.COURSE_ENROLLED,
      title: 'A learner enrolled in your course',
      entityType: 'course',
      entityId: courseId,
      metadata: { source },
      dedupeKey: `course-enrolled:${courseId}:${learnerId}`,
    });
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

  private async ownedLesson(
    courseId: string,
    lessonId: string,
    user: AuthUser,
  ) {
    const course = await this.courses.findById(courseId);
    if (!course) throw new CourseNotFoundException(courseId);
    assertOwner(course.tutorId, user);
    const lesson = course.modules
      .flatMap((module) => module.lessons)
      .find((item) => item._id?.toString() === lessonId);
    if (!lesson) throw new LessonNotFoundException(lessonId);
    return { course, lesson };
  }

  async createUpload(
    courseId: string,
    lessonId: string,
    user: AuthUser,
    dto: UploadDto,
  ) {
    await this.ownedLesson(courseId, lessonId, user);
    const extension = dto.contentType === 'video/mp4' ? 'mp4' : 'webm';
    const objectPath = `courses/${courseId}/lessons/${lessonId}/${Date.now()}-${randomSafeName(dto.fileName)}.${extension}`;
    return this.storage.createVideoUpload({
      ownerId: user.id,
      courseId,
      lessonId,
      objectPath,
      contentType: dto.contentType,
      sizeBytes: dto.sizeBytes,
    });
  }

  async uploadPartUrls(
    courseId: string,
    lessonId: string,
    uploadId: string,
    user: AuthUser,
    dto: PartNumbersDto,
  ) {
    await this.ownedLesson(courseId, lessonId, user);
    if (
      !dto.partNumbers.length ||
      new Set(dto.partNumbers).size !== dto.partNumbers.length
    )
      throw new BadRequestException(
        'Choose one or more distinct upload parts.',
      );
    return this.storage.signedPartUrls(
      uploadId,
      user.id,
      courseId,
      lessonId,
      dto.partNumbers,
    );
  }

  async completeUpload(
    courseId: string,
    lessonId: string,
    uploadId: string,
    user: AuthUser,
    dto: CompleteUploadDto,
  ) {
    const { course, lesson } = await this.ownedLesson(courseId, lessonId, user);
    if (
      !dto.parts.length ||
      new Set(dto.parts.map((part) => part.partNumber)).size !==
        dto.parts.length
    )
      throw new BadRequestException('Every uploaded part must be listed once.');
    const completed = await this.storage.completeVideoUpload(
      uploadId,
      user.id,
      courseId,
      lessonId,
      dto.parts,
    );
    const previousPath = lesson.storagePath;
    lesson.storagePath = completed.objectPath;
    try {
      await course.save();
    } catch (error) {
      lesson.storagePath = previousPath;
      await this.storage
        .delete(completed.objectPath)
        .catch(() =>
          this.logger.warn(
            `media.cleanup.incomplete courseId=${courseId} objectPath=${completed.objectPath}`,
          ),
        );
      throw error;
    }
    if (previousPath && previousPath !== completed.objectPath)
      this.storage
        .delete(previousPath)
        .catch(() =>
          this.logger.warn(
            `media.cleanup.incomplete courseId=${courseId} objectPath=${previousPath}`,
          ),
        );
    return {
      message: 'Video upload completed.',
      objectPath: completed.objectPath,
    };
  }

  async abortUpload(
    courseId: string,
    lessonId: string,
    uploadId: string,
    user: AuthUser,
  ) {
    await this.ownedLesson(courseId, lessonId, user);
    return this.storage.abortVideoUpload(uploadId, user.id, courseId, lessonId);
  }

  async removeVideo(courseId: string, lessonId: string, user: AuthUser) {
    const { lesson } = await this.ownedLesson(courseId, lessonId, user);
    const previousPath = lesson.storagePath;
    if (!previousPath) return { message: 'Lesson video removed.' };

    // Detach the video before deleting its object, as with avatar removal.
    // Match the stored path so a concurrent replacement is not detached.
    const detached = await this.courses.updateOne(
      {
        _id: courseId,
        modules: {
          $elemMatch: {
            lessons: {
              $elemMatch: { _id: lesson._id, storagePath: previousPath },
            },
          },
        },
      },
      { $set: { 'modules.$[].lessons.$[lesson].storagePath': '' } },
      {
        arrayFilters: [
          { 'lesson._id': lesson._id, 'lesson.storagePath': previousPath },
        ],
      },
    );
    if (!detached.modifiedCount)
      throw new ConflictException(
        'The lesson video changed. Refresh the course and try again.',
      );
    try {
      await this.storage.delete(previousPath);
    } catch (error) {
      // Keep the object reachable for a retry instead of orphaning it in R2.
      // The conditional update must not overwrite a concurrent replacement.
      await this.courses
        .updateOne(
          { _id: courseId },
          {
            $set: { 'modules.$[].lessons.$[lesson].storagePath': previousPath },
          },
          {
            arrayFilters: [
              { 'lesson._id': lesson._id, 'lesson.storagePath': '' },
            ],
          },
        )
        .catch(() =>
          this.logger.warn(
            `media.cleanup.rollback_failed kind=video courseId=${courseId} lessonId=${lessonId}`,
          ),
        );
      throw error;
    }
    return { message: 'Lesson video removed.' };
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

  private stripe() {
    if (!process.env.STRIPE_SECRET_KEY) throw new StripeUnavailableException();
    return new Stripe(process.env.STRIPE_SECRET_KEY);
  }

  async checkout(courseId: string, user: AuthUser) {
    const course = await this.courses.findOne({
      _id: courseId,
      status: 'published',
    });
    if (!course) throw new CourseNotFoundException(courseId);
    if (course.priceCents <= 0)
      throw new BadRequestException('This course is free.');
    if (course.tutorId.toString() === user.id)
      throw new BadRequestException(
        'Tutors already have access to their own courses.',
      );
    if (await this.enrolments.exists({ userId: user.id, courseId }))
      return { message: 'You are already enrolled.' };
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe().checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [
          {
            price_data: {
              currency: course.currency.toLowerCase(),
              product_data: { name: course.title },
              unit_amount: course.priceCents,
            },
            quantity: 1,
          },
        ],
        success_url: `${process.env.WEB_ORIGIN || 'http://localhost:5173'}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.WEB_ORIGIN || 'http://localhost:5173'}/courses/${courseId}`,
        metadata: { courseId, userId: user.id },
      });
    } catch (error) {
      if (error instanceof StripeUnavailableException) throw error;
      throw new StripeUnavailableException(error);
    }
    await this.payments.updateOne(
      { sessionId: session.id },
      {
        $setOnInsert: {
          userId: new Types.ObjectId(user.id),
          courseId: course._id,
          sessionId: session.id,
          expectedAmount: course.priceCents,
          currency: course.currency,
          status: 'pending',
        },
      },
      { upsert: true },
    );
    return { checkoutUrl: session.url };
  }

  async paymentStatus(sessionId: string, user: AuthUser) {
    const payment = await this.payments.findOne({ sessionId, userId: user.id });
    if (!payment) throw new PaymentNotFoundException(sessionId);
    const enrolled = Boolean(
      await this.enrolments.exists({
        userId: user.id,
        courseId: payment.courseId,
      }),
    );
    return {
      status: payment.status,
      enrolled,
      courseId: payment.courseId.toString(),
    };
  }

  async fulfilStripeWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ) {
    if (!process.env.STRIPE_WEBHOOK_SECRET)
      throw new StripeUnavailableException();
    if (!rawBody || !signature)
      throw new StripeSignatureVerificationException();
    let event: Stripe.Event;
    try {
      event = this.stripe().webhooks.constructEvent(
        rawBody,
        signature,
        process.env.STRIPE_WEBHOOK_SECRET,
      );
    } catch (error) {
      throw new StripeSignatureVerificationException(error);
    }
    if (event.type === 'checkout.session.expired') {
      const checkout = event.data.object as Stripe.Checkout.Session;
      const payment = await this.payments.findOne({ sessionId: checkout.id });
      if (!payment) return { received: true };
      const updated = await this.payments.updateOne(
        { _id: payment._id, status: 'pending' },
        { $set: { status: 'failed', eventId: event.id } },
      );
      if (
        updated.modifiedCount === 1 ||
        (payment.status === 'failed' && payment.eventId === event.id)
      )
        await this.notifications.createNotification({
          recipientId: payment.userId.toString(),
          type: NotificationType.PAYMENT_FAILED,
          title: 'Your course checkout expired',
          entityType: 'course',
          entityId: payment.courseId.toString(),
          metadata: { sessionId: checkout.id },
          dedupeKey: `payment-failed:${event.id}`,
          allowSelf: true,
        });
      return { received: true };
    }
    if (event.type !== 'checkout.session.completed') return { received: true };
    const checkout = event.data.object as Stripe.Checkout.Session;
    let duplicate = false;
    let fulfilled:
      | {
          userId: string;
          courseId: string;
          sessionId: string;
          enrolmentCreated: boolean;
        }
      | undefined;
    await this.connection.transaction(async (session) => {
      const payment = await this.payments
        .findOne({ sessionId: checkout.id })
        .session(session);
      if (!payment) throw new PaymentNotFoundException(checkout.id);
      if (payment.status === 'paid' || payment.eventId === event.id) {
        duplicate = true;
        fulfilled = {
          userId: payment.userId.toString(),
          courseId: payment.courseId.toString(),
          sessionId: checkout.id,
          enrolmentCreated: false,
        };
        return;
      }
      if (checkout.payment_status !== 'paid')
        throw new PaymentNotCompletedException();
      if (checkout.amount_total !== payment.expectedAmount)
        throw new PaymentAmountMismatchException(
          payment.expectedAmount,
          checkout.amount_total,
        );
      if (checkout.currency?.toUpperCase() !== payment.currency)
        throw new PaymentCurrencyMismatchException(
          payment.currency,
          checkout.currency?.toUpperCase(),
        );
      if (
        checkout.metadata?.courseId !== payment.courseId.toString() ||
        checkout.metadata?.userId !== payment.userId.toString()
      )
        throw new PaymentMetadataMismatchException();
      const updated = await this.payments.updateOne(
        { _id: payment._id, status: 'pending' },
        { $set: { status: 'paid', eventId: event.id } },
        { session },
      );
      if (updated.modifiedCount !== 1) {
        duplicate = true;
        return;
      }
      const enrolment = await this.enrolments.updateOne(
        { userId: payment.userId, courseId: payment.courseId },
        {
          $setOnInsert: {
            userId: payment.userId,
            courseId: payment.courseId,
            source: 'paid',
          },
        },
        { upsert: true, session },
      );
      fulfilled = {
        userId: payment.userId.toString(),
        courseId: payment.courseId.toString(),
        sessionId: checkout.id,
        enrolmentCreated: enrolment.upsertedCount === 1,
      };
    });
    this.logger.log(
      `payment.webhook.fulfilled eventId=${event.id} sessionId=${checkout.id} duplicate=${duplicate}`,
    );
    if (fulfilled) {
      await this.notifications.createNotification({
        recipientId: fulfilled.userId,
        type: NotificationType.PAYMENT_SUCCESS,
        title: 'Payment confirmed — your course is ready',
        entityType: 'course',
        entityId: fulfilled.courseId,
        metadata: { sessionId: fulfilled.sessionId },
        dedupeKey: `payment-success:${event.id}`,
        allowSelf: true,
      });
      if (fulfilled.enrolmentCreated) {
        const course = await this.courses
          .findById(fulfilled.courseId)
          .select('tutorId')
          .lean<{ tutorId: Types.ObjectId } | null>();
        if (course)
          await this.notifyTutorOfEnrolment(
            fulfilled.courseId,
            course.tutorId.toString(),
            fulfilled.userId,
            'paid',
          );
      }
    }
    return duplicate ? { received: true, duplicate: true } : { received: true };
  }
}

const randomSafeName = (fileName: string) =>
  fileName.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48) || 'lesson';
