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

const LOADABLE_TYPES = ['question', 'course', 'quiz'] as const;
// Entities without a row to look up: always shown as available.
const ALWAYS_AVAILABLE = new Set(['system', 'payment', 'recommendation']);

type LinkedEntity = { _id: Types.ObjectId; title: string; status?: string };

/** Which course state each kind of course notification still makes sense for. */
const courseIsAvailable = (type: NotificationType, status?: string) =>
  type === NotificationType.COURSE_REVIEW_PENDING
    ? status === 'pending_review'
    : TUTOR_COURSE_DECISION_TYPES.has(type) || status === 'published';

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
    const pending = LOADABLE_TYPES.map((type) =>
      records.filter((item) => item.entityType === type && item.entityId),
    );
    const loaded = await Promise.all(
      LOADABLE_TYPES.map((type, index) =>
        this.loadEntities(
          type,
          pending[index].map((item) => item.entityId as Types.ObjectId),
        ),
      ),
    );
    const entities = new Map(
      LOADABLE_TYPES.map((type, index) => [
        type as string,
        new Map(loaded[index].map((item) => [item._id.toString(), item])),
      ]),
    );
    const available = new Set<string>();
    const labels = new Map<string, string>();
    for (const item of records) {
      const id = item._id.toString();
      if (!item.entityId || ALWAYS_AVAILABLE.has(item.entityType)) {
        available.add(id);
        continue;
      }
      const entity = entities
        .get(item.entityType)
        ?.get(item.entityId.toString());
      if (!entity) continue;
      labels.set(id, entity.title);
      if (
        item.entityType !== 'course' ||
        courseIsAvailable(item.type, entity.status)
      )
        available.add(id);
    }
    return { available, labels };
  }

  /** Only the entities a notification may still link to; an empty id list sends no query. */
  private loadEntities(
    type: (typeof LOADABLE_TYPES)[number],
    ids: Types.ObjectId[],
  ): Promise<LinkedEntity[]> {
    if (!ids.length) return Promise.resolve([]);
    if (type === 'question')
      return this.questions
        .find({ _id: { $in: ids }, status: 'visible' })
        .select('_id title')
        .lean<LinkedEntity[]>();
    if (type === 'course')
      return this.courses
        .find({ _id: { $in: ids } })
        .select('_id title status')
        .lean<LinkedEntity[]>();
    return this.quizzes
      .find({ _id: { $in: ids }, published: true })
      .select('_id title')
      .lean<LinkedEntity[]>();
  }
}
