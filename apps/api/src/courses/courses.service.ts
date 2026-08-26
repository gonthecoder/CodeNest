import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { IsArray, IsEnum, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Model, Types } from 'mongoose';
import Stripe from 'stripe';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';
import { assertOwnerOrAdmin, AuthUser } from '../common';
import { Course, DIFFICULTIES, Enrolment, LessonProgress, Level, Payment, Tag } from '../schemas';

export class CourseDto {
  @IsString() @Length(3, 160) title!: string;
  @IsString() @Length(10, 500) summary!: string;
  @IsString() @Length(20, 10000) description!: string;
  @IsArray() @IsString({ each: true }) tagIds!: string[];
  @IsEnum(DIFFICULTIES) difficulty!: Level;
  @IsInt() @Min(0) @Max(999999) priceCents!: number;
  @IsOptional() @IsArray() modules?: { title: string; lessons: { title: string; description?: string; transcript?: string; durationSeconds?: number; storagePath?: string }[] }[];
}
export class ProgressDto { @IsInt() @Min(0) watchedSeconds!: number; }
export class UploadDto { @IsString() @Length(1, 120) fileName!: string; @IsString() @IsEnum(['video/mp4', 'video/webm']) contentType!: 'video/mp4' | 'video/webm'; @IsInt() @Min(1) @Max(200 * 1024 * 1024) sizeBytes!: number; }

@Injectable()
export class LearningService {
  constructor(
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    @InjectModel(LessonProgress.name) private readonly progress: Model<LessonProgress>,
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
  ) {}

  private async validTags(tagIds: string[]) {
    const count = await this.tags.countDocuments({ _id: { $in: tagIds }, active: true });
    if (!tagIds.length || count !== tagIds.length) throw new BadRequestException('Choose one or more active tags.');
  }

  async list(query: { tag?: string; q?: string }) {
    const filter: Record<string, unknown> = { status: 'published' };
    if (query.tag) filter.tagIds = query.tag;
    if (query.q) filter.$text = { $search: query.q };
    return this.courses.find(filter).populate('tutorId', 'displayName').populate('tagIds', 'name slug').sort({ createdAt: -1 });
  }

  async detail(id: string) {
    const course = await this.courses.findOne({ _id: id, status: 'published' }).populate('tutorId', 'displayName').populate('tagIds', 'name slug description');
    if (!course) throw new NotFoundException('Course not found.');
    return course;
  }

  async mine(user: AuthUser) { return this.courses.find({ tutorId: user.id }).populate('tagIds', 'name slug').sort({ updatedAt: -1 }); }

  async create(user: AuthUser, dto: CourseDto) {
    await this.validTags(dto.tagIds);
    return this.courses.create({ ...dto, tutorId: user.id, currency: 'USD', modules: dto.modules || [] });
  }

  async update(id: string, user: AuthUser, dto: CourseDto) {
    const course = await this.courses.findById(id);
    if (!course) throw new NotFoundException('Course not found.');
    assertOwnerOrAdmin(course.tutorId, user);
    await this.validTags(dto.tagIds);
    Object.assign(course, dto, { currency: 'USD' });
    return course.save();
  }

  async publish(id: string, user: AuthUser) {
    const course = await this.courses.findById(id);
    if (!course) throw new NotFoundException('Course not found.');
    assertOwnerOrAdmin(course.tutorId, user);
    if (!course.modules.some(module => module.lessons.length)) throw new BadRequestException('Add at least one lesson before publishing.');
    course.status = 'published';
    return course.save();
  }

  async hasCourseAccess(course: Course & { _id: Types.ObjectId }, user: AuthUser) {
    if (user.role === 'admin' || course.tutorId.toString() === user.id) return true;
    return Boolean(await this.enrolments.exists({ userId: user.id, courseId: course._id }));
  }

  async learningCourse(id: string, user: AuthUser) {
    const course = await this.courses.findById(id).populate('tagIds', 'name slug');
    if (!course || (course.status !== 'published' && course.tutorId.toString() !== user.id && user.role !== 'admin')) throw new NotFoundException('Course not found.');
    if (!(await this.hasCourseAccess(course, user))) throw new BadRequestException('Enrol in this course to access its lessons.');
    const progress = await this.progress.find({ userId: user.id, courseId: id });
    return { course, progress };
  }

  async listEnrolments(user: AuthUser) {
    const [items, progress] = await Promise.all([
      this.enrolments.find({ userId: user.id }).populate({ path: 'courseId', populate: [{ path: 'tutorId', select: 'displayName' }, { path: 'tagIds', select: 'name slug description' }] }).sort({ createdAt: -1 }),
      this.progress.find({ userId: user.id }),
    ]);
    return items.flatMap(item => {
      const course = item.courseId as unknown as Course & { _id: Types.ObjectId };
      if (!course?._id) return [];
      const lessonIds = course.modules.flatMap(module => module.lessons).map(lesson => lesson._id?.toString()).filter(Boolean);
      const completedLessons = progress.filter(entry => entry.courseId.toString() === course._id.toString() && entry.completed).length;
      return [{ id: item._id.toString(), source: item.source, course, completedLessons, lessonCount: lessonIds.length, progressPercent: lessonIds.length ? Math.round((completedLessons / lessonIds.length) * 100) : 0 }];
    });
  }

  async enrolFree(id: string, user: AuthUser) {
    const course = await this.courses.findOne({ _id: id, status: 'published' });
    if (!course) throw new NotFoundException('Course not found.');
    if (course.priceCents !== 0) throw new BadRequestException('This course requires checkout.');
    if (course.tutorId.toString() === user.id) throw new BadRequestException('Tutors already have access to their own courses.');
    const userId = new Types.ObjectId(user.id);
    const courseId = course._id;
    await this.enrolments.updateOne({ userId, courseId }, { $setOnInsert: { userId, courseId, source: 'free' } }, { upsert: true });
    return { message: 'You are enrolled in this free course.' };
  }

  async updateProgress(courseId: string, lessonId: string, user: AuthUser, dto: ProgressDto) {
    const course = await this.courses.findById(courseId);
    if (!course) throw new NotFoundException('Course not found.');
    if (!(await this.hasCourseAccess(course, user))) throw new BadRequestException('You are not enrolled in this course.');
    const lesson = course.modules.flatMap(module => module.lessons).find(item => item._id?.toString() === lessonId);
    if (!lesson) throw new NotFoundException('Lesson not found.');
    const current = await this.progress.findOne({ userId: user.id, lessonId });
    const watchedSeconds = Math.max(current?.watchedSeconds || 0, Math.min(dto.watchedSeconds, lesson.durationSeconds || dto.watchedSeconds));
    const completed = lesson.durationSeconds > 0 && watchedSeconds / lesson.durationSeconds >= 0.8;
    const userObjectId = new Types.ObjectId(user.id);
    const courseObjectId = new Types.ObjectId(courseId);
    const lessonObjectId = new Types.ObjectId(lessonId);
    return this.progress.findOneAndUpdate({ userId: userObjectId, lessonId: lessonObjectId }, { $set: { userId: userObjectId, courseId: courseObjectId, lessonId: lessonObjectId, watchedSeconds, completed } }, { upsert: true, new: true });
  }

  private storageBucket() {
    if (!process.env.FIREBASE_PROJECT_ID || !process.env.FIREBASE_CLIENT_EMAIL || !process.env.FIREBASE_PRIVATE_KEY || !process.env.FIREBASE_STORAGE_BUCKET) throw new ServiceUnavailableException('Firebase Storage is not configured.');
    if (!getApps().length) initializeApp({ credential: cert({ projectId: process.env.FIREBASE_PROJECT_ID, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n') }), storageBucket: process.env.FIREBASE_STORAGE_BUCKET });
    return getStorage().bucket();
  }

  async uploadUrl(courseId: string, lessonId: string, user: AuthUser, dto: UploadDto) {
    const course = await this.courses.findById(courseId);
    if (!course) throw new NotFoundException('Course not found.');
    assertOwnerOrAdmin(course.tutorId, user);
    const lesson = course.modules.flatMap(module => module.lessons).find(item => item._id?.toString() === lessonId);
    if (!lesson) throw new NotFoundException('Lesson not found.');
    const extension = dto.contentType === 'video/mp4' ? 'mp4' : 'webm';
    const objectPath = `courses/${courseId}/lessons/${lessonId}/${Date.now()}-${randomSafeName(dto.fileName)}.${extension}`;
    const [uploadUrl] = await this.storageBucket().file(objectPath).getSignedUrl({ version: 'v4', action: 'write', expires: Date.now() + 10 * 60 * 1000, contentType: dto.contentType });
    lesson.storagePath = objectPath;
    await course.save();
    return { uploadUrl, objectPath };
  }

  async videoUrl(courseId: string, lessonId: string, user: AuthUser) {
    const course = await this.courses.findById(courseId);
    if (!course || !(await this.hasCourseAccess(course, user))) throw new NotFoundException('Lesson not found.');
    const lesson = course.modules.flatMap(module => module.lessons).find(item => item._id?.toString() === lessonId);
    if (!lesson?.storagePath) throw new NotFoundException('This lesson has no uploaded video yet.');
    const [videoUrl] = await this.storageBucket().file(lesson.storagePath).getSignedUrl({ version: 'v4', action: 'read', expires: Date.now() + 15 * 60 * 1000 });
    return { videoUrl };
  }

  private stripe() {
    if (!process.env.STRIPE_SECRET_KEY) throw new ServiceUnavailableException('Stripe Checkout is not configured.');
    return new Stripe(process.env.STRIPE_SECRET_KEY);
  }

  async checkout(courseId: string, user: AuthUser) {
    const course = await this.courses.findOne({ _id: courseId, status: 'published' });
    if (!course) throw new NotFoundException('Course not found.');
    if (course.priceCents <= 0) throw new BadRequestException('This course is free.');
    if (await this.enrolments.exists({ userId: user.id, courseId })) return { message: 'You are already enrolled.' };
    const session = await this.stripe().checkout.sessions.create({ mode: 'payment', line_items: [{ price_data: { currency: course.currency.toLowerCase(), product_data: { name: course.title }, unit_amount: course.priceCents }, quantity: 1 }], success_url: `${process.env.WEB_ORIGIN || 'http://localhost:5173'}/checkout/success?session_id={CHECKOUT_SESSION_ID}`, cancel_url: `${process.env.WEB_ORIGIN || 'http://localhost:5173'}/courses/${courseId}`, metadata: { courseId, userId: user.id } });
    await this.payments.updateOne({ sessionId: session.id }, { $setOnInsert: { userId: new Types.ObjectId(user.id), courseId: course._id, sessionId: session.id, expectedAmount: course.priceCents, currency: course.currency, status: 'pending' } }, { upsert: true });
    return { checkoutUrl: session.url };
  }

  async paymentStatus(sessionId: string, user: AuthUser) {
    const payment = await this.payments.findOne({ sessionId, userId: user.id });
    if (!payment) throw new NotFoundException('Checkout session not found.');
    const enrolled = Boolean(await this.enrolments.exists({ userId: user.id, courseId: payment.courseId }));
    return { status: payment.status, enrolled, courseId: payment.courseId.toString() };
  }

  async fulfilStripeWebhook(rawBody: Buffer | undefined, signature: string | undefined) {
    if (!rawBody || !signature || !process.env.STRIPE_WEBHOOK_SECRET) throw new BadRequestException('A signed Stripe webhook is required.');
    let event: Stripe.Event;
    try { event = this.stripe().webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET); } catch { throw new BadRequestException('Stripe signature verification failed.'); }
    if (event.type !== 'checkout.session.completed') return { received: true };
    const checkout = event.data.object as Stripe.Checkout.Session;
    const payment = await this.payments.findOne({ sessionId: checkout.id });
    if (!payment) throw new NotFoundException('No pending payment matches this checkout session.');
    if (payment.status === 'paid' || payment.eventId === event.id) return { received: true, duplicate: true };
    if (checkout.amount_total !== payment.expectedAmount || checkout.currency?.toUpperCase() !== payment.currency || checkout.metadata?.courseId !== payment.courseId.toString() || checkout.metadata?.userId !== payment.userId.toString()) throw new BadRequestException('Stripe checkout data did not match the pending course payment.');
    payment.status = 'paid'; payment.eventId = event.id; await payment.save();
    await this.enrolments.updateOne({ userId: payment.userId, courseId: payment.courseId }, { $setOnInsert: { userId: payment.userId, courseId: payment.courseId, source: 'paid' } }, { upsert: true });
    return { received: true };
  }
}

const randomSafeName = (fileName: string) => fileName.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48) || 'lesson';
