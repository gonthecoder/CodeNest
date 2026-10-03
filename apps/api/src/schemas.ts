import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';
import { DIFFICULTIES, Level } from './common/types/domain.types';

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

export { Course,CourseModule,CourseModuleSchema,CourseSchema,Lesson,LessonSchema } from './courses/schemas/course.schema';

export { Enrolment,EnrolmentSchema } from './courses/schemas/enrolment.schema';

export { LessonProgress,LessonProgressSchema } from './courses/schemas/lesson-progress.schema';

export { CourseProgress,CourseProgressSchema } from './courses/schemas/course-progress.schema';

export { Payment,PaymentSchema } from './courses/schemas/payment.schema';

export { MediaUpload,MediaUploadSchema } from './storage/schemas/media-upload.schema';

export { User,UserSchema } from './auth/schemas/user.schema';
export type { UserDocument } from './auth/schemas/user.schema';

export { RefreshSession,RefreshSessionSchema } from './auth/schemas/refresh-session.schema';
