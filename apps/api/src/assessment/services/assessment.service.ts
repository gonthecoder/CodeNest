import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, mongo, Types } from 'mongoose';
import { User } from '../../auth/schemas/user.schema';
import { AuthUser } from '../../common';
import {
  AccountUnavailableException,
  CourseNotFoundException,
} from '../../common/exceptions';
import { Course } from '../../courses/schemas/course.schema';
import { Tag } from '../../database/schemas/tag.schema';
import { NotificationsService } from '../../notifications/notifications.service';
import { CreateNotificationInput } from '../../notifications/types/notification-input';
import { NotificationType } from '../../notifications/types/notification.types';
import { RecommendationService } from '../../recommendations/recommendation.service';
import { AttemptDto } from '../dto/attempt.dto';
import { QuestionCreateDto, QuestionEditDto } from '../dto/question.dto';
import { QuizDto } from '../dto/quiz.dto';
import { QuestionBankItem } from '../schemas/question-bank-item.schema';
import { QuizAttempt } from '../schemas/quiz-attempt.schema';
import { Quiz } from '../schemas/quiz.schema';
import {
  MIN_DISTINCT_QUESTIONS,
  SKILL_ESTIMATE_POLICY_VERSION,
} from '../utils/provisional-skill-estimate';
import { AssessmentAnalyticsService } from './assessment-analytics.service';

type ScoredAttempt = {
  studentId: string;
  quizId: string;
  answers: AttemptDto['answers'];
  score: number;
  tagScores: Record<string, number>;
};

class OptionalAssessmentActivityFailure extends Error {}

@Injectable()
export class AssessmentService {
  private readonly logger = new Logger(AssessmentService.name);

  constructor(
    @InjectModel(QuestionBankItem.name)
    private readonly questions: Model<QuestionBankItem>,
    @InjectModel(Quiz.name) private readonly quizzes: Model<Quiz>,
    @InjectModel(QuizAttempt.name)
    private readonly attempts: Model<QuizAttempt>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly analytics: AssessmentAnalyticsService,
    private readonly recommendations: RecommendationService,
    private readonly notifications: NotificationsService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  private async requireEditableQuestion(
    id: string,
    user: AuthUser,
    session: ClientSession,
  ) {
    const item = await this.questions
      .findOne({ _id: id, tutorId: user.id })
      .session(session);
    if (!item) throw new NotFoundException('Question bank item not found.');
    if (await this.quizzes.exists({ questionIds: id }).session(session))
      throw new ConflictException(
        'This question is used in a quiz. Create a new question to make changes.',
      );
    return item;
  }

  private validateOptions(options: string[]) {
    const normalised = options.map((value) => value.trim().toLowerCase());
    if (
      normalised.length !== 4 ||
      normalised.includes('') ||
      new Set(normalised).size !== 4
    )
      throw new BadRequestException('Provide four distinct options.');
  }

  async createQuestion(user: AuthUser, dto: QuestionCreateDto) {
    this.validateOptions(dto.options);
    if (!(await this.tags.exists({ _id: dto.tagId, active: true })))
      throw new BadRequestException('Select an active tag.');
    return this.questions.create({
      ...dto,
      tutorId: user.id,
      status: 'draft',
      source: 'manual',
    });
  }

  async listBank(user: AuthUser) {
    return this.questions
      .find({ tutorId: user.id })
      .populate('tagId', 'name slug')
      .sort({ updatedAt: -1 });
  }
  async edit(id: string, user: AuthUser, dto: QuestionEditDto) {
    this.validateOptions(dto.options);
    return this.connection.transaction(async (session) => {
      const item = await this.requireEditableQuestion(id, user, session);
      Object.assign(item, dto, { status: 'draft' });
      return item.save({ session });
    });
  }
  async setStatus(id: string, user: AuthUser, status: 'approved' | 'rejected') {
    return this.connection.transaction(async (session) => {
      const item = await this.requireEditableQuestion(id, user, session);
      item.status = status;
      return item.save({ session });
    });
  }

  async createQuiz(user: AuthUser, dto: QuizDto) {
    if (!dto.tagIds.length || !dto.questionIds.length)
      throw new BadRequestException(
        'A quiz needs tags and approved questions.',
      );
    if (dto.courseId) {
      const course = await this.courses.findById(dto.courseId);
      if (!course || course.tutorId.toString() !== user.id)
        throw new CourseNotFoundException(dto.courseId);
    }
    const quiz = await this.connection.transaction(async (session) => {
      const tagCount = await this.tags
        .countDocuments({ _id: { $in: dto.tagIds }, active: true })
        .session(session);
      const filter = { _id: { $in: dto.questionIds }, status: 'approved' };
      const questions = await this.questions.find(filter).session(session);
      if (
        tagCount !== dto.tagIds.length ||
        questions.length !== dto.questionIds.length
      )
        throw new BadRequestException('Quiz tags or questions are invalid.');
      if (questions.some((question) => question.tutorId.toString() !== user.id))
        throw new BadRequestException(
          'You may only publish your own approved questions.',
        );
      const selectedTags = new Set(dto.tagIds);
      if (
        questions.some(
          (question) => !selectedTags.has(question.tagId.toString()),
        )
      )
        throw new BadRequestException(
          "Quiz topics must include every selected question's topic.",
        );
      // Fence concurrent edits without changing the question content timestamp.
      await this.questions.updateMany(
        filter,
        { $inc: { __v: 1 } },
        { session, timestamps: false },
      );
      const [created] = await this.quizzes.create(
        [{ ...dto, tutorId: user.id, published: true }],
        { session },
      );
      return created;
    });
    const recipients = dto.courseId
      ? await this.notifications.courseEnrolleeIds(dto.courseId, user.id)
      : await this.notifications.recipientsFollowingTags(dto.tagIds, user.id);
    await this.notifications.createManyNotifications(
      recipients.map((recipientId) => ({
        recipientId,
        actorId: user.id,
        type: NotificationType.QUIZ_AVAILABLE,
        title: 'A new quiz is available',
        entityType: 'quiz' as const,
        entityId: quiz._id.toString(),
        dedupeKey: `quiz-available:${quiz._id.toString()}`,
      })),
    );
    return quiz;
  }

  async listQuizzes() {
    return this.quizzes
      .find({ published: true })
      .populate('tagIds', 'name slug')
      .sort({ createdAt: -1 });
  }
  async listTutorQuizzes(user: AuthUser) {
    return this.quizzes
      .find({ tutorId: user.id })
      .select('_id title tagIds courseId questionIds published')
      .populate('tagIds', 'name slug')
      .sort({ createdAt: -1 });
  }
  async archiveQuiz(id: string, user: AuthUser) {
    const quiz = await this.quizzes.findOneAndUpdate(
      { _id: id, tutorId: user.id },
      { $set: { published: false } },
      { new: true },
    );
    if (!quiz) throw new NotFoundException('Quiz not found.');
    return { _id: quiz._id, published: quiz.published };
  }
  async takeQuiz(id: string) {
    const quiz = await this.quizzes
      .findOne({ _id: id, published: true })
      .populate('tagIds', 'name slug')
      .populate('questionIds');
    if (!quiz) throw new NotFoundException('Quiz not found.');
    const approvedQuestions = (
      quiz.questionIds as unknown as (QuestionBankItem & {
        _id: Types.ObjectId;
      })[]
    ).filter((item) => item.status === 'approved');
    if (!approvedQuestions.length)
      throw new BadRequestException(
        'This quiz has no approved questions available.',
      );
    const safeQuestions = approvedQuestions.map((item) => ({
      id: item._id.toString(),
      stem: item.stem,
      options: item.options,
      difficulty: item.difficulty,
    }));
    return {
      id: quiz._id.toString(),
      title: quiz.title,
      tags: quiz.tagIds,
      questions: safeQuestions,
    };
  }

  async submit(id: string, user: AuthUser, dto: AttemptDto) {
    const quiz = await this.quizzes
      .findOne({ _id: id, published: true })
      .populate('questionIds');
    if (!quiz) throw new NotFoundException('Quiz not found.');
    const questions = (
      quiz.questionIds as unknown as (QuestionBankItem & {
        _id: Types.ObjectId;
      })[]
    ).filter((item) => item.status === 'approved');
    if (!questions.length)
      throw new BadRequestException(
        'This quiz has no approved questions available.',
      );
    if (
      dto.answers.length !== questions.length ||
      new Set(dto.answers.map((answer) => answer.questionId)).size !==
        questions.length
    )
      throw new BadRequestException('Answer every quiz question exactly once.');
    const selections = new Map(
      dto.answers.map((answer) => [answer.questionId, answer.answerIndex]),
    );
    if (
      questions.some(
        (question) =>
          !Number.isInteger(selections.get(question._id.toString())) ||
          (selections.get(question._id.toString()) as number) < 0 ||
          (selections.get(question._id.toString()) as number) > 3,
      )
    )
      throw new BadRequestException(
        'One or more selected answers are invalid.',
      );
    const correct = questions.filter(
      (question) =>
        selections.get(question._id.toString()) === question.answerIndex,
    );
    const score = Math.round((correct.length / questions.length) * 100);
    const grouped = new Map<string, { correct: number; total: number }>();
    for (const question of questions) {
      const key = question.tagId.toString();
      const stat = grouped.get(key) || { correct: 0, total: 0 };
      stat.total += 1;
      if (selections.get(question._id.toString()) === question.answerIndex)
        stat.correct += 1;
      grouped.set(key, stat);
    }
    const tagScores = Object.fromEntries(
      [...grouped.entries()].map(([tagId, stat]) => [
        tagId,
        Math.round((stat.correct / stat.total) * 100),
      ]),
    );
    const attempt = await this.persistScoredAttempt(
      { studentId: user.id, quizId: id, answers: dto.answers, score, tagScores },
      quiz.tagIds?.length === 1 && questions.length >= MIN_DISTINCT_QUESTIONS,
    );
    const feedback = questions.map((question) => ({
      questionId: question._id.toString(),
      correctIndex: question.answerIndex,
      explanation: question.explanation,
      correct: selections.get(question._id.toString()) === question.answerIndex,
    }));
    return {
      attempt: { id: attempt._id.toString(), score, tagScores },
      feedback,
      recommendations: await this.recommendations.forUser(user).catch(() => {
        this.logger.warn(
          'Quiz recommendations unavailable after saving the result.',
        );
        return [];
      }),
    };
  }

  private async persistScoredAttempt(
    input: ScoredAttempt,
    checkEstimate: boolean,
  ) {
    const { studentId, quizId, score } = input;
    const attemptId = new Types.ObjectId();
    const insert = async (session: ClientSession) => {
      // The privacy reset writes this owner document before deleting assessments.
      const owner = await this.users.updateOne(
        { _id: studentId, deactivated: false, emailVerified: true },
        { $inc: { __v: 1 } },
        { session, timestamps: false },
      );
      if (!owner.matchedCount) throw new AccountUnavailableException();
      const [attempt] = await this.attempts.create(
        [{ ...input, _id: attemptId }],
        { session },
      );
      return attempt;
    };
    try {
      const { attempt, changed } = await this.connection.transaction(
        async (session) => {
          const attempt = await insert(session);
          try {
            const inputs: CreateNotificationInput[] = [
              {
                recipientId: studentId,
                actorId: studentId,
                type: NotificationType.QUIZ_RESULT,
                title: 'Your quiz result is available',
                entityType: 'quiz',
                entityId: quizId,
                metadata: { score, attemptId: String(attemptId) },
                dedupeKey: `quiz-result:${attemptId}`,
                allowSelf: true,
              },
            ];
            const improvement = checkEstimate
              ? await this.analytics.skillEstimateImprovement(
                  studentId, quizId, attemptId, session,
                )
              : null;
            if (improvement) {
              const { topicId, topicName, previousLevel, nextLevel } = improvement;
              const label = nextLevel === 'beginner' ? 'Beginner' : 'Intermediate';
              inputs.push({
                recipientId: studentId,
                type: NotificationType.SKILL_ESTIMATE_IMPROVED,
                title: `Estimated ${label} in ${topicName.slice(0, 120)} · Low confidence`,
                entityType: 'system',
                metadata: {
                  topicId,
                  level: nextLevel,
                  confidence: 'low',
                  policyVersion: SKILL_ESTIMATE_POLICY_VERSION,
                },
                dedupeKey: `skill-estimate:${topicId}:${SKILL_ESTIMATE_POLICY_VERSION}:${previousLevel ?? 'none'}:${nextLevel}:${attemptId}`,
              });
            }
            const stored = await this.notifications.storeNotifications(inputs, session);
            return { attempt, changed: stored.length > 0 };
          } catch (error) {
            if (error instanceof mongo.MongoError && error.hasErrorLabel('TransientTransactionError'))
              throw error;
            // Reject the callback so the driver aborts before a practice-only retry.
            throw new OptionalAssessmentActivityFailure();
          }
        },
        { readConcern: { level: 'snapshot' } },
      );
      if (changed) this.notifications.notifyChanged(studentId);
      return attempt;
    } catch (error) {
      if (!(error instanceof OptionalAssessmentActivityFailure)) throw error;
      const attempt = await this.connection.transaction(insert);
      this.logger.warn('Saved a quiz attempt without its notifications.');
      return attempt;
    }
  }
}
