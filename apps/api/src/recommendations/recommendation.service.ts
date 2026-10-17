import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { QuizAttempt } from '../assessment/schemas/quiz-attempt.schema';
import { User } from '../auth/schemas/user.schema';
import { AuthUser } from '../common';
import { Course } from '../courses/schemas/course.schema';
import { Enrolment } from '../courses/schemas/enrolment.schema';
import { LessonProgress } from '../courses/schemas/lesson-progress.schema';
import {
  assessmentGapFromAttempts,
  levelFit,
  normaliseEngagement,
  scoreRecommendation,
} from './recommendation.logic';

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

  private mapEntries(value: unknown): [string, number][] {
    if (value instanceof Map)
      return [...value.entries()].map(([key, score]) => [key, Number(score)]);
    if (value && typeof value === 'object')
      return Object.entries(value as Record<string, number>).map(
        ([key, score]) => [key, Number(score)],
      );
    return [];
  }

  private objectId(value: unknown) {
    if (value && typeof value === 'object' && '_id' in value)
      return String((value as { _id: unknown })._id);
    return String(value);
  }

  private fallbackExplanation(
    course: Course,
    breakdown: ScoreBreakdown,
    evidence: string[],
  ) {
    const reason = evidence.length
      ? evidence.slice(0, 2).join(' ')
      : 'It is a published course that fits your selected level.';
    return `${course.title} is recommended with a suitability score of ${breakdown.total}/100. ${reason}`;
  }

  private async explanation(
    course: Course,
    breakdown: ScoreBreakdown,
    evidence: string[],
  ) {
    if (!process.env.GEMINI_API_KEY)
      return this.fallbackExplanation(course, breakdown, evidence);
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(process.env.GEMINI_MODEL || 'gemini-2.0-flash')}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
      const prompt = `Write one concise, plain-English recommendation sentence. Do not add facts and do not use personal identifiers. Course: ${course.title}. Deterministic score: ${breakdown.total}/100. Evidence: ${evidence.join(' ')}.`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok)
        return this.fallbackExplanation(course, breakdown, evidence);
      const data = (await response.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || '')
        .join('')
        .trim();
      return text && text.length <= 360
        ? text
        : this.fallbackExplanation(course, breakdown, evidence);
    } catch {
      return this.fallbackExplanation(course, breakdown, evidence);
    }
  }

  async forUser(authUser: AuthUser, explainWithAi = true) {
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
        new Set(course.tagIds.map((tag) => this.objectId(tag))),
      ]),
    );
    const followed = new Set(user.followedTags.map(String));

    const scored = candidates
      .map((course) => {
        const courseTagIds = course.tagIds.map((tag) => this.objectId(tag));
        const relevantScores = attempts
          .flatMap((attempt) => {
            const scores = this.mapEntries(attempt.tagScores)
              .filter(([tag]) => courseTagIds.includes(tag))
              .map(([, score]) => score);
            return scores.length
              ? [
                  scores.reduce((total, score) => total + score, 0) /
                    scores.length,
                ]
              : [];
          })
          .slice(0, 5);
        const assessmentGap = assessmentGapFromAttempts(attempts, courseTagIds);
        const matchedTags = courseTagIds.filter((tag) => followed.has(tag));
        const tagMatch = courseTagIds.length
          ? Math.round((matchedTags.length / courseTagIds.length) * 100)
          : 0;
        const difficultyFit = levelFit(user.skillLevel, course.difficulty);
        const watchedSeconds = progress
          .filter((item) =>
            [...(watchedTagByCourse.get(item.courseId.toString()) || [])].some(
              (tag) => courseTagIds.includes(tag),
            ),
          )
          .reduce((total, item) => {
            const watched = Number(item.watchedSeconds);
            return total + (Number.isFinite(watched) ? watched : 0);
          }, 0);
        const engagement = normaliseEngagement(watchedSeconds);
        const total = scoreRecommendation({
          assessmentGap,
          tagMatch,
          difficultyFit,
          engagement,
        });
        const evidence: string[] = [];
        if (relevantScores.length && assessmentGap >= 50)
          evidence.push(
            `Recent assessment evidence suggests you could strengthen this topic.`,
          );
        if (matchedTags.length)
          evidence.push(
            `It matches ${matchedTags.length} topic${matchedTags.length === 1 ? '' : 's'} you follow.`,
          );
        if (difficultyFit === 100)
          evidence.push(
            `Its ${course.difficulty} level matches your selected level.`,
          );
        if (engagement > 0)
          evidence.push(
            `You have already engaged with related learning material.`,
          );
        return {
          course,
          breakdown: {
            assessmentGap,
            tagMatch,
            difficultyFit,
            engagement,
            total,
          },
          evidence,
        };
      })
      .sort(
        (a, b) =>
          b.breakdown.total - a.breakdown.total ||
          a.course._id.toString().localeCompare(b.course._id.toString()),
      )
      .slice(0, 3);
    return Promise.all(
      scored.map(async (item) => ({
        course: {
          id: item.course._id.toString(),
          title: item.course.title,
          summary: item.course.summary,
          priceCents: item.course.priceCents,
          currency: item.course.currency,
          difficulty: item.course.difficulty,
          tags: item.course.tagIds,
        },
        breakdown: item.breakdown,
        evidence: item.evidence,
        explanation: explainWithAi
          ? await this.explanation(item.course, item.breakdown, item.evidence)
          : this.fallbackExplanation(
              item.course,
              item.breakdown,
              item.evidence,
            ),
        disclaimer:
          'This is a transparent study suggestion, not a grade or an access decision.',
      })),
    );
  }
}
