import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Course } from '../../courses/schemas/course.schema';
import { Tag } from '../../database/schemas/tag.schema';
import { AssessmentHistoryQueryDto } from '../dto/assessment-history.dto';
import { QuizAttempt } from '../schemas/quiz-attempt.schema';
import { Quiz } from '../schemas/quiz.schema';
import {
  isAssessmentScore,
  summarizeAssessments,
  validTagScores,
} from '../utils/assessment-analytics';

type StoredAttempt = {
  _id: Types.ObjectId;
  quizId?: Types.ObjectId;
  score?: unknown;
  tagScores?: unknown;
  createdAt?: Date;
};

@Injectable()
export class AssessmentAnalyticsService {
  constructor(
    @InjectModel(QuizAttempt.name)
    private readonly attempts: Model<QuizAttempt>,
    @InjectModel(Quiz.name) private readonly quizzes: Model<Quiz>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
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
}
