import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { DIFFICULTIES, Level, Role } from './common/types/domain.types';
import { CourseStatus } from './courses/types/course-status';

export enum NotificationType {
  QUESTION_ANSWERED = 'QUESTION_ANSWERED',
  ANSWER_REPLIED = 'ANSWER_REPLIED',
  TUTOR_APPLICATION_PENDING = 'TUTOR_APPLICATION_PENDING',
  COURSE_REVIEW_PENDING = 'COURSE_REVIEW_PENDING',
  COURSE_APPROVED = 'COURSE_APPROVED',
  COURSE_REJECTED = 'COURSE_REJECTED',
  COURSE_HIDDEN = 'COURSE_HIDDEN',
  COURSE_ENROLLED = 'COURSE_ENROLLED',
  COURSE_PUBLISHED = 'COURSE_PUBLISHED',
  COURSE_UPDATED = 'COURSE_UPDATED',
  QUIZ_AVAILABLE = 'QUIZ_AVAILABLE',
  QUIZ_RESULT = 'QUIZ_RESULT',
  PAYMENT_SUCCESS = 'PAYMENT_SUCCESS',
  PAYMENT_FAILED = 'PAYMENT_FAILED',
  AI_RECOMMENDATION = 'AI_RECOMMENDATION',
  SYSTEM = 'SYSTEM',
}

export type NotificationEntityType =
  'question' | 'course' | 'quiz' | 'payment' | 'recommendation' | 'system';

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, trim: true, maxlength: 80 }) displayName!: string;
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email!: string;
  @Prop() passwordHash?: string;
  @Prop({ default: false }) emailVerified!: boolean;
  @Prop({ enum: ['student', 'tutor', 'admin'], default: 'student' })
  role!: Role;
  @Prop({ enum: ['student', 'tutor'], default: 'student' }) requestedRole!:
    'student' | 'tutor';
  @Prop({ enum: ['none', 'pending', 'approved', 'rejected'], default: 'none' })
  tutorApproval!: string;
  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Tag' }], default: [] })
  followedTags!: Types.ObjectId[];
  @Prop({ enum: DIFFICULTIES, default: 'beginner' }) skillLevel!: Level;
  @Prop({ default: '', trim: true, maxlength: 600 }) shortBio!: string;
  @Prop({ default: '', trim: true, maxlength: 160 }) institution!: string;
  @Prop({ default: '', trim: true, maxlength: 160 }) fieldOfStudy!: string;
  @Prop({ type: [String], default: [] }) areasOfExpertise!: string[];
  @Prop({ default: '', maxlength: 500 }) avatarPath!: string;
  @Prop() googleId?: string;
  @Prop({ default: false }) deactivated!: boolean;
}
export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);

@Schema({ timestamps: true })
export class RefreshSession {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId!: Types.ObjectId;
  @Prop({ required: true, unique: true }) tokenHash!: string;
  @Prop({ required: true }) expiresAt!: Date;
  @Prop() revokedAt?: Date;
}
export const RefreshSessionSchema =
  SchemaFactory.createForClass(RefreshSession);
RefreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

@Schema({ timestamps: true })
export class Tag {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  slug!: string;
  @Prop({ required: true, trim: true }) name!: string;
  @Prop({ required: true, trim: true, maxlength: 240 }) description!: string;
  @Prop({ default: true }) active!: boolean;
}
export const TagSchema = SchemaFactory.createForClass(Tag);

@Schema({ timestamps: true })
export class Question {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  authorId!: Types.ObjectId;
  @Prop({ required: true, trim: true, maxlength: 180 }) title!: string;
  @Prop({ required: true, maxlength: 12000 }) body!: string;
  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Tag' }], required: true })
  tagIds!: Types.ObjectId[];
  @Prop({ default: 0 }) voteScore!: number;
  @Prop({ default: 0 }) answerCount!: number;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Answer' })
  acceptedAnswerId?: Types.ObjectId;
  @Prop({ enum: ['visible', 'hidden'], default: 'visible' }) status!: string;
}
export const QuestionSchema = SchemaFactory.createForClass(Question);
QuestionSchema.index({ title: 'text', body: 'text' });

@Schema({ timestamps: true })
export class Answer {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Question',
    required: true,
    index: true,
  })
  questionId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  authorId!: Types.ObjectId;
  @Prop({ required: true, maxlength: 12000 }) body!: string;
  @Prop({ default: 0 }) voteScore!: number;
  @Prop({ enum: ['visible', 'hidden'], default: 'visible' }) status!: string;
}
export const AnswerSchema = SchemaFactory.createForClass(Answer);

@Schema({ timestamps: true })
export class Comment {
  @Prop({ enum: ['question', 'answer'], required: true }) parentType!: string;
  @Prop({ type: SchemaTypes.ObjectId, required: true, index: true })
  parentId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  authorId!: Types.ObjectId;
  @Prop({ required: true, maxlength: 1200 }) body!: string;
  @Prop({ enum: ['visible', 'hidden'], default: 'visible' }) status!: string;
}
export const CommentSchema = SchemaFactory.createForClass(Comment);

@Schema({ timestamps: true })
export class Vote {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ enum: ['question', 'answer'], required: true }) targetType!: string;
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  targetId!: Types.ObjectId;
  @Prop({ enum: [-1, 1], required: true }) value!: number;
}
export const VoteSchema = SchemaFactory.createForClass(Vote);
VoteSchema.index({ userId: 1, targetType: 1, targetId: 1 }, { unique: true });

@Schema({ timestamps: true })
export class Report {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  reporterId!: Types.ObjectId;
  @Prop({ enum: ['question', 'answer', 'comment'], required: true })
  targetType!: string;
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  targetId!: Types.ObjectId;
  @Prop({ required: true, maxlength: 500 }) reason!: string;
  @Prop({ enum: ['open', 'dismissed', 'hidden'], default: 'open' })
  status!: string;
}
export const ReportSchema = SchemaFactory.createForClass(Report);
ReportSchema.index(
  { reporterId: 1, targetType: 1, targetId: 1 },
  { unique: true, partialFilterExpression: { status: 'open' } },
);

@Schema({ _id: true })
export class Lesson {
  _id?: Types.ObjectId;
  @Prop({ required: true, trim: true }) title!: string;
  @Prop({ default: '' }) description!: string;
  @Prop({ default: '' }) storagePath!: string;
  @Prop({ default: '' }) transcript!: string;
  @Prop({ min: 0, default: 0 }) durationSeconds!: number;
}
export const LessonSchema = SchemaFactory.createForClass(Lesson);

@Schema({ _id: true })
export class CourseModule {
  _id?: Types.ObjectId;
  @Prop({ required: true, trim: true }) title!: string;
  @Prop({ type: [LessonSchema], default: [] }) lessons!: Lesson[];
}
export const CourseModuleSchema = SchemaFactory.createForClass(CourseModule);

@Schema({ timestamps: true })
export class Course {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  tutorId!: Types.ObjectId;
  @Prop({ required: true, trim: true, maxlength: 160 }) title!: string;
  @Prop({ required: true, maxlength: 500 }) summary!: string;
  @Prop({ required: true, maxlength: 10000 }) description!: string;
  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Tag' }], required: true })
  tagIds!: Types.ObjectId[];
  @Prop({ enum: DIFFICULTIES, required: true }) difficulty!: Level;
  @Prop({ min: 0, default: 0 }) priceCents!: number;
  @Prop({ default: 'USD' }) currency!: string;
  @Prop({
    enum: ['draft', 'pending_review', 'published', 'rejected', 'hidden'],
    default: 'draft',
    index: true,
  })
  status!: CourseStatus;
  @Prop({ default: '', trim: true, maxlength: 500 }) reviewNote!: string;
  @Prop() submittedAt?: Date;
  @Prop() publishedAt?: Date;
  @Prop() reviewedAt?: Date;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  reviewedBy?: Types.ObjectId;
  @Prop({ type: [CourseModuleSchema], default: [] }) modules!: CourseModule[];
}
export const CourseSchema = SchemaFactory.createForClass(Course);
CourseSchema.index({ title: 'text', summary: 'text', description: 'text' });
CourseSchema.index({ status: 1, submittedAt: -1, updatedAt: -1 });

@Schema({ timestamps: true })
export class Enrolment {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course', required: true })
  courseId!: Types.ObjectId;
  @Prop({ enum: ['free', 'paid'], required: true }) source!: string;
}
export const EnrolmentSchema = SchemaFactory.createForClass(Enrolment);
EnrolmentSchema.index({ userId: 1, courseId: 1 }, { unique: true });

@Schema({ timestamps: true })
export class Payment {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course', required: true })
  courseId!: Types.ObjectId;
  @Prop({ required: true, unique: true }) sessionId!: string;
  @Prop({ required: true }) expectedAmount!: number;
  @Prop({ required: true }) currency!: string;
  @Prop({ enum: ['pending', 'paid', 'failed'], default: 'pending' })
  status!: string;
  @Prop({ unique: true, sparse: true }) eventId?: string;
}
export const PaymentSchema = SchemaFactory.createForClass(Payment);

@Schema({ timestamps: true })
export class MediaUpload {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  ownerId!: Types.ObjectId;
  @Prop({ enum: ['avatar', 'video'], required: true }) kind!:
    'avatar' | 'video';
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course' })
  courseId?: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId }) lessonId?: Types.ObjectId;
  @Prop({ required: true, maxlength: 700 }) objectPath!: string;
  @Prop({ unique: true, sparse: true }) providerUploadId?: string;
  @Prop({ required: true }) contentType!: string;
  @Prop({ required: true, min: 1 }) expectedSize!: number;
  @Prop({
    enum: ['initiated', 'completed', 'aborted', 'expired'],
    default: 'initiated',
  })
  status!: string;
  @Prop({ required: true }) expiresAt!: Date;
}
export const MediaUploadSchema = SchemaFactory.createForClass(MediaUpload);
MediaUploadSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

@Schema({ timestamps: true })
export class LessonProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course', required: true })
  courseId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  lessonId!: Types.ObjectId;
  @Prop({ min: 0, default: 0 }) watchedSeconds!: number;
  @Prop({ default: false }) completed!: boolean;
  @Prop() completedAt?: Date;
}
export const LessonProgressSchema =
  SchemaFactory.createForClass(LessonProgress);
LessonProgressSchema.index(
  { userId: 1, courseId: 1, lessonId: 1 },
  { unique: true },
);

@Schema({ timestamps: true })
export class CourseProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course', required: true })
  courseId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId })
  currentLessonId?: Types.ObjectId;
  @Prop({ required: true }) startedAt!: Date;
  @Prop({ required: true }) lastAccessedAt!: Date;
  @Prop() completedAt?: Date;
}
export const CourseProgressSchema =
  SchemaFactory.createForClass(CourseProgress);
CourseProgressSchema.index({ userId: 1, courseId: 1 }, { unique: true });
CourseProgressSchema.index({ userId: 1, lastAccessedAt: -1 });

@Schema({ timestamps: true })
export class QuestionBankItem {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  tutorId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course' })
  courseId?: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Tag', required: true })
  tagId!: Types.ObjectId;
  @Prop({ required: true, maxlength: 300 }) learningOutcome!: string;
  @Prop({ enum: DIFFICULTIES, required: true }) difficulty!: Level;
  @Prop({ required: true, maxlength: 1200 }) stem!: string;
  @Prop({
    type: [String],
    required: true,
    validate: (options: string[]) => options.length === 4,
  })
  options!: string[];
  @Prop({ min: 0, max: 3, required: true }) answerIndex!: number;
  @Prop({ required: true, maxlength: 1600 }) explanation!: string;
  @Prop({ enum: ['draft', 'approved', 'rejected'], default: 'draft' })
  status!: string;
  @Prop({ enum: ['gemini', 'seed'], default: 'gemini' }) source!: string;
}
export const QuestionBankItemSchema =
  SchemaFactory.createForClass(QuestionBankItem);

@Schema({ timestamps: true })
export class Quiz {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  tutorId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course' })
  courseId?: Types.ObjectId;
  @Prop({ required: true, maxlength: 140 }) title!: string;
  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Tag' }], required: true })
  tagIds!: Types.ObjectId[];
  @Prop({
    type: [{ type: SchemaTypes.ObjectId, ref: 'QuestionBankItem' }],
    required: true,
  })
  questionIds!: Types.ObjectId[];
  @Prop({ default: true }) published!: boolean;
}
export const QuizSchema = SchemaFactory.createForClass(Quiz);

@Schema({ timestamps: true })
export class QuizAttempt {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  studentId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Quiz', required: true })
  quizId!: Types.ObjectId;
  @Prop({
    type: [
      {
        _id: false,
        questionId: { type: SchemaTypes.ObjectId, required: true },
        answerIndex: { type: Number, min: 0, max: 3, required: true },
      },
    ],
    required: true,
  })
  answers!: { questionId: Types.ObjectId; answerIndex: number }[];
  @Prop({ min: 0, max: 100, required: true }) score!: number;
  @Prop({ type: Map, of: Number, default: {} }) tagScores!: Map<string, number>;
}
export const QuizAttemptSchema = SchemaFactory.createForClass(QuizAttempt);

@Schema({ timestamps: true })
export class Notification {
  createdAt!: Date;
  updatedAt!: Date;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  recipientId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  actorId?: Types.ObjectId;
  @Prop({ enum: NotificationType, required: true })
  type!: NotificationType;
  @Prop({ required: true, trim: true, maxlength: 180 })
  title!: string;
  @Prop({
    enum: ['question', 'course', 'quiz', 'payment', 'recommendation', 'system'],
    required: true,
  })
  entityType!: NotificationEntityType;
  @Prop({ type: SchemaTypes.ObjectId })
  entityId?: Types.ObjectId;
  @Prop({ type: SchemaTypes.Mixed, default: {} })
  metadata!: Record<string, string | number | boolean>;
  @Prop({ default: false })
  isRead!: boolean;
  @Prop()
  readAt?: Date;
  @Prop({ required: true })
  dedupeKey!: string;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);
NotificationSchema.index({ recipientId: 1, createdAt: -1 });
NotificationSchema.index({ recipientId: 1, isRead: 1, createdAt: -1 });
NotificationSchema.index({ dedupeKey: 1 }, { unique: true });

export { DIFFICULTIES } from './common/types/domain.types';
export type { Level,Role } from './common/types/domain.types';

export type { CourseStatus } from './courses/types/course-status';
