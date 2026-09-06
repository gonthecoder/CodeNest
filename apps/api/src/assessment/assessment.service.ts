import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Model, Types } from 'mongoose';
import { z } from 'zod';
import { AuthUser } from '../common';
import { RecommendationService } from '../recommendations/recommendation.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  Course,
  DIFFICULTIES,
  Level,
  QuestionBankItem,
  Quiz,
  QuizAttempt,
  NotificationType,
  Tag,
} from '../schemas';

export class GenerateDto {
  @IsMongoId() tagId!: string;
  @IsOptional() @IsMongoId() courseId?: string;
  @IsString() @Length(4, 300) learningOutcome!: string;
  @IsIn(DIFFICULTIES) difficulty!: Level;
  @IsInt() @Min(1) @Max(10) count!: number;
}
export class QuestionEditDto {
  @IsString() @Length(4, 300) learningOutcome!: string;
  @IsIn(DIFFICULTIES) difficulty!: Level;
  @IsString() @Length(8, 1200) stem!: string;
  @IsArray()
  @ArrayMinSize(4)
  @ArrayMaxSize(4)
  @ArrayUnique()
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(300, { each: true })
  options!: string[];
  @IsInt() @Min(0) @Max(3) answerIndex!: number;
  @IsString() @Length(4, 1600) explanation!: string;
}
export class QuizDto {
  @IsString() @Length(3, 140) title!: string;
  @IsOptional() @IsMongoId() courseId?: string;
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsMongoId({ each: true })
  tagIds!: string[];
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsMongoId({ each: true })
  questionIds!: string[];
}
export class AttemptAnswerDto {
  @IsMongoId() questionId!: string;
  @IsInt() @Min(0) @Max(3) answerIndex!: number;
}
export class AttemptDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => AttemptAnswerDto)
  answers!: AttemptAnswerDto[];
}

const generatedItemsSchema = z.array(
  z.object({
    stem: z.string().min(8).max(1200),
    options: z.array(z.string().min(1).max(300)).length(4),
    answerIndex: z.number().int().min(0).max(3),
    explanation: z.string().min(4).max(1600),
  }),
);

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
    private readonly recommendations: RecommendationService,
    private readonly notifications: NotificationsService,
  ) {}

  private async requireTutorQuestion(id: string, user: AuthUser) {
    const item = await this.questions.findById(id);
    if (!item) throw new NotFoundException('Question bank item not found.');
    if (item.tutorId.toString() !== user.id)
      throw new NotFoundException('Question bank item not found.');
    return item;
  }

  async generate(user: AuthUser, dto: GenerateDto) {
    if (!(await this.tags.exists({ _id: dto.tagId, active: true })))
      throw new BadRequestException('Select an active tag.');
    if (dto.courseId) {
      const course = await this.courses.findById(dto.courseId);
      if (!course || course.tutorId.toString() !== user.id)
        throw new NotFoundException('Course not found.');
    }
    if (!process.env.GEMINI_API_KEY) {
      this.logger.warn(
        'ai.generation.unavailable reason=missing_configuration',
      );
      throw new ServiceUnavailableException(
        'Gemini is not configured. Use an approved question from the seed bank instead.',
      );
    }
    const schema = {
      type: 'array',
      minItems: dto.count,
      maxItems: dto.count,
      items: {
        type: 'object',
        properties: {
          stem: { type: 'string' },
          options: {
            type: 'array',
            items: { type: 'string' },
            minItems: 4,
            maxItems: 4,
          },
          answerIndex: { type: 'integer', minimum: 0, maximum: 3 },
          explanation: { type: 'string' },
        },
        required: ['stem', 'options', 'answerIndex', 'explanation'],
      },
    };
    const prompt = `Create exactly ${dto.count} formative programming multiple-choice questions. Topic tag: ${dto.tagId}. Learning outcome: ${dto.learningOutcome}. Difficulty: ${dto.difficulty}. Each item must have one unambiguous correct answer, four distinct plausible options, and a concise explanation. Return only JSON matching the provided schema. Do not include personal data.`;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(process.env.GEMINI_MODEL || 'gemini-2.0-flash')}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseJsonSchema: schema,
          },
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      this.logger.warn('ai.generation.failed reason=network_or_timeout');
      throw new ServiceUnavailableException(
        'Gemini could not create questions. Use an approved question from the seed bank instead.',
      );
    }
    if (!response.ok) {
      this.logger.warn(`ai.generation.failed status=${response.status}`);
      throw new ServiceUnavailableException(
        'Gemini could not create questions. Use an approved question from the seed bank instead.',
      );
    }
    const payload = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text =
      payload.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || '')
        .join('') || '';
    let generated: z.infer<typeof generatedItemsSchema>;
    try {
      generated = generatedItemsSchema.parse(JSON.parse(text));
    } catch {
      this.logger.warn('ai.generation.invalid_payload');
      throw new BadRequestException(
        'Gemini returned an invalid question set. Nothing was saved.',
      );
    }
    if (generated.length !== dto.count)
      throw new BadRequestException(
        'Gemini returned the wrong number of questions. Nothing was saved.',
      );
    const distinct = generated.every(
      (item) =>
        item.options.every((option) => option.trim().length > 0) &&
        new Set(item.options.map((option) => option.trim().toLowerCase()))
          .size === 4 &&
        item.options[item.answerIndex],
    );
    if (!distinct)
      throw new BadRequestException(
        'Gemini returned invalid options. Nothing was saved.',
      );
    return this.questions.insertMany(
      generated.map((item) => ({
        ...item,
        tutorId: user.id,
        tagId: dto.tagId,
        courseId: dto.courseId,
        learningOutcome: dto.learningOutcome,
        difficulty: dto.difficulty,
        status: 'draft',
        source: 'gemini',
      })),
    );
  }

  async listBank(user: AuthUser) {
    return this.questions
      .find({ tutorId: user.id })
      .populate('tagId', 'name slug')
      .sort({ updatedAt: -1 });
  }
  async edit(id: string, user: AuthUser, dto: QuestionEditDto) {
    if (
      dto.options.length !== 4 ||
      dto.options.some((value) => !value.trim()) ||
      new Set(dto.options.map((value) => value.trim().toLowerCase())).size !== 4
    )
      throw new BadRequestException('Provide four distinct options.');
    const item = await this.requireTutorQuestion(id, user);
    Object.assign(item, dto, { status: 'draft' });
    return item.save();
  }
  async setStatus(id: string, user: AuthUser, status: 'approved' | 'rejected') {
    const item = await this.requireTutorQuestion(id, user);
    item.status = status;
    return item.save();
  }

  async createQuiz(user: AuthUser, dto: QuizDto) {
    if (!dto.tagIds.length || !dto.questionIds.length)
      throw new BadRequestException(
        'A quiz needs tags and approved questions.',
      );
    if (dto.courseId) {
      const course = await this.courses.findById(dto.courseId);
      if (!course || course.tutorId.toString() !== user.id)
        throw new NotFoundException('Course not found.');
    }
    const [tagCount, questions] = await Promise.all([
      this.tags.countDocuments({ _id: { $in: dto.tagIds }, active: true }),
      this.questions.find({
        _id: { $in: dto.questionIds },
        status: 'approved',
      }),
    ]);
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
      questions.some((question) => !selectedTags.has(question.tagId.toString()))
    )
      throw new BadRequestException(
        "Quiz topics must include every selected question's topic.",
      );
    const quiz = await this.quizzes.create({
      ...dto,
      tutorId: user.id,
      published: true,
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
    const attempt = await this.attempts.create({
      studentId: user.id,
      quizId: id,
      answers: dto.answers,
      score,
      tagScores,
    });
    await this.notifications.createNotification({
      recipientId: user.id,
      actorId: user.id,
      type: NotificationType.QUIZ_RESULT,
      title: 'Your quiz result is available',
      entityType: 'quiz',
      entityId: id,
      metadata: { score, attemptId: attempt._id.toString() },
      dedupeKey: `quiz-result:${attempt._id.toString()}`,
      allowSelf: true,
    });
    const feedback = questions.map((question) => ({
      questionId: question._id.toString(),
      correctIndex: question.answerIndex,
      explanation: question.explanation,
      correct: selections.get(question._id.toString()) === question.answerIndex,
    }));
    return {
      attempt: { id: attempt._id.toString(), score, tagScores },
      feedback,
      recommendations: await this.recommendations.forUser(user),
    };
  }
}
