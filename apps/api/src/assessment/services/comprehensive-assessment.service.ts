import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import {
  type ClientSession,
  type Connection,
  type Model,
  type Types,
} from 'mongoose';
import { User } from '../../auth/schemas/user.schema';
import { AccountUnavailableException } from '../../common/exceptions';
import { Tag } from '../../database/schemas/tag.schema';
import type {
  AssessmentHistoryQueryDto,
} from '../dto/assessment-history-query.dto';
import type { AttemptAnswerDto } from '../dto/attempt.dto';
import { ComprehensiveAssessmentAttempt } from '../schemas/comprehensive-assessment-attempt.schema';
import { QuestionBankItem } from '../schemas/question-bank-item.schema';
import {
  getOverallReadiness,
  gradeOverallAssessment,
  OVERALL_BLUEPRINT_VERSION,
  OVERALL_POLICY_VERSION,
  OVERALL_QUESTIONS_PER_TOPIC,
  OVERALL_RULES,
  OVERALL_TOPICS,
  OVERALL_TOPIC_SLUGS,
  OVERALL_TRACK,
  selectOverallQuestions,
  type SnapshotQuestion,
} from '../utils/comprehensive-assessment';

const ATTEMPT_DURATION_MS = 24 * 60 * 60 * 1000;

type StoredAttempt = ComprehensiveAssessmentAttempt & { _id: Types.ObjectId };

function achievement(attempt: StoredAttempt | null) {
  return attempt?.achievedAt
    ? {
        attemptId: String(attempt._id),
        achievedAt: attempt.achievedAt.toISOString(),
        trackId: attempt.trackId,
        policyVersion: attempt.policyVersion,
      }
    : null;
}

function attemptView(attempt: StoredAttempt, now = new Date()) {
  const metadata = {
    id: String(attempt._id),
    track: { id: attempt.trackId, title: attempt.trackTitle },
    blueprintVersion: attempt.blueprintVersion,
    policyVersion: attempt.policyVersion,
    rules: attempt.rules,
    startedAt: attempt.startedAt.toISOString(),
    expiresAt: attempt.expiresAt.toISOString(),
  };
  if (attempt.status === 'submitted') {
    if (!attempt.result || !attempt.submittedAt)
      throw new InternalServerErrorException(
        'Assessment result is unavailable.',
      );
    const { score, intermediate, topics, conditions, passed } = attempt.result;
    return {
      ...metadata,
      status: 'submitted' as const,
      submittedAt: attempt.submittedAt.toISOString(),
      passed,
      score,
      intermediate,
      topics,
      conditions,
      achievement: achievement(attempt),
    };
  }
  if (attempt.status === 'expired' || attempt.expiresAt <= now)
    return { ...metadata, status: 'expired' as const };
  return {
    ...metadata,
    status: 'in-progress' as const,
    questions: attempt.questions.map(({ id, topic, stem, options }) => ({
      id,
      topic,
      stem,
      options,
    })),
  };
}

@Injectable()
export class ComprehensiveAssessmentService {
  constructor(
    @InjectModel(ComprehensiveAssessmentAttempt.name)
    private readonly attempts: Model<ComprehensiveAssessmentAttempt>,
    @InjectModel(QuestionBankItem.name)
    private readonly questions: Model<QuestionBankItem>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async summary(ownerId: string) {
    const scope = { ownerId, trackId: OVERALL_TRACK.id };
    const policyScope = { ...scope, policyVersion: OVERALL_POLICY_VERSION };
    const [bank, active, latest, earned] = await Promise.all([
      this.eligibleBank(),
      this.attempts
        .findOne({
          ...policyScope,
          status: 'in-progress',
          expiresAt: { $gt: new Date() },
        })
        .select('_id')
        .lean(),
      this.attempts
        .findOne({ ...scope, status: 'submitted' })
        .sort({ submittedAt: -1, _id: -1 })
        .lean(),
      this.attempts
        .findOne({ ...policyScope, achievedAt: { $type: 'date' } })
        .lean(),
    ]);
    const readiness = getOverallReadiness(bank);
    return {
      track: OVERALL_TRACK,
      blueprintVersion: OVERALL_BLUEPRINT_VERSION,
      policyVersion: OVERALL_POLICY_VERSION,
      topics: OVERALL_TOPICS.map(({ name }) => name),
      questionCount: OVERALL_TOPICS.length * OVERALL_QUESTIONS_PER_TOPIC,
      rules: OVERALL_RULES,
      readiness: {
        ready: readiness.ready,
        shortages: readiness.topics.filter(
          ({ missingBeginner, missingIntermediate, missingTotal }) =>
            missingBeginner || missingIntermediate || missingTotal,
        ),
      },
      activeAttemptId: active ? String(active._id) : null,
      latestResult: latest ? attemptView(latest) : null,
      achievement: achievement(earned),
    };
  }

  async start(ownerId: string) {
    await this.attempts.init();
    return this.connection.transaction(
      async (session) => {
        await this.lockOwner(ownerId, session);
        const now = new Date();
        const scope = {
          ownerId,
          trackId: OVERALL_TRACK.id,
          policyVersion: OVERALL_POLICY_VERSION,
        };
        const active = await this.attempts
          .findOne({
            ...scope,
            status: 'in-progress',
          })
          .select('+questions')
          .session(session)
          .lean();
        if (active && active.expiresAt > now) return attemptView(active, now);

        const questions = selectOverallQuestions(
          await this.eligibleBank(session),
        );
        if (!questions)
          throw new ConflictException(
            'The question bank is not ready for this assessment.',
          );
        if (active)
          await this.attempts.updateOne(
            { _id: active._id, ...scope, status: 'in-progress' },
            { $set: { status: 'expired' } },
            { session },
          );

        const [attempt] = await this.attempts.create(
          [
            {
              ...scope,
              trackTitle: OVERALL_TRACK.title,
              blueprintVersion: OVERALL_BLUEPRINT_VERSION,
              rules: OVERALL_RULES,
              startedAt: now,
              expiresAt: new Date(now.getTime() + ATTEMPT_DURATION_MS),
              status: 'in-progress',
              questions,
            },
          ],
          { session },
        );
        return attemptView(attempt, now);
      },
      { readConcern: { level: 'snapshot' } },
    );
  }

  async get(ownerId: string, id: string) {
    const attempt = await this.attempts
      .findOne({ _id: id, ownerId })
      .select('+questions')
      .lean();
    if (!attempt) throw new NotFoundException('Assessment attempt not found.');
    return attemptView(attempt);
  }

  async submit(ownerId: string, id: string, choices: AttemptAnswerDto[]) {
    return this.connection.transaction(
      async (session) => {
        await this.lockOwner(ownerId, session);
        const now = new Date();
        const scope = { _id: id, ownerId };
        const attempt = await this.attempts
          .findOne(scope)
          .select('+questions')
          .session(session)
          .lean();
        if (!attempt)
          throw new NotFoundException('Assessment attempt not found.');
        if (attempt.status === 'submitted') return attemptView(attempt, now);
        if (attempt.status === 'expired' || attempt.expiresAt <= now)
          throw new ConflictException('This assessment attempt has expired.');
        const answers = new Map(
          choices.map(({ questionId, answerIndex }) => [
            questionId.toLowerCase(),
            answerIndex,
          ]),
        );
        if (
          choices.length !== attempt.questions.length ||
          answers.size !== attempt.questions.length ||
          attempt.questions.some(({ id: questionId, options }) => {
            const choice = answers.get(questionId);
            return (
              choice === undefined ||
              !Number.isInteger(choice) ||
              choice < 0 ||
              choice >= options.length
            );
          })
        )
          throw new BadRequestException(
            'Answer every assessment question exactly once.',
          );
        const result = gradeOverallAssessment(
          attempt.questions,
          answers,
          attempt.rules,
        );
        const earned =
          result.passed &&
          !(await this.attempts
            .exists({
              ownerId,
              trackId: attempt.trackId,
              policyVersion: attempt.policyVersion,
              achievedAt: { $type: 'date' },
            })
            .session(session));
        const submitted = await this.attempts
          .findOneAndUpdate(
            { ...scope, status: 'in-progress', expiresAt: { $gt: now } },
            {
              $set: {
                status: 'submitted',
                submittedAt: now,
                answers: Array.from(answers, ([questionId, answerIndex]) => ({
                  questionId,
                  answerIndex,
                })),
                result,
                ...(earned ? { achievedAt: now } : {}),
              },
            },
            { new: true, session, runValidators: true },
          )
          .lean();
        if (!submitted)
          throw new ConflictException('Assessment attempt has changed.');
        return attemptView(submitted, now);
      },
      { readConcern: { level: 'snapshot' } },
    );
  }

  async history(ownerId: string, { page, limit }: AssessmentHistoryQueryDto) {
    const scope = { ownerId, trackId: OVERALL_TRACK.id, status: 'submitted' };
    const [attempts, total] = await Promise.all([
      this.attempts
        .find(scope)
        .sort({ submittedAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      this.attempts.countDocuments(scope),
    ]);
    return {
      items: attempts.map((item) => attemptView(item)),
      page,
      total,
      pageCount: Math.max(1, Math.ceil(total / limit)),
    };
  }

  private async lockOwner(ownerId: string, session: ClientSession) {
    // clearLearningData takes the same owner write fence before deleting attempts.
    const owner = await this.users.updateOne(
      { _id: ownerId, deactivated: false, emailVerified: true },
      { $inc: { __v: 1 } },
      { session, timestamps: false },
    );
    if (!owner.matchedCount) throw new AccountUnavailableException();
  }

  private async eligibleBank(
    session?: ClientSession,
  ): Promise<SnapshotQuestion[]> {
    const tags = await this.tags
      .find({ active: true, slug: { $in: OVERALL_TOPIC_SLUGS } })
      .select('name slug')
      .session(session ?? null)
      .lean();
    const topics = new Map(
      tags.map(({ _id, slug, name }) => [String(_id), { slug, name }]),
    );
    const questions = await this.questions
      .find({
        tagId: { $in: tags.map(({ _id }) => _id) },
        source: 'manual',
        status: 'approved',
        difficulty: { $in: ['beginner', 'intermediate'] },
      })
      .select('tutorId tagId difficulty stem options answerIndex')
      .sort({ _id: 1 })
      .session(session ?? null)
      .lean();
    const owners = await this.users
      .find({
        _id: {
          $in: [
            ...new Set(questions.map(({ tutorId }) => String(tutorId))),
          ].filter((id) => /^[a-f0-9]{24}$/i.test(id)),
        },
        role: 'tutor',
        tutorApproval: 'approved',
        emailVerified: true,
        deactivated: false,
      })
      .select('_id')
      .session(session ?? null)
      .lean();
    const allowedOwners = new Set(owners.map(({ _id }) => String(_id)));
    return questions.flatMap(
      ({ _id, tagId, tutorId, difficulty, stem, options, answerIndex }) => {
        const topic = topics.get(String(tagId));
        if (
          !topic ||
          !allowedOwners.has(String(tutorId)) ||
          (difficulty !== 'beginner' && difficulty !== 'intermediate') ||
          !/^[a-f0-9]{24}$/i.test(String(_id))
        )
          return [];
        return [
          { id: String(_id), topic, difficulty, stem, options, answerIndex },
        ];
      },
    );
  }
}
