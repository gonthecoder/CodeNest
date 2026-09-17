import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Model, Types } from 'mongoose';
import { ObjectStorageService } from '../storage/object-storage.service';
import {
  Course,
  Enrolment,
  Notification,
  NotificationEntityType,
  NotificationType,
  Question,
  Quiz,
  User,
} from '../schemas';
import { NotificationsGateway } from './notifications.gateway';

export class NotificationQueryDto {
  @IsOptional() @IsIn(['all', 'unread']) filter: 'all' | 'unread' = 'all';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit = 20;
}

export type CreateNotificationInput = {
  recipientId: string;
  actorId?: string;
  type: NotificationType;
  title: string;
  entityType: NotificationEntityType;
  entityId?: string;
  metadata?: Record<string, string | number | boolean>;
  dedupeKey: string;
  allowSelf?: boolean;
};

const TUTOR_COURSE_DECISION_TYPES = new Set<NotificationType>([
  NotificationType.COURSE_APPROVED,
  NotificationType.COURSE_REJECTED,
  NotificationType.COURSE_HIDDEN,
]);

type StoredNotification = Notification & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

type ActorSummary = {
  id: string;
  displayName: string;
  avatarUrl?: string;
};

@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(Notification.name)
    private readonly notifications: Model<Notification>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Question.name) private readonly questions: Model<Question>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Quiz.name) private readonly quizzes: Model<Quiz>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    private readonly storage: ObjectStorageService,
    private readonly gateway: NotificationsGateway,
  ) {}

  async createNotification(input: CreateNotificationInput) {
    if (!input.allowSelf && input.actorId === input.recipientId) return null;
    let created: StoredNotification;
    try {
      created = (await this.notifications.create({
        ...input,
        recipientId: new Types.ObjectId(input.recipientId),
        actorId: input.actorId ? new Types.ObjectId(input.actorId) : undefined,
        entityId: input.entityId
          ? new Types.ObjectId(input.entityId)
          : undefined,
        dedupeKey: `${input.recipientId}:${input.dedupeKey}`,
      })) as StoredNotification;
    } catch (error) {
      if (this.isDuplicateKey(error)) return null;
      throw error;
    }
    const [dto] = await this.present([created]);
    this.gateway.emitToUser(input.recipientId, dto);
    return dto;
  }

  async createManyNotifications(inputs: CreateNotificationInput[]) {
    const eligible = inputs.filter(
      (input) => input.allowSelf || input.actorId !== input.recipientId,
    );
    if (!eligible.length) return [];
    const result = await this.notifications.bulkWrite(
      eligible.map((input) => {
        const dedupeKey = `${input.recipientId}:${input.dedupeKey}`;
        return {
          updateOne: {
            filter: { dedupeKey },
            update: {
              $setOnInsert: {
                recipientId: new Types.ObjectId(input.recipientId),
                actorId: input.actorId
                  ? new Types.ObjectId(input.actorId)
                  : undefined,
                type: input.type,
                title: input.title,
                entityType: input.entityType,
                entityId: input.entityId
                  ? new Types.ObjectId(input.entityId)
                  : undefined,
                metadata: input.metadata || {},
                isRead: false,
                dedupeKey,
              },
            },
            upsert: true,
          },
        };
      }),
      { ordered: false },
    );
    const createdIds = Object.values(result.upsertedIds);
    if (!createdIds.length) return [];
    const created = await this.notifications
      .find({ _id: { $in: createdIds } })
      .lean<StoredNotification[]>();
    const dtos = await this.present(created);
    for (const dto of dtos) this.gateway.emitToUser(dto.recipientId, dto);
    return dtos;
  }

  async getNotifications(userId: string, query: NotificationQueryDto) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const filter: Record<string, unknown> = {
      recipientId: new Types.ObjectId(userId),
    };
    if (query.filter === 'unread') filter.isRead = false;
    const [records, total] = await Promise.all([
      this.notifications
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean<StoredNotification[]>(),
      this.notifications.countDocuments(filter),
    ]);
    return {
      items: await this.present(records),
      page,
      total,
      pageCount: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getUnreadCount(userId: string) {
    return {
      count: await this.notifications.countDocuments({
        recipientId: userId,
        isRead: false,
      }),
    };
  }

  async markAsRead(userId: string, id: string) {
    const notification = await this.notifications
      .findOneAndUpdate(
        { _id: id, recipientId: userId },
        { $set: { isRead: true, readAt: new Date() } },
        { new: true },
      )
      .lean<StoredNotification | null>();
    if (!notification) throw new NotFoundException('Notification not found.');
    const [dto] = await this.present([notification]);
    return dto;
  }

  async markAllAsRead(userId: string) {
    const now = new Date();
    const result = await this.notifications.updateMany(
      { recipientId: userId, isRead: false },
      { $set: { isRead: true, readAt: now } },
    );
    return { updatedCount: result.modifiedCount, readAt: now.toISOString() };
  }

  async recipientsFollowingTags(tagIds: string[], actorId?: string) {
    if (!tagIds.length) return [];
    const users = await this.users
      .find({
        role: 'student',
        deactivated: false,
        emailVerified: true,
        followedTags: { $in: tagIds },
        ...(actorId ? { _id: { $ne: actorId } } : {}),
      })
      .select('_id')
      .lean<{ _id: Types.ObjectId }[]>();
    return users.map((user) => user._id.toString());
  }

  async activeAdminIds() {
    const users = await this.users
      .find({
        role: 'admin',
        deactivated: { $ne: true },
        emailVerified: true,
      })
      .select('_id')
      .lean<{ _id: Types.ObjectId }[]>();
    return users.map((user) => user._id.toString());
  }

  async courseEnrolleeIds(courseId: string, actorId?: string) {
    const enrolments = await this.enrolments
      .find({
        courseId,
        ...(actorId ? { userId: { $ne: actorId } } : {}),
      })
      .select('userId')
      .lean<{ userId: Types.ObjectId }[]>();
    return enrolments.map((item) => item.userId.toString());
  }

  private async present(records: StoredNotification[]) {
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

  private isDuplicateKey(error: unknown) {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    );
  }
}
