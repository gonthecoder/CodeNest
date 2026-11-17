import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { User } from '../auth/schemas/user.schema';
import { Enrolment } from '../courses/schemas/enrolment.schema';
import { NotificationQueryDto } from './dto/notification-query.dto';
import { NotificationsGateway } from './notifications.gateway';
import { Notification } from './schemas/notification.schema';
import { NotificationPresenterService } from './services/notification-presenter.service';
import { CreateNotificationInput } from './types/notification-input';
import { StoredNotification } from './types/stored-notification';
import { NotificationType } from './types/notification.types';
import { isDuplicateKeyError } from '../common/utils/mongo-errors';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectModel(Notification.name)
    private readonly notifications: Model<Notification>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    private readonly gateway: NotificationsGateway,
    private readonly presenter: NotificationPresenterService,
  ) {}

  // Fan-out follows a change the caller has already saved, so a failure here is
  // logged and swallowed: callers never need their own try/catch.
  private async bestEffort<T>(
    step: string,
    fallback: T,
    work: () => Promise<T>,
  ) {
    try {
      return await work();
    } catch {
      this.logger.warn(`notification.delivery.failed step=${step}`);
      return fallback;
    }
  }

  createNotification(input: CreateNotificationInput) {
    if (!input.allowSelf && input.actorId === input.recipientId)
      return Promise.resolve(null);
    return this.bestEffort('create', null, async () => {
      let created: StoredNotification;
      try {
        created = (await this.notifications.create({
          ...input,
          recipientId: new Types.ObjectId(input.recipientId),
          actorId: input.actorId
            ? new Types.ObjectId(input.actorId)
            : undefined,
          entityId: input.entityId
            ? new Types.ObjectId(input.entityId)
            : undefined,
          dedupeKey: `${input.recipientId}:${input.dedupeKey}`,
        })) as StoredNotification;
      } catch (error) {
        if (isDuplicateKeyError(error)) return null;
        throw error;
      }
      const [dto] = await this.presenter.present([created]);
      this.gateway.emitToUser(input.recipientId, dto);
      return dto;
    });
  }

  createManyNotifications(inputs: CreateNotificationInput[]) {
    return this.bestEffort('create-many', [], async () => {
      const createdIds = await this.storeNotifications(inputs);
      if (!createdIds.length) return [];
      const created = await this.notifications
        .find({ _id: { $in: createdIds } })
        .lean<StoredNotification[]>();
      const dtos = await this.presenter.present(created);
      for (const dto of dtos) this.gateway.emitToUser(dto.recipientId, dto);
      return dtos;
    });
  }

  /** Transactional variant: unlike the methods above, it throws so the caller's transaction can abort. */
  async storeNotifications(
    inputs: CreateNotificationInput[],
    session?: ClientSession,
  ) {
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
      { ordered: false, ...(session ? { session } : {}) },
    );
    return Object.values(result.upsertedIds);
  }

  notifyChanged(userId: string, reason?: 'assessments-cleared') {
    try {
      this.gateway.emitChangedToUser(userId, reason);
    } catch {
      this.logger.warn('Could not send a notification refresh hint.');
    }
  }

  async clearAssessmentResults(userId: string, session?: ClientSession) {
    const filter = {
      recipientId: new Types.ObjectId(userId),
      type: {
        $in: [
          NotificationType.QUIZ_RESULT,
          NotificationType.SKILL_ESTIMATE_IMPROVED,
        ],
      },
    };
    await (session
      ? this.notifications.deleteMany(filter, { session })
      : this.notifications.deleteMany(filter));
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
      items: await this.presenter.present(records),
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
    const [dto] = await this.presenter.present([notification]);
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

  recipientsFollowingTags(tagIds: string[], actorId?: string) {
    if (!tagIds.length) return Promise.resolve([]);
    return this.bestEffort('recipients-following-tags', [], async () => {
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
    });
  }

  activeAdminIds() {
    return this.bestEffort('active-admins', [], async () => {
      const users = await this.users
        .find({
          role: 'admin',
          deactivated: { $ne: true },
          emailVerified: true,
        })
        .select('_id')
        .lean<{ _id: Types.ObjectId }[]>();
      return users.map((user) => user._id.toString());
    });
  }

  courseEnrolleeIds(courseId: string, actorId?: string) {
    return this.bestEffort('course-enrollees', [], async () => {
      const enrolments = await this.enrolments
        .find({
          courseId,
          ...(actorId ? { userId: { $ne: actorId } } : {}),
        })
        .select('userId')
        .lean<{ userId: Types.ObjectId }[]>();
      return enrolments.map((item) => item.userId.toString());
    });
  }
}
