import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User } from '../../auth/schemas/user.schema';
import { AccountUnavailableException } from '../../common/exceptions';
import { DIFFICULTIES } from '../../common/types/domain.types';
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

  private async activeTags() {
    const tags = await this.tags
      .find({ active: true })
      .select('_id name slug')
      .lean();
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

    const topics = new Map(
      tags.map((tag) => [
        tag._id,
        {
          topicName: tag.name,
          practiceQuizId: null as string | null,
          unusedQuestions: -1,
          questionIds: new Set<string>(),
          answers: new Map<string, PracticeAnswer>(),
          lastEvidenceAt: null as Date | null,
        },
      ]),
    );
    const practiceQuizzes = await this.practiceQuizzes([...topics.keys()]);
    for (const quiz of practiceQuizzes.values()) {
      const topic = topics.get(quiz.topicId)!;
      for (const questionId of quiz.questions.keys())
        topic.questionIds.add(questionId);
    }

    let scanLimited = false;
    if (practiceQuizzes.size > 0) {
      const cursor = this.attempts
        .find({
          studentId: userId,
          quizId: { $in: [...practiceQuizzes.keys()] },
          createdAt: { $type: 'date' },
        })
        .select('_id quizId answers score tagScores createdAt')
        .sort({ createdAt: 1, _id: 1 })
        .limit(MAX_ESTIMATE_ATTEMPTS + 1)
        .maxTimeMS(5000)
        .lean<EstimateAttempt[]>()
        .cursor();
      let scanned = 0;
      try {
        // shortcut: cap owner history reads, revisit if high-volume learners hit it.
        for await (const attempt of cursor) {
          if (scanned++ === MAX_ESTIMATE_ATTEMPTS) {
            scanLimited = true;
            break;
          }
          const quiz = practiceQuizzes.get(String(attempt.quizId));
          if (!quiz || !validDate(attempt.createdAt)) continue;
          const topic = topics.get(quiz.topicId)!;
          if (topic.answers.size === topic.questionIds.size) continue;
          const answers = this.practiceAnswers(attempt, quiz);
          if (!answers) continue;
          for (const [questionId, answer] of answers) {
            if (topic.answers.has(questionId)) continue;
            topic.answers.set(questionId, answer);
            topic.lastEvidenceAt = attempt.createdAt;
          }
        }
      } finally {
        await cursor.close();
      }
    }
    for (const [quizId, quiz] of practiceQuizzes) {
      const topic = topics.get(quiz.topicId)!;
      let unused = 0;
      for (const id of quiz.questions.keys())
        if (!topic.answers.has(id)) unused++;
      if (unused > topic.unusedQuestions) {
        topic.practiceQuizId = quizId;
        topic.unusedQuestions = unused;
      }
    }

    return {
      selfReportedLevel: DIFFICULTIES.includes(user.skillLevel)
        ? user.skillLevel
        : null,
      policyVersion: SKILL_ESTIMATE_POLICY_VERSION,
      topics: [...topics.entries()]
        .map(([topicId, topic]) => ({
          topicId,
          topicName: topic.topicName,
          practiceQuizId: topic.practiceQuizId,
          lastEvidenceAt: topic.lastEvidenceAt?.toISOString() ?? null,
          ...calculateProvisionalSkillEstimate(
            topic.answers,
            topic.practiceQuizId !== null,
            scanLimited && topic.answers.size < topic.questionIds.size,
          ),
        }))
        .sort(
          (a, b) =>
            a.topicName.localeCompare(b.topicName) ||
            a.topicId.localeCompare(b.topicId),
        ),
    };
  }

  private async practiceQuizzes(topicIds: string[]) {
    const eligible = new Map<string, PracticeQuiz>();
    if (!topicIds.length) return eligible;
    const quizzes = await this.quizzes
      .find({
        published: true,
        tagIds: { $in: topicIds, $size: 1 },
        [`questionIds.${MIN_DISTINCT_QUESTIONS - 1}`]: { $exists: true },
      })
      .select('_id tutorId tagIds questionIds updatedAt')
      .sort({ _id: 1 })
      .maxTimeMS(5000)
      .lean<StoredPracticeQuiz[]>();
    const ids = [
      ...new Set(
        quizzes.flatMap((quiz) =>
          Array.isArray(quiz.questionIds) ? quiz.questionIds.map(String) : [],
        ),
      ),
    ].filter((id) => Types.ObjectId.isValid(id));
    const byId = new Map<string, PracticeQuestion>();
    for (let i = 0; i < ids.length; i += 500) {
      const questions = await this.questions
        .find({
          _id: { $in: ids.slice(i, i + 500) },
          status: 'approved',
          source: { $in: ['manual', 'seed'] },
        })
        .select(
          '_id tutorId tagId difficulty answerIndex options stem updatedAt',
        )
        .maxTimeMS(5000)
        .lean<PracticeQuestion[]>();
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
