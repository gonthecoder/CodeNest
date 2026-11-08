import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, Types } from 'mongoose';
import { QuizAttempt } from '../../assessment/schemas/quiz-attempt.schema';
import { Quiz } from '../../assessment/schemas/quiz.schema';
import {
  isAssessmentScore,
  validTagScores,
} from '../../assessment/utils/assessment-analytics';
import { AuthUser } from '../../common';
import { Tag } from '../../database/schemas/tag.schema';
import { Course } from '../schemas/course.schema';
import { Enrolment } from '../schemas/enrolment.schema';
import { LessonProgress } from '../schemas/lesson-progress.schema';
import { Payment } from '../schemas/payment.schema';
import { summarizeLessonProgress } from '../utils/learning-progress';
import { confirmedSandboxPayment } from '../utils/sandbox-payment-revenue';
import { CourseStudentReviewsService } from './course-student-reviews.service';

const enrolledLearners: PipelineStage[] = [
  {
    $lookup: {
      from: 'enrolments',
      let: { userId: '$userId', courseId: '$courseId' },
      pipeline: [
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ['$userId', '$$userId'] },
                { $eq: ['$courseId', '$$courseId'] },
              ],
            },
          },
        },
        { $project: { _id: 1 } },
        { $limit: 1 },
      ],
      as: 'enrolment',
    },
  },
  { $match: { 'enrolment.0': { $exists: true } } },
];

const completionRate = (completed: number, eligible: number) =>
  eligible ? Math.round((completed / eligible) * 1000) / 10 : null;

type EnrolmentTotals = {
  summary: { uniqueStudents: number; totalEnrollments: number }[];
  courses: { _id: Types.ObjectId; enrollments: number }[];
};
type CompletedLessons = {
  courseId: Types.ObjectId;
  lessonIds: Types.ObjectId[];
};
type SelectedAttempt = {
  courseId: Types.ObjectId;
  score: unknown;
  tagScores?: unknown;
};

@Injectable()
export class TutorAnalyticsService {
  constructor(
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    @InjectModel(LessonProgress.name)
    private readonly lessonProgress: Model<LessonProgress>,
    @InjectModel(Quiz.name) private readonly quizzes: Model<Quiz>,
    @InjectModel(QuizAttempt.name)
    private readonly attempts: Model<QuizAttempt>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    private readonly studentReviews: CourseStudentReviewsService,
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
  ) {}

  private async completedByCourse(
    courseIds: Types.ObjectId[],
    lessons: Map<string, string[]>,
  ) {
    const counts = new Map<string, number>();
    const cursor = this.lessonProgress
      .aggregate([
        {
          $match: {
            courseId: { $in: courseIds },
            completed: true,
            $expr: {
              $and: [
                { $eq: [{ $type: '$courseId' }, 'objectId'] },
                { $eq: [{ $type: '$userId' }, 'objectId'] },
                { $eq: [{ $type: '$lessonId' }, 'objectId'] },
                { $eq: [{ $type: '$completed' }, 'bool'] },
              ],
            },
          },
        },
        {
          $group: {
            _id: { courseId: '$courseId', userId: '$userId' },
            lessonIds: { $addToSet: '$lessonId' },
          },
        },
        {
          $project: {
            _id: 0,
            courseId: '$_id.courseId',
            userId: '$_id.userId',
            lessonIds: 1,
          },
        },
        ...enrolledLearners,
        { $project: { _id: 0, courseId: 1, lessonIds: 1 } },
      ])
      .cursor<CompletedLessons>();
    try {
      for await (const group of cursor) {
        const courseId = group.courseId.toString();
        const summary = summarizeLessonProgress(
          lessons.get(courseId) || [],
          group.lessonIds.map((lessonId) => ({ lessonId, completed: true })),
        );
        if (summary.status === 'COMPLETED')
          counts.set(courseId, (counts.get(courseId) || 0) + 1);
      }
    } finally {
      await cursor.close();
    }
    return counts;
  }

  private async quizPerformance(courseIds: Types.ObjectId[], user: AuthUser) {
    const [quizzes, tags] = await Promise.all([
      this.quizzes
        .find({
          tutorId: user.id,
          courseId: { $in: courseIds },
          $expr: {
            $and: [
              { $eq: [{ $type: '$tutorId' }, 'objectId'] },
              { $eq: [{ $type: '$courseId' }, 'objectId'] },
            ],
          },
        })
        .select('_id courseId')
        .lean(),
      this.tags.find({ active: true }).select('_id name').lean(),
    ]);
    const courses = new Map<string, { sum: number; count: number }>();
    const topics = new Map<string, { sum: number; count: number }>();
    const tagById = new Map(tags.map((tag) => [tag._id.toString(), tag]));
    let scoreSum = 0;
    let quizAttemptCount = 0;
    if (quizzes.length) {
      const cursor = this.attempts
        .aggregate([
          {
            $match: {
              quizId: { $in: quizzes.map((quiz) => quiz._id) },
              score: { $gte: 0, $lte: 100 },
              // Whole-field type excludes arrays containing otherwise valid numbers.
              $expr: {
                $and: [
                  { $eq: [{ $type: '$quizId' }, 'objectId'] },
                  { $eq: [{ $type: '$studentId' }, 'objectId'] },
                  { $in: [{ $type: '$score' }, ['double', 'int', 'long']] },
                ],
              },
            },
          },
          { $sort: { quizId: 1, studentId: 1, createdAt: -1, _id: -1 } },
          {
            $group: {
              _id: { quizId: '$quizId', studentId: '$studentId' },
              score: { $first: '$score' },
              tagScores: { $first: '$tagScores' },
            },
          },
          {
            $lookup: {
              from: 'quizzes',
              localField: '_id.quizId',
              foreignField: '_id',
              pipeline: [{ $project: { courseId: 1 } }],
              as: 'quiz',
            },
          },
          { $unwind: '$quiz' },
          {
            $project: {
              _id: 0,
              userId: '$_id.studentId',
              courseId: '$quiz.courseId',
              score: 1,
              tagScores: 1,
            },
          },
          ...enrolledLearners,
          { $project: { _id: 0, courseId: 1, score: 1, tagScores: 1 } },
        ])
        .cursor<SelectedAttempt>();
      try {
        for await (const attempt of cursor) {
          if (!isAssessmentScore(attempt.score)) continue;
          scoreSum += attempt.score;
          quizAttemptCount++;
          const courseId = attempt.courseId.toString();
          const course = courses.get(courseId) || { sum: 0, count: 0 };
          course.sum += attempt.score;
          course.count++;
          courses.set(courseId, course);
          for (const [tagId, score] of validTagScores(attempt.tagScores)) {
            if (!tagById.has(tagId)) continue;
            const topic = topics.get(tagId) || { sum: 0, count: 0 };
            topic.sum += score;
            topic.count++;
            topics.set(tagId, topic);
          }
        }
      } finally {
        await cursor.close();
      }
    }
    return {
      averageQuizScore: quizAttemptCount
        ? Math.round(scoreSum / quizAttemptCount)
        : null,
      quizAttemptCount,
      courses,
      topics: [...topics]
        .map(([topicId, value]) => ({
          topicId,
          name: tagById.get(topicId)!.name,
          averageScore: Math.round(value.sum / value.count),
          attemptCount: value.count,
        }))
        .sort(
          (left, right) =>
            right.averageScore - left.averageScore ||
            left.topicId.localeCompare(right.topicId),
        ),
    };
  }

  async overview(user: AuthUser) {
    const ownedCourses = await this.courses
      .find({
        tutorId: user.id,
        $expr: { $eq: [{ $type: '$tutorId' }, 'objectId'] },
      })
      .select('_id title status modules.lessons._id')
      .sort({ updatedAt: -1, _id: -1 })
      .lean();
    if (!ownedCourses.length)
      return {
        summary: {
          totalCourses: 0,
          uniqueStudents: 0,
          totalEnrollments: 0,
          eligibleEnrollments: 0,
          completedEnrollments: 0,
          completionRate: null,
          averageQuizScore: null,
          quizAttemptCount: 0,
          averageRating: null,
          reviewCount: 0,
          tutorRevenueVnd: 0,
        },
        courses: [],
        topics: [],
        recentReviews: [],
      };
    const courseIds = ownedCourses.map((course) => course._id);
    const lessons = new Map(
      ownedCourses.map((course) => [
        course._id.toString(),
        course.modules
          .flatMap((module) => module.lessons)
          .flatMap((lesson) => (lesson._id ? [lesson._id.toString()] : [])),
      ]),
    );
    const [groups, completed, quiz, ratings, revenue] = await Promise.all([
      this.enrolments.aggregate<EnrolmentTotals>([
        {
          $match: {
            courseId: { $in: courseIds },
            $expr: {
              $and: [
                { $eq: [{ $type: '$userId' }, 'objectId'] },
                { $eq: [{ $type: '$courseId' }, 'objectId'] },
              ],
            },
          },
        },
        {
          $facet: {
            courses: [
              { $group: { _id: '$courseId', enrollments: { $sum: 1 } } },
            ],
            summary: [
              { $group: { _id: '$userId', enrollments: { $sum: 1 } } },
              {
                $group: {
                  _id: null,
                  uniqueStudents: { $sum: 1 },
                  totalEnrollments: { $sum: '$enrollments' },
                },
              },
            ],
          },
        },
      ]),
      this.completedByCourse(courseIds, lessons),
      this.quizPerformance(courseIds, user),
      this.studentReviews.analytics(courseIds.map(String)),
      this.payments.aggregate<{ _id: Types.ObjectId; amount: number }>([
        {
          $match: {
            ...confirmedSandboxPayment,
            tutorId: new Types.ObjectId(user.id),
            courseId: { $in: courseIds },
          },
        },
        {
          $group: { _id: '$courseId', amount: { $sum: '$tutorRevenueVnd' } },
        },
      ]),
    ]);
    const enrolments = new Map(
      groups[0]?.courses.map((row) => [row._id.toString(), row.enrollments]),
    );
    const courseRevenue = new Map(
      revenue.map(({ _id, amount }) => [_id.toString(), amount]),
    );
    const courses = ownedCourses.map((course) => {
      const courseId = course._id.toString();
      const enrollments = enrolments.get(courseId) || 0;
      const eligibleEnrollments = lessons.get(courseId)?.length
        ? enrollments
        : 0;
      const completedEnrollments = completed.get(courseId) || 0;
      const performance = quiz.courses.get(courseId);
      return {
        courseId,
        title: course.title,
        status: course.status,
        enrollments,
        eligibleEnrollments,
        completedEnrollments,
        completionRate: completionRate(
          completedEnrollments,
          eligibleEnrollments,
        ),
        averageQuizScore: performance
          ? Math.round(performance.sum / performance.count)
          : null,
        quizAttemptCount: performance?.count || 0,
        tutorRevenueVnd: courseRevenue.get(courseId) ?? 0,
        ...(ratings.courses.get(courseId) || {
          averageRating: null,
          reviewCount: 0,
        }),
      };
    });
    const eligibleEnrollments = courses.reduce(
      (sum, course) => sum + course.eligibleEnrollments,
      0,
    );
    const completedEnrollments = courses.reduce(
      (sum, course) => sum + course.completedEnrollments,
      0,
    );
    return {
      summary: {
        totalCourses: courses.length,
        uniqueStudents: groups[0]?.summary[0]?.uniqueStudents || 0,
        totalEnrollments: groups[0]?.summary[0]?.totalEnrollments || 0,
        eligibleEnrollments,
        completedEnrollments,
        completionRate: completionRate(
          completedEnrollments,
          eligibleEnrollments,
        ),
        averageQuizScore: quiz.averageQuizScore,
        quizAttemptCount: quiz.quizAttemptCount,
        tutorRevenueVnd: courses.reduce(
          (sum, course) => sum + course.tutorRevenueVnd,
          0,
        ),
        ...ratings.summary,
      },
      courses,
      topics: quiz.topics,
      recentReviews: ratings.recentReviews,
    };
  }
}
