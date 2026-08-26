import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  Answer, AnswerSchema, Comment, CommentSchema, Course, CourseSchema, Enrolment, EnrolmentSchema,
  LessonProgress, LessonProgressSchema, Payment, PaymentSchema, Question, QuestionBankItem, QuestionBankItemSchema,
  QuestionSchema, Quiz, QuizAttempt, QuizAttemptSchema, QuizSchema, RefreshSession, RefreshSessionSchema,
  Report, ReportSchema, Tag, TagSchema, User, UserSchema, Vote, VoteSchema,
} from '../schemas';

const models = [
  { name: User.name, schema: UserSchema }, { name: RefreshSession.name, schema: RefreshSessionSchema },
  { name: Tag.name, schema: TagSchema }, { name: Question.name, schema: QuestionSchema },
  { name: Answer.name, schema: AnswerSchema }, { name: Comment.name, schema: CommentSchema },
  { name: Vote.name, schema: VoteSchema }, { name: Report.name, schema: ReportSchema },
  { name: Course.name, schema: CourseSchema }, { name: Enrolment.name, schema: EnrolmentSchema },
  { name: Payment.name, schema: PaymentSchema }, { name: LessonProgress.name, schema: LessonProgressSchema },
  { name: QuestionBankItem.name, schema: QuestionBankItemSchema }, { name: Quiz.name, schema: QuizSchema },
  { name: QuizAttempt.name, schema: QuizAttemptSchema },
];

@Module({
  imports: [MongooseModule.forFeature(models)],
  exports: [MongooseModule],
})
export class DatabaseModule {}
