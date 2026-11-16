import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { NotificationsService } from './notifications.service';
import { NotificationPresenterService } from './services/notification-presenter.service';
import { NotificationType } from './types/notification.types';

const stored = (overrides: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(),
  recipientId: new Types.ObjectId(),
  type: NotificationType.SYSTEM,
  title: 'System message',
  entityType: 'system',
  metadata: {},
  isRead: false,
  createdAt: new Date('2026-09-01T00:00:00Z'),
  updatedAt: new Date('2026-09-01T00:00:00Z'),
  ...overrides,
});

function queryResult<T>(value: T) {
  return {
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(value),
  };
}

describe('NotificationsService ownership and read state', () => {
  const notifications = {
    find: jest.fn(),
    countDocuments: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateMany: jest.fn(),
    create: jest.fn(),
    bulkWrite: jest.fn(),
    deleteMany: jest.fn(),
  };
  const users = { find: jest.fn() };
  const questions = { find: jest.fn() };
  const courses = { find: jest.fn() };
  const gateway = { emitToUser: jest.fn() };
  const service = new NotificationsService(
    notifications as never,
    users as never,
    {} as never,
    gateway as never,
    new NotificationPresenterService(
      users as never,
      questions as never,
      courses as never,
      {} as never,
      {} as never,
    ),
  );

  beforeEach(() => jest.clearAllMocks());

  it('clears only result notifications belonging to the authenticated user', async () => {
    const userId = new Types.ObjectId();
    await service.clearAssessmentResults(userId.toString());
    expect(notifications.deleteMany).toHaveBeenCalledWith({
      recipientId: userId,
      type: {
        $in: [
          NotificationType.QUIZ_RESULT,
          NotificationType.SKILL_ESTIMATE_IMPROVED,
        ],
      },
    });
  });

  it('retrieves only the authenticated user notifications', async () => {
    const userId = new Types.ObjectId().toString();
    notifications.find.mockReturnValue(queryResult([]));
    notifications.countDocuments.mockResolvedValue(0);

    await service.getNotifications(userId, {
      filter: 'all',
      page: 1,
      limit: 20,
    });

    expect(notifications.find).toHaveBeenCalledWith({
      recipientId: new Types.ObjectId(userId),
    });
    expect(notifications.countDocuments).toHaveBeenCalledWith({
      recipientId: new Types.ObjectId(userId),
    });
  });

  it('returns the live entity title without duplicating it in the notification', async () => {
    const userId = new Types.ObjectId().toString();
    const entityId = new Types.ObjectId();
    const item = stored({
      recipientId: new Types.ObjectId(userId),
      entityType: 'question',
      entityId,
    });
    notifications.find.mockReturnValue(queryResult([item]));
    notifications.countDocuments.mockResolvedValue(1);
    questions.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest
        .fn()
        .mockResolvedValue([
          { _id: entityId, title: 'How does useEffect cleanup work?' },
        ]),
    });

    const result = await service.getNotifications(userId, {
      filter: 'all',
      page: 1,
      limit: 20,
    });

    expect(result.items[0]).toEqual(
      expect.objectContaining({
        entityLabel: 'How does useEffect cleanup work?',
        isAvailable: true,
      }),
    );
  });

  it('keeps a pending course review notification available to its admin', async () => {
    const userId = new Types.ObjectId().toString();
    const entityId = new Types.ObjectId();
    const item = stored({
      recipientId: new Types.ObjectId(userId),
      type: NotificationType.COURSE_REVIEW_PENDING,
      entityType: 'course',
      entityId,
    });
    notifications.find.mockReturnValue(queryResult([item]));
    notifications.countDocuments.mockResolvedValue(1);
    courses.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        {
          _id: entityId,
          title: 'Course awaiting review',
          status: 'pending_review',
        },
      ]),
    });

    const result = await service.getNotifications(userId, {
      filter: 'all',
      page: 1,
      limit: 20,
    });

    expect(result.items[0]).toEqual(
      expect.objectContaining({
        entityLabel: 'Course awaiting review',
        isAvailable: true,
      }),
    );
  });

  it('keeps a rejected course decision available to its tutor', async () => {
    const userId = new Types.ObjectId().toString();
    const entityId = new Types.ObjectId();
    const item = stored({
      recipientId: new Types.ObjectId(userId),
      type: NotificationType.COURSE_REJECTED,
      entityType: 'course',
      entityId,
      metadata: { reviewNote: 'Add captions to the lesson video.' },
    });
    notifications.find.mockReturnValue(queryResult([item]));
    notifications.countDocuments.mockResolvedValue(1);
    courses.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        {
          _id: entityId,
          title: 'Course requiring changes',
          status: 'rejected',
        },
      ]),
    });

    const result = await service.getNotifications(userId, {
      filter: 'all',
      page: 1,
      limit: 20,
    });

    expect(result.items[0]).toEqual(
      expect.objectContaining({
        entityLabel: 'Course requiring changes',
        isAvailable: true,
      }),
    );
  });

  it('counts unread notifications for only the authenticated user', async () => {
    notifications.countDocuments.mockResolvedValue(4);
    await expect(service.getUnreadCount('user-1')).resolves.toEqual({
      count: 4,
    });
    expect(notifications.countDocuments).toHaveBeenCalledWith({
      recipientId: 'user-1',
      isRead: false,
    });
  });

  it("cannot mark another user's notification as read", async () => {
    const lean = jest.fn().mockResolvedValue(null);
    notifications.findOneAndUpdate.mockReturnValue({ lean });
    await expect(
      service.markAsRead('user-1', new Types.ObjectId().toString()),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(notifications.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ recipientId: 'user-1' }),
      expect.anything(),
      { new: true },
    );
  });

  it('marks one owned notification as read', async () => {
    const item = stored({ isRead: true, readAt: new Date() });
    notifications.findOneAndUpdate.mockReturnValue({
      lean: jest.fn().mockResolvedValue(item),
    });
    await expect(
      service.markAsRead(item.recipientId.toString(), item._id.toString()),
    ).resolves.toEqual(
      expect.objectContaining({ id: item._id.toString(), isRead: true }),
    );
  });

  it('marks all unread notifications as read', async () => {
    notifications.updateMany.mockResolvedValue({ modifiedCount: 3 });
    await expect(service.markAllAsRead('user-1')).resolves.toEqual(
      expect.objectContaining({ updatedCount: 3 }),
    );
    expect(notifications.updateMany).toHaveBeenCalledWith(
      { recipientId: 'user-1', isRead: false },
      { $set: { isRead: true, readAt: expect.any(Date) } },
    );
  });

  it('does not create an actor notification for the same recipient', async () => {
    await expect(
      service.createNotification({
        recipientId: 'same-user',
        actorId: 'same-user',
        type: NotificationType.QUESTION_ANSWERED,
        title: 'New answer',
        entityType: 'question',
        dedupeKey: 'answer-1',
      }),
    ).resolves.toBeNull();
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('targets only active verified admin accounts', async () => {
    const adminIds = [new Types.ObjectId(), new Types.ObjectId()];
    users.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue(adminIds.map((_id) => ({ _id }))),
    });

    await expect(service.activeAdminIds()).resolves.toEqual(
      adminIds.map(String),
    );
    expect(users.find).toHaveBeenCalledWith({
      role: 'admin',
      deactivated: { $ne: true },
      emailVerified: true,
    });
  });
});
