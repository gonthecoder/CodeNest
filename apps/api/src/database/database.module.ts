import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  ComprehensiveAssessmentAttempt,
  ComprehensiveAssessmentAttemptSchema,
} from '../assessment/schemas/comprehensive-assessment-attempt.schema';
import {
  QuestionBankItem,
  QuestionBankItemSchema,
} from '../assessment/schemas/question-bank-item.schema';
import {
  QuizAttempt,
  QuizAttemptSchema,
} from '../assessment/schemas/quiz-attempt.schema';
import { Quiz, QuizSchema } from '../assessment/schemas/quiz.schema';
import {
  RefreshSession,
  RefreshSessionSchema,
} from '../auth/schemas/refresh-session.schema';
import { User, UserSchema } from '../auth/schemas/user.schema';
import { Certificate, CertificateSchema } from '../certificates/certificate.schema';
import { Answer, AnswerSchema } from '../community/schemas/answer.schema';
import { Comment, CommentSchema } from '../community/schemas/comment.schema';
import { Question, QuestionSchema } from '../community/schemas/question.schema';
import { Report, ReportSchema } from '../community/schemas/report.schema';
import { Vote, VoteSchema } from '../community/schemas/vote.schema';
import {
  CourseProgress,
  CourseProgressSchema,
} from '../courses/schemas/course-progress.schema';
import { Course, CourseSchema } from '../courses/schemas/course.schema';
import {
  CourseStudentReview,
  CourseStudentReviewSchema,
} from '../courses/schemas/course-student-review.schema';
import {
  Enrolment,
  EnrolmentSchema,
} from '../courses/schemas/enrolment.schema';
import {
  LessonProgress,
  LessonProgressSchema,
} from '../courses/schemas/lesson-progress.schema';
import { Payment, PaymentSchema } from '../courses/schemas/payment.schema';
import {
  Notification,
  NotificationSchema,
} from '../notifications/schemas/notification.schema';
import {
  MediaUpload,
  MediaUploadSchema,
} from '../storage/schemas/media-upload.schema';
import { Tag, TagSchema } from './schemas/tag.schema';
import {
  CourseKnowledge,
  CourseKnowledgeSchema,
} from '../learning-roadmap/schemas/course-knowledge.schema';
import {
  LearningRoadmap,
  LearningRoadmapSchema,
} from '../learning-roadmap/schemas/learning-roadmap.schema';
import {
  LearningMessage,
  LearningMessageSchema,
} from '../learning-roadmap/schemas/learning-message.schema';

const models = [
  { name: User.name, schema: UserSchema },
  { name: RefreshSession.name, schema: RefreshSessionSchema },
  { name: Tag.name, schema: TagSchema },
  { name: Question.name, schema: QuestionSchema },
  { name: Answer.name, schema: AnswerSchema },
  { name: Comment.name, schema: CommentSchema },
  { name: Vote.name, schema: VoteSchema },
  { name: Report.name, schema: ReportSchema },
  { name: Course.name, schema: CourseSchema },
  { name: CourseStudentReview.name, schema: CourseStudentReviewSchema },
  { name: CourseProgress.name, schema: CourseProgressSchema },
  { name: Enrolment.name, schema: EnrolmentSchema },
  { name: Payment.name, schema: PaymentSchema },
  { name: MediaUpload.name, schema: MediaUploadSchema },
  { name: LessonProgress.name, schema: LessonProgressSchema },
  { name: QuestionBankItem.name, schema: QuestionBankItemSchema },
  { name: Quiz.name, schema: QuizSchema },
  { name: QuizAttempt.name, schema: QuizAttemptSchema },
  { name: ComprehensiveAssessmentAttempt.name, schema: ComprehensiveAssessmentAttemptSchema },
  { name: Certificate.name, schema: CertificateSchema },
  { name: Notification.name, schema: NotificationSchema },
  { name: CourseKnowledge.name, schema: CourseKnowledgeSchema },
  { name: LearningRoadmap.name, schema: LearningRoadmapSchema },
  { name: LearningMessage.name, schema: LearningMessageSchema },
];

@Module({
  imports: [MongooseModule.forFeature(models)],
  exports: [MongooseModule],
})
export class DatabaseModule {}
