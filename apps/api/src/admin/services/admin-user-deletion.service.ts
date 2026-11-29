import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { ComprehensiveAssessmentAttempt } from '../../assessment/schemas/comprehensive-assessment-attempt.schema';
import { QuestionBankItem } from '../../assessment/schemas/question-bank-item.schema';
import { QuizAttempt } from '../../assessment/schemas/quiz-attempt.schema';
import { Quiz } from '../../assessment/schemas/quiz.schema';
import { RefreshSession } from '../../auth/schemas/refresh-session.schema';
import { User } from '../../auth/schemas/user.schema';
import { Certificate } from '../../certificates/certificate.schema';
import { Answer } from '../../community/schemas/answer.schema';
import { Comment } from '../../community/schemas/comment.schema';
import { Question } from '../../community/schemas/question.schema';
import { Report } from '../../community/schemas/report.schema';
import { Vote } from '../../community/schemas/vote.schema';
import { CourseProgress } from '../../courses/schemas/course-progress.schema';
import { CourseStudentReview } from '../../courses/schemas/course-student-review.schema';
import { Course } from '../../courses/schemas/course.schema';
import { Enrolment } from '../../courses/schemas/enrolment.schema';
import { LessonProgress } from '../../courses/schemas/lesson-progress.schema';
import { CourseKnowledge } from '../../learning-roadmap/schemas/course-knowledge.schema';
import { LearningMessage } from '../../learning-roadmap/schemas/learning-message.schema';
import { LearningRoadmap } from '../../learning-roadmap/schemas/learning-roadmap.schema';
import { Notification } from '../../notifications/schemas/notification.schema';
import { ObjectStorageService } from '../../storage/object-storage.service';
import { MediaUpload } from '../../storage/schemas/media-upload.schema';

type Ref = { name: string };
type Id = Types.ObjectId;
type UploadRow = {
  objectPath: string;
  status: string;
  providerUploadId?: string;
};
type Purged = { paths: string[]; pendingUploads: UploadRow[] };

/**
 * Hard-deletes a non-admin user and everything that belongs to them. Payment
 * records are kept on purpose for reconciliation. Storage objects are removed
 * and in-flight multipart uploads aborted after the database commit.
 */
@Injectable()
export class AdminUserDeletionService {
  private readonly logger = new Logger(AdminUserDeletionService.name);

  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly storage: ObjectStorageService,
  ) {}

  private model(ref: Ref) {
    return this.connection.model(ref.name);
  }

  async deleteUser(id: string) {
    const user = await this.users
      .findOne({ _id: id, role: { $ne: 'admin' } })
      .select('avatarPath')
      .lean();
    if (!user) throw new NotFoundException('Managed user not found.');

    // Collections must exist before a transaction writes to them.
    await Promise.all(ALL_MODELS.map((ref) => this.model(ref).init()));

    let purged: Purged = { paths: [], pendingUploads: [] };
    await this.connection.transaction(async (session) => {
      purged = await this.purge(user._id, user.avatarPath, session);
    });
    await this.removeObjects(purged);
    return { message: 'User and all related data deleted.' };
  }

  private async purge(
    uid: Id,
    avatarPath: string,
    session: ClientSession,
  ): Promise<Purged> {
    const ids = async (ref: Ref, filter: object): Promise<Id[]> =>
      (
        await this.model(ref)
          .find(filter)
          .select('_id')
          .session(session)
          .lean<{ _id: Id }[]>()
      ).map((doc) => doc._id);
    const wipe = (ref: Ref, filter: object) =>
      this.model(ref).deleteMany(filter, { session });
    const owned = (key: string, ownerIds: Id[]) => ({
      $or: [{ userId: uid }, { [key]: { $in: ownerIds } }],
    });

    const courses = await this.model(Course)
      .find({ tutorId: uid })
      .select('modules.lessons.storagePath')
      .session(session)
      .lean<{ _id: Id; modules?: Course['modules'] }[]>();
    const courseIds = courses.map((course) => course._id);
    const lessonPaths = courses.flatMap((course) =>
      (course.modules ?? []).flatMap((module) =>
        module.lessons.map((lesson) => lesson.storagePath),
      ),
    );
    const uploads = await this.model(MediaUpload)
      .find({ $or: [{ ownerId: uid }, { courseId: { $in: courseIds } }] })
      .select('objectPath status providerUploadId')
      .session(session)
      .lean<UploadRow[]>();

    const quizIds = await ids(Quiz, { tutorId: uid });
    const questionIds = await ids(Question, { authorId: uid });
    const answerIds = await ids(Answer, {
      $or: [{ authorId: uid }, { questionId: { $in: questionIds } }],
    });
    const commentIds = await ids(Comment, {
      $or: [
        { authorId: uid },
        { parentType: 'question', parentId: { $in: questionIds } },
        { parentType: 'answer', parentId: { $in: answerIds } },
      ],
    });

    await this.rebalanceSurvivingThreads(uid, questionIds, answerIds, session);

    await wipe(Vote, {
      $or: [
        { userId: uid },
        { targetType: 'question', targetId: { $in: questionIds } },
        { targetType: 'answer', targetId: { $in: answerIds } },
      ],
    });
    await wipe(Report, {
      $or: [
        { reporterId: uid },
        { targetType: 'question', targetId: { $in: questionIds } },
        { targetType: 'answer', targetId: { $in: answerIds } },
        { targetType: 'comment', targetId: { $in: commentIds } },
      ],
    });
    await wipe(Comment, { _id: { $in: commentIds } });
    await wipe(Answer, { _id: { $in: answerIds } });
    await wipe(Question, { _id: { $in: questionIds } });

    await wipe(Notification, {
      $or: [
        { recipientId: uid },
        { actorId: uid },
        { entityId: { $in: [...courseIds, ...quizIds, ...questionIds] } },
      ],
    });

    await wipe(QuizAttempt, {
      $or: [{ studentId: uid }, { quizId: { $in: quizIds } }],
    });
    await wipe(Quiz, { tutorId: uid });
    await wipe(QuestionBankItem, { tutorId: uid });
    await wipe(ComprehensiveAssessmentAttempt, { ownerId: uid });

    for (const ref of [
      Enrolment,
      LessonProgress,
      CourseProgress,
      Certificate,
      CourseStudentReview,
    ])
      await wipe(ref, owned('courseId', courseIds));
    await wipe(CourseKnowledge, { courseId: { $in: courseIds } });
    await wipe(Course, { tutorId: uid });
    await wipe(MediaUpload, {
      $or: [{ ownerId: uid }, { courseId: { $in: courseIds } }],
    });

    await wipe(LearningRoadmap, { userId: uid });
    await wipe(LearningMessage, { userId: uid });
    await wipe(RefreshSession, { userId: uid });
    await this.model(User).deleteOne({ _id: uid }, { session });

    return {
      paths: [
        avatarPath,
        ...lessonPaths,
        ...uploads.map((upload) => upload.objectPath),
      ].filter(Boolean),
      pendingUploads: uploads.filter(
        (upload) => upload.status === 'initiated' && upload.providerUploadId,
      ),
    };
  }

  /** Undo the user's effect on threads that survive them: vote scores, answer counts, accepted answers. */
  private async rebalanceSurvivingThreads(
    uid: Id,
    questionIds: Id[],
    answerIds: Id[],
    session: ClientSession,
  ) {
    const gone = new Set([...questionIds, ...answerIds].map(String));
    const votes = await this.model(Vote)
      .find({ userId: uid })
      .session(session)
      .lean();
    for (const [type, ref] of [
      ['question', Question],
      ['answer', Answer],
    ] as const) {
      const ops = votes
        .filter(
          (vote) =>
            vote.targetType === type && !gone.has(String(vote.targetId)),
        )
        .map((vote) => ({
          updateOne: {
            filter: { _id: vote.targetId },
            update: { $inc: { voteScore: -vote.value } },
          },
        }));
      if (ops.length) await this.model(ref).bulkWrite(ops, { session });
    }

    const mine = await this.model(Answer)
      .find({ authorId: uid, questionId: { $nin: questionIds } })
      .select('questionId')
      .session(session)
      .lean();
    const perQuestion = new Map<string, number>();
    for (const answer of mine)
      perQuestion.set(
        String(answer.questionId),
        (perQuestion.get(String(answer.questionId)) ?? 0) + 1,
      );
    if (perQuestion.size)
      await this.model(Question).bulkWrite(
        [...perQuestion].map(([questionId, count]) => ({
          updateOne: {
            filter: { _id: questionId },
            update: { $inc: { answerCount: -count } },
          },
        })),
        { session },
      );
    await this.model(Question).updateMany(
      { acceptedAnswerId: { $in: answerIds } },
      { $unset: { acceptedAnswerId: 1 } },
      { session },
    );
  }

  private async removeObjects({ paths, pendingUploads }: Purged) {
    if (!this.storage.configured) return;
    const results = await Promise.allSettled([
      ...pendingUploads.map((upload) =>
        this.storage.abortMultipart(
          upload.objectPath,
          upload.providerUploadId!,
        ),
      ),
      ...[...new Set(paths)].map((path) => this.storage.delete(path)),
    ]);
    const failed = results.filter(
      (result) => result.status === 'rejected',
    ).length;
    if (failed) this.logger.warn(`${failed} storage cleanup call(s) failed.`);
  }
}

const ALL_MODELS: Ref[] = [
  Answer,
  Certificate,
  Comment,
  ComprehensiveAssessmentAttempt,
  Course,
  CourseKnowledge,
  CourseProgress,
  CourseStudentReview,
  Enrolment,
  LearningMessage,
  LearningRoadmap,
  LessonProgress,
  MediaUpload,
  Notification,
  Question,
  QuestionBankItem,
  Quiz,
  QuizAttempt,
  RefreshSession,
  Report,
  User,
  Vote,
];
