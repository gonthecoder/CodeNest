import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type ClientSession, Model, Types } from 'mongoose';
import { User } from '../../auth/schemas/user.schema';
import { AccountUnavailableException } from '../../common/exceptions';
import { DIFFICULTIES, type Level } from '../../common/types/domain.types';
import { Course } from '../../courses/schemas/course.schema';
import { Tag } from '../../database/schemas/tag.schema';
import { AssessmentHistoryQueryDto } from '../dto/assessment-history.dto';
import { QuestionBankItem } from '../schemas/question-bank-item.schema';
import { QuizAttempt } from '../schemas/quiz-attempt.schema';
import { Quiz } from '../schemas/quiz.schema';
import {
  isAssessmentScore,
  summarizeAssessments,
  validTagScores,
} from '../utils/assessment-analytics';
import {
  calculateProvisionalProgressGuidance,
  calculateProvisionalSkillEstimate,
  MIN_DISTINCT_QUESTIONS,
  PracticeAnswer,
  SKILL_ESTIMATE_POLICY_VERSION,
} from '../utils/provisional-skill-estimate';

type StoredAttempt = {
  _id: Types.ObjectId;
  quizId?: Types.ObjectId;
  score?: unknown;
  tagScores?: unknown;
  createdAt?: Date;
};

type StoredPracticeQuiz = Pick<Quiz, 'tagIds' | 'tutorId' | 'questionIds'> & {
  _id: Types.ObjectId;
  updatedAt: Date;
};
type PracticeQuestion = Pick<
  QuestionBankItem,
  'tagId' | 'tutorId' | 'difficulty' | 'answerIndex' | 'options' | 'stem'
> & { _id: Types.ObjectId; updatedAt: Date };
type PracticeQuiz = {
  topicId: string;
  metadataUpdatedAt: number;
  questions: ReadonlyMap<string, PracticeQuestion>;
};
type EstimateAttempt = StoredAttempt & { answers?: QuizAttempt['answers'] };
type TopicPracticeEvidence = {
  topicName: string;
  practiceQuizzes: [string, PracticeQuiz][];
  questionDifficulties: Map<string, Level>;
  answers: Map<string, PracticeAnswer & { attemptId: string }>;
  lastEvidenceAt: Date | null;
};

const MAX_ESTIMATE_ATTEMPTS = 1000;
const validDate = (value: unknown): value is Date =>
  value instanceof Date && Number.isFinite(value.getTime());

function validPracticeQuestion(question: PracticeQuestion) {
  const { stem, options, answerIndex, difficulty, updatedAt } = question;
  if (
    !validDate(updatedAt) ||
    !DIFFICULTIES.includes(difficulty) ||
    typeof stem !== 'string' ||
    stem.trim().length < 8 ||
    stem.trim().length > 1200 ||
    !Array.isArray(options) ||
    options.length !== 4 ||
    !Number.isInteger(answerIndex) ||
    answerIndex < 0 ||
    answerIndex >= options.length
  )
    return false;
  const normalized = options.map((option) =>
    typeof option === 'string' ? option.trim().toLowerCase() : '',
  );
  return (
    normalized.every((option) => option.length > 0 && option.length <= 300) &&
    new Set(normalized).size === options.length
  );
}

@Injectable()
export class AssessmentAnalyticsService {
  constructor(
    @InjectModel(QuizAttempt.name)
    private readonly attempts: Model<QuizAttempt>,
    @InjectModel(Quiz.name) private readonly quizzes: Model<Quiz>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(QuestionBankItem.name)
    private readonly questions: Model<QuestionBankItem>,
    @InjectModel(User.name) private readonly users: Model<User>,
  ) {}

  private async activeTags(session?: ClientSession) {
    const query = this.tags.find({ active: true }).select('_id name slug');
    if (session) query.session(session);
    const tags = await query.lean();
    return tags.map((tag) => ({
      _id: tag._id.toString(),
      name: tag.name,
      slug: tag.slug,
    }));
  }

  async history(userId: string, query: AssessmentHistoryQueryDto) {
    const filter = { studentId: userId };
    const [records, total] = await Promise.all([
      this.attempts
        .find(filter)
        .select('_id quizId score tagScores createdAt')
        .sort({ createdAt: -1, _id: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean<StoredAttempt[]>(),
      this.attempts.countDocuments(filter),
    ]);
    const quizIds = records.flatMap((record) =>
      record.quizId && Types.ObjectId.isValid(record.quizId)
        ? [record.quizId]
        : [],
    );
    const [quizzes, tags] = await Promise.all([
      quizIds.length
        ? this.quizzes
            .find({ _id: { $in: quizIds } })
            .select('_id title courseId')
            .lean()
        : [],
      records.length ? this.activeTags() : [],
    ]);
    const courseIds = quizzes.flatMap((quiz) =>
      quiz.courseId && Types.ObjectId.isValid(quiz.courseId)
        ? [quiz.courseId]
        : [],
    );
    const courses = courseIds.length
      ? await this.courses
          .find({ _id: { $in: courseIds } })
          .select('_id title')
          .lean()
      : [];
    const quizById = new Map(
      quizzes.map((quiz) => [quiz._id.toString(), quiz]),
    );
    const courseById = new Map(
      courses.map((course) => [course._id.toString(), course]),
    );
    const tagById = new Map(tags.map((tag) => [tag._id, tag]));
    return {
      items: records.map((record) => {
        const quizId = record.quizId?.toString() || null;
        const quiz = quizId ? quizById.get(quizId) : undefined;
        const course = quiz?.courseId
          ? courseById.get(quiz.courseId.toString())
          : undefined;
        return {
          id: record._id.toString(),
          quiz: { id: quizId, title: quiz?.title || 'Assessment' },
          course: course
            ? { id: course._id.toString(), title: course.title }
            : null,
          score: isAssessmentScore(record.score) ? record.score : null,
          tagScores: validTagScores(record.tagScores).flatMap(
            ([tagId, score]) => {
              const tag = tagById.get(tagId);
              return tag ? [{ tag, score }] : [];
            },
          ),
          createdAt: record.createdAt,
        };
      }),
      page: query.page,
      total,
      pageCount: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  async performance(userId: string) {
    const tags = await this.activeTags();
    const cursor = this.attempts
      .find({ studentId: userId })
      .select('score tagScores')
      .sort({ createdAt: -1, _id: -1 })
      .lean()
      .cursor();
    try {
      return { assessmentSummary: await summarizeAssessments(cursor, tags) };
    } finally {
      await cursor.close();
    }
  }

  async skillEstimates(userId: string) {
    const [user, tags] = await Promise.all([
      this.users
        .findOne({ _id: userId, deactivated: false, emailVerified: true })
        .select('skillLevel')
        .lean(),
      this.activeTags(),
    ]);
    if (!user) throw new AccountUnavailableException();

    const practiceQuizzes = await this.practiceQuizzes(tags.map((tag) => tag._id));
    const topics = this.practiceEvidenceByTopic(tags, practiceQuizzes);
    const scanLimited = await this.scanEvidence(userId, practiceQuizzes, topics);
    return {
      selfReportedLevel: DIFFICULTIES.includes(user.skillLevel)
        ? user.skillLevel
        : null,
      policyVersion: SKILL_ESTIMATE_POLICY_VERSION,
      topics: [...topics.entries()]
        .map(([topicId, topic]) => {
          const estimate = calculateProvisionalSkillEstimate(
            topic.answers,
            topic.practiceQuizzes.length > 0,
            scanLimited && topic.answers.size < topic.questionDifficulties.size,
          );
          const unseen = { beginner: 0, intermediate: 0, advanced: 0 };
          for (const [questionId, difficulty] of topic.questionDifficulties) {
            if (!topic.answers.has(questionId)) unseen[difficulty]++;
          }
          const guidance = calculateProvisionalProgressGuidance(
            estimate,
            unseen,
          );
          const targetDifficulty = guidance.requirements?.targetDifficulty;

          let practiceQuizId: string | null = null;
          let targetPracticeQuizId: string | null = null;
          let mostUnseen = -1;
          let mostMatchingUnseen = 0;
          let mostMatchingAtTarget = 0;
          for (const [quizId, quiz] of topic.practiceQuizzes) {
            let unused = 0;
            let unusedAtTarget = 0;
            for (const [questionId, question] of quiz.questions) {
              if (topic.answers.has(questionId)) continue;
              unused++;
              if (question.difficulty === targetDifficulty) unusedAtTarget++;
            }
            if (unused > mostUnseen) {
              practiceQuizId = quizId;
              mostUnseen = unused;
            }
            if (
              unusedAtTarget > 0 &&
              (unused > mostMatchingUnseen ||
                (unused === mostMatchingUnseen &&
                  unusedAtTarget > mostMatchingAtTarget))
            ) {
              targetPracticeQuizId = quizId;
              mostMatchingUnseen = unused;
              mostMatchingAtTarget = unusedAtTarget;
            }
          }

          const needsTargetPractice =
            (guidance.bestCaseNewTargetDifficultyQuestionsNeeded ?? 0) > 0;
          return {
            topicId,
            topicName: topic.topicName,
            practiceQuizId,
            lastEvidenceAt: topic.lastEvidenceAt?.toISOString() ?? null,
            ...estimate,
            progressGuidance: {
              ...guidance,
              suggestedPracticeQuizId:
                targetDifficulty &&
                guidance.availableUnseenEligibleQuestions !== null &&
                mostUnseen > 0
                  ? ((needsTargetPractice ? targetPracticeQuizId : null) ??
                    practiceQuizId)
                  : null,
            },
          };
        })
        .sort(
          (a, b) =>
            a.topicName.localeCompare(b.topicName) ||
            a.topicId.localeCompare(b.topicId),
        ),
    };
  }

  async skillEstimateImprovement(
    userId: string,
    quizId: string,
    attemptId: Types.ObjectId,
    session: ClientSession,
  ) {
    const tags = await this.activeTags(session);
    const quizzes = await this.practiceQuizzes(tags.map((tag) => tag._id), session);
    const quiz = quizzes.get(quizId);
    if (!quiz) return null;
    const { topicId } = quiz;
    const topics = this.practiceEvidenceByTopic(
      tags.filter((tag) => tag._id === topicId),
      quizzes,
    );
    const next = topics.get(topicId)!;
    const limitedAfter = await this.scanEvidence(userId, quizzes, topics, session);
    const nextLevel = calculateProvisionalSkillEstimate(
      next.answers,
      true,
      limitedAfter && next.answers.size < next.questionDifficulties.size,
    ).provisionalLevel;
    if (
      !nextLevel ||
      ![...next.answers.values()].some((answer) => answer.attemptId === String(attemptId))
    ) return null;

    const before: TopicPracticeEvidence = {
      ...next,
      answers: new Map(),
      lastEvidenceAt: null,
    };
    topics.set(topicId, before);
    const limitedBefore = await this.scanEvidence(userId, quizzes, topics, session, attemptId);
    if (
      (limitedBefore && before.answers.size < before.questionDifficulties.size) ||
      next.answers.size <= before.answers.size
    ) return null;
    // A backdated submission can replace an earlier answer without adding trustworthy evidence.
    for (const [questionId, answer] of before.answers)
      if (next.answers.get(questionId)?.attemptId !== answer.attemptId) return null;

    const previousLevel = calculateProvisionalSkillEstimate(before.answers, true).provisionalLevel;
    if (previousLevel !== (nextLevel === 'beginner' ? null : 'beginner'))
      return null;
    return { topicId, topicName: next.topicName, previousLevel, nextLevel };
  }

  private practiceEvidenceByTopic(
    tags: { _id: string; name: string }[],
    practiceQuizzes: ReadonlyMap<string, PracticeQuiz>,
  ) {
    const topics = new Map<string, TopicPracticeEvidence>(
      tags.map((tag) => [
        tag._id,
        {
          topicName: tag.name,
          practiceQuizzes: [],
          questionDifficulties: new Map(),
          answers: new Map(),
          lastEvidenceAt: null,
        },
      ]),
    );
    for (const [quizId, quiz] of practiceQuizzes) {
      const topic = topics.get(quiz.topicId);
      if (!topic) continue;
      topic.practiceQuizzes.push([quizId, quiz]);
      for (const [questionId, question] of quiz.questions)
        topic.questionDifficulties.set(questionId, question.difficulty);
    }
    return topics;
  }

  private async scanEvidence(
    userId: string,
    practiceQuizzes: ReadonlyMap<string, PracticeQuiz>,
    topics: ReadonlyMap<string, TopicPracticeEvidence>,
    session?: ClientSession,
    excludeAttemptId?: Types.ObjectId,
  ) {
    if (!practiceQuizzes.size) return false;
    const query = this.attempts
      .find({
        studentId: userId,
        quizId: { $in: [...practiceQuizzes.keys()] },
        createdAt: { $type: 'date' },
        ...(excludeAttemptId ? { _id: { $ne: excludeAttemptId } } : {}),
      })
      .select('_id quizId answers score tagScores createdAt')
      .sort({ createdAt: 1, _id: 1 })
      .limit(MAX_ESTIMATE_ATTEMPTS + 1)
      .maxTimeMS(5000);
    if (session) query.session(session);
    const cursor = query.lean<EstimateAttempt[]>().cursor();
    let scanned = 0;
    try {
      // shortcut: cap owner history reads, revisit if high-volume learners hit it.
      for await (const attempt of cursor) {
        if (scanned++ === MAX_ESTIMATE_ATTEMPTS) return true;
        const quiz = practiceQuizzes.get(String(attempt.quizId));
        if (!quiz || !validDate(attempt.createdAt)) continue;
        const topic = topics.get(quiz.topicId);
        if (!topic || topic.answers.size === topic.questionDifficulties.size) continue;
        const answers = this.practiceAnswers(attempt, quiz);
        if (!answers) continue;
        const attemptId = String(attempt._id);
        for (const [questionId, answer] of answers) {
          if (topic.answers.has(questionId)) continue;
          topic.answers.set(questionId, { ...answer, attemptId });
          topic.lastEvidenceAt = attempt.createdAt;
        }
      }
    } finally {
      await cursor.close();
    }
    return false;
  }

  private async practiceQuizzes(topicIds: string[], session?: ClientSession) {
    const eligible = new Map<string, PracticeQuiz>();
    if (!topicIds.length) return eligible;
    const quizQuery = this.quizzes
      .find({
        published: true,
        tagIds: { $in: topicIds, $size: 1 },
        [`questionIds.${MIN_DISTINCT_QUESTIONS - 1}`]: { $exists: true },
      })
      .select('_id tutorId tagIds questionIds updatedAt')
      .sort({ _id: 1 })
      .maxTimeMS(5000);
    if (session) quizQuery.session(session);
    const quizzes = await quizQuery.lean<StoredPracticeQuiz[]>();
    const ids = [
      ...new Set(
        quizzes.flatMap((quiz) =>
          Array.isArray(quiz.questionIds) ? quiz.questionIds.map(String) : [],
        ),
      ),
    ].filter((id) => Types.ObjectId.isValid(id));
    const byId = new Map<string, PracticeQuestion>();
    for (let i = 0; i < ids.length; i += 500) {
      const questionQuery = this.questions
        .find({
          _id: { $in: ids.slice(i, i + 500) },
          status: 'approved',
          source: { $in: ['manual', 'seed'] },
        })
        .select(
          '_id tutorId tagId difficulty answerIndex options stem updatedAt',
        )
        .maxTimeMS(5000);
      if (session) questionQuery.session(session);
      const questions = await questionQuery.lean<PracticeQuestion[]>();
      for (const question of questions) {
        if (validPracticeQuestion(question))
          byId.set(String(question._id), question);
      }
    }
    const active = new Set(topicIds);
    for (const quiz of quizzes) {
      const topicId = String(quiz.tagIds?.[0]);
      if (
        quiz.tagIds?.length !== 1 ||
        !active.has(topicId) ||
        !validDate(quiz.updatedAt) ||
        !Types.ObjectId.isValid(String(quiz.tutorId)) ||
        !Array.isArray(quiz.questionIds)
      )
        continue;
      const questions = new Map<string, PracticeQuestion>();
      let metadataUpdatedAt = quiz.updatedAt.getTime();
      for (const id of quiz.questionIds.map(String)) {
        const question = byId.get(id);
        if (
          !question ||
          String(question.tagId) !== topicId ||
          String(question.tutorId) !== String(quiz.tutorId)
        )
          break;
        questions.set(id, question);
        metadataUpdatedAt = Math.max(
          metadataUpdatedAt,
          question.updatedAt.getTime(),
        );
      }
      if (
        questions.size >= MIN_DISTINCT_QUESTIONS &&
        questions.size === quiz.questionIds.length
      )
        eligible.set(String(quiz._id), {
          topicId,
          questions,
          metadataUpdatedAt,
        });
    }
    return eligible;
  }

  private practiceAnswers(attempt: EstimateAttempt, quiz: PracticeQuiz) {
    // shortcut: timestamps conservatively exclude older attempts until item versions are available.
    if (
      !validDate(attempt.createdAt) ||
      attempt.createdAt.getTime() < quiz.metadataUpdatedAt ||
      !Array.isArray(attempt.answers) ||
      attempt.answers.length !== quiz.questions.size
    )
      return null;

    const answers = new Map<string, PracticeAnswer>();
    let correct = 0;
    for (const selection of attempt.answers) {
      const questionId = String(selection?.questionId);
      const question = quiz.questions.get(questionId);
      const index = selection?.answerIndex;
      if (
        !question ||
        answers.has(questionId) ||
        !Number.isInteger(index) ||
        index < 0 ||
        index >= question.options.length
      )
        return null;
      const answer = {
        difficulty: question.difficulty,
        correct: index === question.answerIndex,
      };
      if (answer.correct) correct++;
      answers.set(questionId, answer);
    }
    const score = Math.round((correct / answers.size) * 100);
    const tagScores = validTagScores(attempt.tagScores);
    return score === attempt.score &&
      tagScores.length === 1 &&
      tagScores[0][0] === quiz.topicId &&
      tagScores[0][1] === score
      ? answers
      : null;
  }
}
