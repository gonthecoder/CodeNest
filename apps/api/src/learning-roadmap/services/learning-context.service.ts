import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AssessmentAnalyticsService } from '../../assessment/services/assessment-analytics.service';
import { User } from '../../auth/schemas/user.schema';
import { AuthUser } from '../../common';
import { AccountUnavailableException } from '../../common/exceptions';
import { LearningProgressService } from '../../courses/services/learning-progress.service';
import { Tag } from '../../database/schemas/tag.schema';
import { Level } from '../../common/types/domain.types';

@Injectable()
export class LearningContextService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    private readonly analytics: AssessmentAnalyticsService,
    private readonly progress: LearningProgressService,
  ) {}

  async forUser(authUser: AuthUser) {
    const user = await this.users
      .findById(authUser.id)
      .select('learningGoal skillLevel followedTags')
      .lean();
    if (!user) throw new AccountUnavailableException();
    const followedIds = user.followedTags || [];
    const [{ assessmentSummary }, courses, followedTags] = await Promise.all([
      this.analytics.performance(authUser.id),
      this.progress.listMyLearningProgress(authUser),
      followedIds.length
        ? this.tags
            .find({ _id: { $in: followedIds }, active: true })
            .select('_id name slug')
            .lean()
        : [],
    ]);
    const performanceByTag = new Map(
      assessmentSummary.topicPerformance.map(({ tag, ...performance }) => [
        tag._id,
        performance,
      ]),
    );
    const followedById = new Map(
      followedTags.map((tag) => [
        tag._id.toString(),
        {
          _id: tag._id.toString(),
          name: tag.name,
          slug: tag.slug,
        },
      ]),
    );
    const topics = new Map(followedById);
    for (const { tag } of assessmentSummary.topicPerformance)
      topics.set(tag._id, tag);
    return {
      goal: user.learningGoal?.trim() || null,
      declaredLevel: (user.skillLevel ?? null) as Level | null,
      assessment: {
        evidenceWindow: 'ALL_TIME' as const,
        attemptCount: assessmentSummary.attemptCount,
        averageScore: assessmentSummary.averageScore,
      },
      topics: [...topics.values()]
        .sort((a, b) => a._id.localeCompare(b._id))
        .map((tag) => ({
          tag,
          followed: followedById.has(tag._id),
          performance: performanceByTag.get(tag._id) || null,
        })),
      courses: courses
        .map((course) => ({
          courseId: course.courseId,
          title: course.title,
          difficulty: course.difficulty,
          status: course.status,
          progressPercentage: course.progressPercentage,
          completedLessonsCount: course.completedLessonsCount,
          totalLessons: course.totalLessons,
        }))
        .sort((a, b) => a.courseId.localeCompare(b.courseId)),
    };
  }
}
