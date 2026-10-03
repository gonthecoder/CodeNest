import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Quiz } from '../../assessment/schemas/quiz.schema';
import { User } from '../../auth/schemas/user.schema';
import { Question } from '../../community/schemas/question.schema';
import { Course } from '../../courses/schemas/course.schema';
import { ObjectStorageService } from '../../storage/object-storage.service';
import { NotificationType } from '../types/notification.types';
import { StoredNotification } from '../types/stored-notification';

const TUTOR_COURSE_DECISION_TYPES = new Set<NotificationType>([
  NotificationType.COURSE_APPROVED,
  NotificationType.COURSE_REJECTED,
  NotificationType.COURSE_HIDDEN,
]);

type ActorSummary = {
  id: string;
  displayName: string;
  avatarUrl?: string;
};

@Injectable()
export class NotificationPresenterService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Question.name) private readonly questions: Model<Question>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Quiz.name) private readonly quizzes: Model<Quiz>,
    private readonly storage: ObjectStorageService,
  ) {}

  async present(records: StoredNotification[]) {
    const actorIds = [
      ...new Set(
        records.flatMap((item) =>
          item.actorId ? [item.actorId.toString()] : [],
        ),
      ),
    ];
    const actors = actorIds.length
      ? await this.users
          .find({ _id: { $in: actorIds } })
          .select('displayName avatarPath')
          .lean<
            { _id: Types.ObjectId; displayName: string; avatarPath: string }[]
          >()
      : [];
    const actorMap = new Map<string, ActorSummary>();
    await Promise.all(
      actors.map(async (actor) => {
        let avatarUrl: string | undefined;
        if (actor.avatarPath)
          avatarUrl = await this.storage
            .signedGet(actor.avatarPath, 60 * 60)
            .then((result) => result.url)
            .catch(() => undefined);
        actorMap.set(actor._id.toString(), {
          id: actor._id.toString(),
          displayName: actor.displayName,
          avatarUrl,
        });
      }),
    );
    const { available, labels } = await this.entityDetails(records);
    return records.map((item) => ({
      id: item._id.toString(),
      recipientId: item.recipientId.toString(),
      actor: item.actorId
        ? actorMap.get(item.actorId.toString()) || null
        : null,
      type: item.type,
      title: item.title,
      entityType: item.entityType,
      entityId: item.entityId?.toString(),
      entityLabel: labels.get(item._id.toString()),
      metadata: item.metadata || {},
      isRead: item.isRead,
      readAt: item.readAt?.toISOString(),
      createdAt: item.createdAt.toISOString(),
      isAvailable: available.has(item._id.toString()),
    }));
  }

  private async entityDetails(records: StoredNotification[]) {
    const available = new Set(
      records
        .filter((item) => !item.entityId || item.entityType === 'system')
        .map((item) => item._id.toString()),
    );
    const questionItems = records.filter(
      (item) => item.entityType === 'question' && item.entityId,
    );
    const courseItems = records.filter(
      (item) => item.entityType === 'course' && item.entityId,
    );
    const quizItems = records.filter(
      (item) => item.entityType === 'quiz' && item.entityId,
    );
    const [questions, courses, quizzes] = await Promise.all([
      questionItems.length
        ? this.questions
            .find({
              _id: { $in: questionItems.map((item) => item.entityId) },
              status: 'visible',
            })
            .select('_id title')
            .lean<{ _id: Types.ObjectId; title: string }[]>()
        : [],
      courseItems.length
        ? this.courses
            .find({
              _id: { $in: courseItems.map((item) => item.entityId) },
            })
            .select('_id title status')
            .lean<{ _id: Types.ObjectId; title: string; status: string }[]>()
        : [],
      quizItems.length
        ? this.quizzes
            .find({
              _id: { $in: quizItems.map((item) => item.entityId) },
              published: true,
            })
            .select('_id title')
            .lean<{ _id: Types.ObjectId; title: string }[]>()
        : [],
    ]);
    const courseMap = new Map(
      courses.map((item) => [item._id.toString(), item]),
    );
    const entitiesByType = new Map([
      [
        'question',
        new Map(questions.map((item) => [item._id.toString(), item.title])),
      ],
      [
        'course',
        new Map(courses.map((item) => [item._id.toString(), item.title])),
      ],
      [
        'quiz',
        new Map(quizzes.map((item) => [item._id.toString(), item.title])),
      ],
    ]);
    const labels = new Map<string, string>();
    for (const item of [...questionItems, ...courseItems, ...quizItems])
      if (item.entityId) {
        const label = entitiesByType
          .get(item.entityType)
          ?.get(item.entityId.toString());
        if (!label) continue;
        const course =
          item.entityType === 'course'
            ? courseMap.get(item.entityId.toString())
            : undefined;
        const courseIsAvailable =
          item.type === NotificationType.COURSE_REVIEW_PENDING
            ? course?.status === 'pending_review'
            : TUTOR_COURSE_DECISION_TYPES.has(item.type)
              ? Boolean(course)
              : course?.status === 'published';
        if (!course || courseIsAvailable) available.add(item._id.toString());
        labels.set(item._id.toString(), label);
      }
    for (const item of records)
      if (item.entityType === 'payment' || item.entityType === 'recommendation')
        available.add(item._id.toString());
    return { available, labels };
  }
}
