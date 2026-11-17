import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model } from 'mongoose';
import { ComprehensiveAssessmentAttempt } from '../../assessment/schemas/comprehensive-assessment-attempt.schema';
import { QuizAttempt } from '../../assessment/schemas/quiz-attempt.schema';
import { Certificate } from '../../certificates/certificate.schema';
import { CourseProgress } from '../../courses/schemas/course-progress.schema';
import { LessonProgress } from '../../courses/schemas/lesson-progress.schema';
import { LearningMessage } from '../../learning-roadmap/schemas/learning-message.schema';
import { LearningRoadmap } from '../../learning-roadmap/schemas/learning-roadmap.schema';
import { NotificationsService } from '../../notifications/notifications.service';
import { User } from '../schemas/user.schema';

export const LEARNING_DATA_SCOPES = [
  'progress',
  'assessments',
  'subjects',
  'all',
] as const;
export type LearningDataScope = (typeof LEARNING_DATA_SCOPES)[number];

/** What each scope erases. The learning goal, roadmap and assistant chat are always reset. */
const CLEARS: Record<
  LearningDataScope,
  {
    progress: boolean;
    assessments: boolean;
    subjects: boolean;
    certificates: boolean;
    message: string;
  }
> = {
  progress: {
    progress: true,
    assessments: false,
    subjects: false,
    certificates: false,
    message: 'Course progress reset. Your enrolments are unchanged.',
  },
  assessments: {
    progress: false,
    assessments: true,
    subjects: false,
    certificates: false,
    message: 'Assessment history cleared.',
  },
  subjects: {
    progress: false,
    assessments: false,
    subjects: true,
    certificates: false,
    message: 'Followed subjects cleared.',
  },
  all: {
    progress: true,
    assessments: true,
    subjects: true,
    certificates: true,
    message:
      'Course progress, assessment history, followed subjects, and course certificates cleared. Your enrolments are unchanged.',
  },
};

@Injectable()
export class LearningDataService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(LessonProgress.name)
    private readonly progress: Model<LessonProgress>,
    @InjectModel(CourseProgress.name)
    private readonly courseProgress: Model<CourseProgress>,
    @InjectModel(QuizAttempt.name)
    private readonly attempts: Model<QuizAttempt>,
    @InjectModel(ComprehensiveAssessmentAttempt.name)
    private readonly comprehensiveAttempts: Model<ComprehensiveAssessmentAttempt>,
    @InjectModel(Certificate.name)
    private readonly certificates: Model<Certificate>,
    @InjectModel(LearningRoadmap.name)
    private readonly learningRoadmaps: Model<LearningRoadmap>,
    @InjectModel(LearningMessage.name)
    private readonly learningMessages: Model<LearningMessage>,
    @InjectConnection() private readonly connection: Connection,
    private readonly notifications: NotificationsService,
  ) {}

  async clear(userId: string, scope: LearningDataScope = 'all') {
    if (!LEARNING_DATA_SCOPES.includes(scope))
      throw new BadRequestException('Choose a valid learning-data category.');
    const clears = CLEARS[scope];
    // Collections must exist before a transaction writes to them.
    await Promise.all([
      this.learningRoadmaps.init(),
      this.learningMessages.init(),
      ...(clears.assessments ? [this.comprehensiveAttempts.init()] : []),
      ...(clears.certificates ? [this.certificates.init()] : []),
    ]);
    await this.connection.transaction(async (session) => {
      await this.users.findByIdAndUpdate(
        userId,
        {
          $set: {
            learningGoal: '',
            ...(clears.subjects ? { followedTags: [] } : {}),
          },
          $inc: { learningAssistantRevision: 1 },
        },
        { session },
      );
      await this.learningRoadmaps.deleteMany({ userId }, { session });
      await this.learningMessages.deleteMany({ userId }, { session });
      if (clears.progress) {
        await this.progress.deleteMany({ userId }, { session });
        await this.courseProgress.deleteMany({ userId }, { session });
      }
      if (clears.assessments) {
        await this.attempts.deleteMany({ studentId: userId }, { session });
        await this.comprehensiveAttempts.deleteMany(
          { ownerId: userId },
          { session },
        );
        await this.notifications.clearAssessmentResults(userId, session);
      }
      if (clears.certificates)
        await this.certificates.deleteMany({ userId }, { session });
    });
    if (clears.assessments)
      this.notifications.notifyChanged(userId, 'assessments-cleared');
    return { message: clears.message };
  }
}
