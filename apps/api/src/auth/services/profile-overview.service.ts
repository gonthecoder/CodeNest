import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AssessmentAnalyticsService } from '../../assessment/services/assessment-analytics.service';
import { AccountUnavailableException } from '../../common/exceptions';
import { Answer } from '../../community/schemas/answer.schema';
import { Question } from '../../community/schemas/question.schema';
import { CourseProgress } from '../../courses/schemas/course-progress.schema';
import { Course } from '../../courses/schemas/course.schema';
import { Enrolment } from '../../courses/schemas/enrolment.schema';
import { LessonProgress } from '../../courses/schemas/lesson-progress.schema';
import { summarizeLessonProgress } from '../../courses/utils/learning-progress';
import { Tag } from '../../database/schemas/tag.schema';
import { User } from '../schemas/user.schema';

@Injectable()
export class ProfileOverviewService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(LessonProgress.name)
    private readonly progress: Model<LessonProgress>,
    private readonly analytics: AssessmentAnalyticsService,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    @InjectModel(Question.name) private readonly questions: Model<Question>,
    @InjectModel(Answer.name) private readonly answers: Model<Answer>,
    @InjectModel(CourseProgress.name)
    private readonly courseProgress: Model<CourseProgress>,
  ) {}

  async profileOverview(userId: string) {
    const user = await this.users.findById(userId);
    if (!user) throw new AccountUnavailableException();
    const [enrolments, progress, courseProgress, history, performance, tags] =
      await Promise.all([
        this.enrolments
          .find({ userId })
          .populate({
            path: 'courseId',
            populate: [
              { path: 'tutorId', select: 'displayName' },
              { path: 'tagIds', select: 'name slug description' },
            ],
          })
          .sort({ createdAt: -1 }),
        this.progress.find({ userId }).sort({ updatedAt: -1 }),
        this.courseProgress.find({ userId }),
        this.analytics.history(userId, { page: 1, limit: 12 }),
        this.analytics.performance(userId),
        this.tags.find({ active: true }).sort({ name: 1 }),
      ]);
    const progressByCourse = new Map<string, typeof progress>();
    for (const entry of progress) {
      const key = entry.courseId.toString();
      progressByCourse.set(key, [...(progressByCourse.get(key) || []), entry]);
    }
    const courseProgressByCourse = new Map(
      courseProgress.map((entry) => [entry.courseId.toString(), entry]),
    );
    const currentStudies = enrolments
      .flatMap((item) => {
        const course = item.courseId as unknown as Course & {
          _id: Types.ObjectId;
          tutorId?: { _id: Types.ObjectId; displayName: string };
          tagIds?: {
            _id: Types.ObjectId;
            name: string;
            slug: string;
            description: string;
          }[];
        };
        if (!course?._id) return [];
        const lessonIds = course.modules
          .flatMap((module) => module.lessons)
          .map((lesson) => lesson._id?.toString())
          .filter((lessonId): lessonId is string => Boolean(lessonId));
        const summary = summarizeLessonProgress(
          lessonIds,
          progressByCourse.get(course._id.toString()) || [],
          courseProgressByCourse.get(course._id.toString()),
        );
        const courseProgress = summary.currentEntries;
        const latestProgress = courseProgress[0] as unknown as
          { updatedAt?: Date } | undefined;
        const enrolmentDates = item as unknown as { createdAt?: Date };
        return [
          {
            id: item._id.toString(),
            course: {
              id: course._id.toString(),
              title: course.title,
              summary: course.summary,
              difficulty: course.difficulty,
              tutor: course.tutorId
                ? {
                    id: course.tutorId._id.toString(),
                    displayName: course.tutorId.displayName,
                  }
                : undefined,
              tags: course.tagIds || [],
            },
            completedLessons: summary.completedLessons,
            lessonCount: summary.lessonCount,
            progressPercent: summary.progressPercent,
            status: summary.status,
            currentLessonId: summary.currentLessonId,
            lastActivityAt:
              courseProgressByCourse.get(course._id.toString())
                ?.lastAccessedAt ||
              latestProgress?.updatedAt ||
              enrolmentDates.createdAt,
          },
        ];
      })
      .sort(
        (left, right) =>
          new Date(right.lastActivityAt || 0).getTime() -
          new Date(left.lastActivityAt || 0).getTime(),
      );

    const tagById = new Map(tags.map((tag) => [tag._id.toString(), tag]));
    const { assessmentSummary } = performance;
    const asTopicScore = (
      topic: (typeof assessmentSummary.topicPerformance)[number],
    ) => ({
      tag: topic.tag,
      score: topic.averageScore,
    });
    const topicScores = assessmentSummary.topicPerformance.map(asTopicScore);

    const followedSet = new Set(user.followedTags.map(String));
    const enrolledTagIds = currentStudies.flatMap((study) =>
      study.course.tags.map((tag) => tag._id.toString()),
    );
    const suggestedIds = [
      ...assessmentSummary.developmentAreas.map((topic) => topic.tag._id),
      ...enrolledTagIds,
      ...tags.map((tag) => tag._id.toString()),
    ].filter(
      (id, index, all) => !followedSet.has(id) && all.indexOf(id) === index,
    );
    const suggestedSubjects = suggestedIds.slice(0, 4).flatMap((id) => {
      const tag = tagById.get(id);
      if (!tag) return [];
      const assessment = assessmentSummary.developmentAreas.find(
        (topic) => topic.tag._id === id,
      );
      return [
        {
          _id: tag._id,
          name: tag.name,
          slug: tag.slug,
          description: tag.description,
          reason: assessment
            ? `Your assessment average is ${assessment.averageScore}% in this subject.`
            : 'Related to the curriculum available in CodeNest.',
        },
      ];
    });
    const contributions = await this.communityContributions(userId);
    const averageProgress = currentStudies.length
      ? Math.round(
          currentStudies.reduce((sum, item) => sum + item.progressPercent, 0) /
            currentStudies.length,
        )
      : 0;
    return {
      summary: {
        enrolledCourses: currentStudies.length,
        completedLessons: currentStudies.reduce(
          (total, study) => total + study.completedLessons,
          0,
        ),
        averageProgress,
        followedSubjects: user.followedTags.length,
      },
      currentStudies,
      followedSubjects: tags.filter((tag) =>
        followedSet.has(tag._id.toString()),
      ),
      suggestedSubjects,
      assessments: {
        attempts: history.items,
        topicScores,
        strengths: assessmentSummary.strengths.slice(0, 3).map(asTopicScore),
        developmentAreas: assessmentSummary.developmentAreas
          .slice(0, 3)
          .map(asTopicScore),
      },
      contributions,
    };
  }

  async communityContributions(userId: string) {
    const [questions, answers] = await Promise.all([
      this.questions
        .find({ authorId: userId, status: 'visible' })
        .sort({ createdAt: -1 })
        .limit(6),
      this.answers
        .find({ authorId: userId, status: 'visible' })
        .sort({ createdAt: -1 })
        .limit(6),
    ]);
    const answerQuestionIds = answers.map((answer) => answer.questionId);
    const parentQuestions = answerQuestionIds.length
      ? await this.questions.find({
          _id: { $in: answerQuestionIds },
          status: 'visible',
        })
      : [];
    const parentById = new Map(
      parentQuestions.map((question) => [question._id.toString(), question]),
    );
    const allAnswerIds = await this.answers
      .find({ authorId: userId, status: 'visible' })
      .distinct('_id');
    const [questionCount, answerCount, acceptedAnswers] = await Promise.all([
      this.questions.countDocuments({ authorId: userId, status: 'visible' }),
      this.answers.countDocuments({ authorId: userId, status: 'visible' }),
      allAnswerIds.length
        ? this.questions.countDocuments({
            acceptedAnswerId: { $in: allAnswerIds },
            status: 'visible',
          })
        : 0,
    ]);
    const recent = [
      ...questions.map((question) => ({
        type: 'question' as const,
        id: question._id.toString(),
        questionId: question._id.toString(),
        title: question.title,
        excerpt: question.body.slice(0, 150),
        createdAt: (question as unknown as { createdAt?: Date }).createdAt,
      })),
      ...answers.map((answer) => ({
        type: 'answer' as const,
        id: answer._id.toString(),
        questionId: answer.questionId.toString(),
        title:
          parentById.get(answer.questionId.toString())?.title ||
          'Community answer',
        excerpt: answer.body.slice(0, 150),
        createdAt: (answer as unknown as { createdAt?: Date }).createdAt,
      })),
    ]
      .sort(
        (left, right) =>
          new Date(right.createdAt || 0).getTime() -
          new Date(left.createdAt || 0).getTime(),
      )
      .slice(0, 8);
    return { questionCount, answerCount, acceptedAnswers, recent };
  }
}
