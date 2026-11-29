import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { QuizAttempt } from '../assessment/schemas/quiz-attempt.schema';
import { User } from '../auth/schemas/user.schema';
import { AuthUser } from '../common';
import { Course } from '../courses/schemas/course.schema';
import { Enrolment } from '../courses/schemas/enrolment.schema';
import { LessonProgress } from '../courses/schemas/lesson-progress.schema';
import { refId, scoreCandidate } from './recommendation.logic';

type ScoreBreakdown = {
  assessmentGap: number;
  tagMatch: number;
  difficultyFit: number;
  engagement: number;
  total: number;
};

@Injectable()
export class RecommendationService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    @InjectModel(QuizAttempt.name)
    private readonly attempts: Model<QuizAttempt>,
    @InjectModel(LessonProgress.name)
    private readonly progress: Model<LessonProgress>,
  ) {}

  private explanation(
    course: Course,
    breakdown: ScoreBreakdown,
    evidence: string[],
  ) {
    const reason = evidence.length
      ? evidence.slice(0, 2).join(' ')
      : 'It is a published course in the catalogue.';
    return `${course.title} is recommended with a suitability score of ${breakdown.total}/100. ${reason}`;
  }

  async forUser(authUser: AuthUser) {
    const user = await this.users.findById(authUser.id);
    if (!user) return [];
    const [enrolments, attempts, progress] = await Promise.all([
      this.enrolments.find({ userId: user._id }),
      this.attempts
        .find({ studentId: user._id })
        .sort({ createdAt: -1 })
        .limit(40),
      this.progress.find({ userId: user._id }),
    ]);
    const enrolledIds = new Set(
      enrolments.map((item) => item.courseId.toString()),
    );
    const candidates = await this.courses
      .find({
        status: 'published',
        _id: { $nin: [...enrolledIds] },
        tutorId: { $ne: user._id },
      })
      .populate('tagIds', 'name slug');
    const progressCourseIds = [
      ...new Set(progress.map((item) => item.courseId.toString())),
    ];
    const watchedCourses = progressCourseIds.length
      ? await this.courses.find({ _id: { $in: progressCourseIds } })
      : [];
    const watchedTagByCourse = new Map(
      watchedCourses.map((course) => [
        course._id.toString(),
        new Set(course.tagIds.map((tag) => refId(tag))),
      ]),
    );
    const followed = new Set(user.followedTags.map(String));

    const scored = candidates
      .map((course) => ({
        course,
        ...scoreCandidate(course, {
          skillLevel: user.skillLevel,
          followed,
          attempts,
          progress,
          watchedTagByCourse,
        }),
      }))
      .sort(
        (a, b) =>
          b.breakdown.total - a.breakdown.total ||
          a.course._id.toString().localeCompare(b.course._id.toString()),
      )
      .slice(0, 3);
    return scored.map((item) => ({
      course: {
        id: item.course._id.toString(),
        title: item.course.title,
        summary: item.course.summary,
        priceVnd: item.course.priceVnd,
        currency: item.course.currency,
        difficulty: item.course.difficulty,
        tags: item.course.tagIds,
      },
      breakdown: item.breakdown,
      evidence: item.evidence,
      explanation: this.explanation(item.course, item.breakdown, item.evidence),
      disclaimer:
        'This is a transparent study suggestion, not a grade or an access decision.',
    }));
  }
}
