import { Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { NotificationsService } from './notifications.service';
import { NotificationPresenterService } from './services/notification-presenter.service';
import { CreateNotificationInput } from './types/notification-input';
import {
  NotificationEntityType,
  NotificationType,
} from './types/notification.types';

// Fan-out is best-effort: failures are logged with this prefix instead of thrown.
const spyOnWarn = () =>
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
afterEach(() => jest.restoreAllMocks());

const id = (value: number) =>
  new Types.ObjectId(value.toString(16).padStart(24, '0'));
const recipient = id(1).toString();
const actor = id(2).toString();

function stored(overrides: Record<string, unknown> = {}) {
  return {
    _id: id(10),
    recipientId: id(1),
    actorId: undefined,
    type: NotificationType.SYSTEM,
    title: 'A notification',
    entityType: 'system',
    entityId: undefined,
    dedupeKey: 'fixture',
    metadata: {},
    isRead: false,
    readAt: undefined,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T01:00:00Z'),
    ...overrides,
  };
}

function query<T>(value: T) {
  return {
    select: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(value),
  };
}

function fixture(records = [stored()]) {
  const events: string[] = [];
  const notificationQuery = query(records);
  const userQuery = query<unknown[]>([]);
  const questionQuery = query<unknown[]>([]);
  const courseQuery = query<unknown[]>([]);
  const quizQuery = query<unknown[]>([]);
  const enrolmentQuery = query<unknown[]>([]);
  const notifications = {
    create: jest.fn().mockImplementation(async () => {
      events.push('persist');
      return records[0];
    }),
    bulkWrite: jest.fn().mockResolvedValue({ upsertedIds: {} }),
    find: jest.fn().mockReturnValue(notificationQuery),
    countDocuments: jest.fn().mockResolvedValue(records.length),
  };
  const users = { find: jest.fn().mockReturnValue(userQuery) };
  const questions = { find: jest.fn().mockReturnValue(questionQuery) };
  const courses = { find: jest.fn().mockReturnValue(courseQuery) };
  const quizzes = { find: jest.fn().mockReturnValue(quizQuery) };
  const enrolments = { find: jest.fn().mockReturnValue(enrolmentQuery) };
  const storage = { signedGet: jest.fn() };
  const gateway = {
    emitToUser: jest.fn().mockImplementation(() => events.push('emit')),
  };
  const service = new NotificationsService(
    notifications as never,
    users as never,
    enrolments as never,
    gateway as never,
    new NotificationPresenterService(
      users as never,
      questions as never,
      courses as never,
      quizzes as never,
      storage as never,
    ),
  );
  return {
    service,
    notifications,
    users,
    questions,
    courses,
    quizzes,
    enrolments,
    storage,
    gateway,
    notificationQuery,
    userQuery,
    questionQuery,
    courseQuery,
    quizQuery,
    enrolmentQuery,
    events,
  };
}

const input = (
  overrides: Partial<CreateNotificationInput> = {},
): CreateNotificationInput => ({
  recipientId: recipient,
  actorId: actor,
  type: NotificationType.QUESTION_ANSWERED,
  title: 'New answer',
  entityType: 'question',
  entityId: id(3).toString(),
  metadata: { answerId: id(4).toString() },
  dedupeKey: 'answer:4',
  ...overrides,
});

const listQuery = { filter: 'all' as const, page: 1, limit: 20 };

describe('Notification delivery and presentation contracts', () => {
  it('persists recipient-scoped dedupe and ObjectIds before presenting/emitting', async () => {
    const f = fixture();
    const value = input();
    const result = await f.service.createNotification(value);
    expect(f.notifications.create).toHaveBeenCalledWith({
      ...value,
      recipientId: id(1),
      actorId: id(2),
      entityId: id(3),
      dedupeKey: `${recipient}:answer:4`,
    });
    expect(f.gateway.emitToUser).toHaveBeenCalledWith(recipient, result);
    expect(f.events).toEqual(['persist', 'emit']);
    expect(result).toEqual({
      id: id(10).toString(),
      recipientId: recipient,
      actor: null,
      type: NotificationType.SYSTEM,
      title: 'A notification',
      entityType: 'system',
      entityId: undefined,
      entityLabel: undefined,
      metadata: {},
      isRead: false,
      readAt: undefined,
      createdAt: '2026-01-01T00:00:00.000Z',
      isAvailable: true,
    });
  });

  it('allows explicit self notification and absent actor/entity', async () => {
    const f = fixture();
    await f.service.createNotification(
      input({ actorId: recipient, allowSelf: true }),
    );
    await f.service.createNotification(
      input({ actorId: undefined, entityId: undefined }),
    );
    expect(f.notifications.create).toHaveBeenCalledTimes(2);
    expect(f.notifications.create.mock.calls[0][0]).toEqual(
      expect.objectContaining({ allowSelf: true, actorId: id(1) }),
    );
    expect(f.notifications.create.mock.calls[1][0]).toEqual(
      expect.objectContaining({ actorId: undefined, entityId: undefined }),
    );
    expect(f.gateway.emitToUser).toHaveBeenCalledTimes(2);
  });

  it('returns null without presentation or emit for duplicate-key creation', async () => {
    const f = fixture();
    f.notifications.create.mockRejectedValue({ code: 11000 });
    await expect(f.service.createNotification(input())).resolves.toBeNull();
    expect(f.users.find).not.toHaveBeenCalled();
    expect(f.questions.find).not.toHaveBeenCalled();
    expect(f.gateway.emitToUser).not.toHaveBeenCalled();
  });

  it.each([
    ['other database error', new Error('database unavailable')],
    ['string duplicate code', { code: '11000' }],
    ['null', null],
    ['primitive', 'failure'],
  ])(
    'logs %s instead of throwing, without emitting',
    async (_name, failure) => {
      const f = fixture();
      const warn = spyOnWarn();
      f.notifications.create.mockRejectedValue(failure);
      await expect(f.service.createNotification(input())).resolves.toBeNull();
      expect(warn).toHaveBeenCalledWith(
        'notification.delivery.failed step=create',
      );
      expect(f.gateway.emitToUser).not.toHaveBeenCalled();
    },
  );

  it('does not undo persistence or emit if presentation fails', async () => {
    const f = fixture([stored({ entityType: 'question', entityId: id(3) })]);
    spyOnWarn();
    f.questionQuery.lean.mockRejectedValue(new Error('entity read failed'));
    await expect(f.service.createNotification(input())).resolves.toBeNull();
    expect(f.events).toEqual(['persist']);
    expect(f.notifications.create).toHaveBeenCalledTimes(1);
    expect(f.gateway.emitToUser).not.toHaveBeenCalled();
  });

  it('keeps the persistent write when the emit fails', async () => {
    const f = fixture();
    spyOnWarn();
    f.gateway.emitToUser.mockImplementation(() => {
      throw new Error('socket emit failed');
    });
    await expect(f.service.createNotification(input())).resolves.toBeNull();
    expect(f.notifications.create).toHaveBeenCalledTimes(1);
    expect(f.gateway.emitToUser).toHaveBeenCalledTimes(1);
  });

  it('skips an entirely ineligible bulk without any database or emit call', async () => {
    const f = fixture();
    await expect(f.service.createManyNotifications([])).resolves.toEqual([]);
    await expect(
      f.service.createManyNotifications([input({ actorId: recipient })]),
    ).resolves.toEqual([]);
    expect(f.notifications.bulkWrite).not.toHaveBeenCalled();
    expect(f.notifications.find).not.toHaveBeenCalled();
    expect(f.gateway.emitToUser).not.toHaveBeenCalled();
  });

  it('uses unordered recipient-scoped insert-only upserts and emits only newly upserted records', async () => {
    const records = [stored(), stored({ _id: id(11), recipientId: id(5) })];
    const f = fixture(records);
    f.notifications.bulkWrite.mockResolvedValue({
      upsertedIds: { 0: id(10), 2: id(11) },
    });
    const values = [
      input(),
      input({ dedupeKey: 'existing' }),
      input({ recipientId: id(5).toString(), metadata: undefined }),
      input({ actorId: recipient }),
      input({ actorId: recipient, allowSelf: true, dedupeKey: 'self' }),
    ];
    const result = await f.service.createManyNotifications(values);
    const eligible = [values[0], values[1], values[2], values[4]];
    expect(f.notifications.bulkWrite).toHaveBeenCalledWith(
      eligible.map((value) => ({
        updateOne: {
          filter: { dedupeKey: `${value.recipientId}:${value.dedupeKey}` },
          update: {
            $setOnInsert: {
              recipientId: new Types.ObjectId(value.recipientId),
              actorId: new Types.ObjectId(value.actorId),
              type: value.type,
              title: value.title,
              entityType: value.entityType,
              entityId: new Types.ObjectId(value.entityId),
              metadata: value.metadata || {},
              isRead: false,
              dedupeKey: `${value.recipientId}:${value.dedupeKey}`,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
    expect(f.notifications.find).toHaveBeenCalledWith({
      _id: { $in: [id(10), id(11)] },
    });
    expect(result).toHaveLength(2);
    expect(f.gateway.emitToUser.mock.calls).toEqual([
      [recipient, result[0]],
      [id(5).toString(), result[1]],
    ]);
  });

  it('does not fetch or emit already-existing bulk records', async () => {
    const f = fixture();
    await expect(f.service.createManyNotifications([input()])).resolves.toEqual(
      [],
    );
    expect(f.notifications.find).not.toHaveBeenCalled();
    expect(f.gateway.emitToUser).not.toHaveBeenCalled();
  });

  it('logs a bulk write failure without reads or emits', async () => {
    const f = fixture();
    const warn = spyOnWarn();
    f.notifications.bulkWrite.mockRejectedValue(new Error('bulk failure'));
    await expect(f.service.createManyNotifications([input()])).resolves.toEqual(
      [],
    );
    expect(warn).toHaveBeenCalledWith(
      'notification.delivery.failed step=create-many',
    );
    expect(f.notifications.find).not.toHaveBeenCalled();
    expect(f.gateway.emitToUser).not.toHaveBeenCalled();
  });

  it.each(['fetch', 'presentation'])(
    'retains bulk persistence but emits nothing when %s fails',
    async (boundary) => {
      const f = fixture([stored({ entityType: 'question', entityId: id(3) })]);
      const failure = new Error(`${boundary} failure`);
      spyOnWarn();
      f.notifications.bulkWrite.mockResolvedValue({
        upsertedIds: { 0: id(10) },
      });
      if (boundary === 'fetch')
        f.notificationQuery.lean.mockRejectedValue(failure);
      else f.questionQuery.lean.mockRejectedValue(failure);
      await expect(
        f.service.createManyNotifications([input()]),
      ).resolves.toEqual([]);
      expect(f.notifications.bulkWrite).toHaveBeenCalledTimes(1);
      expect(
        f.notifications.bulkWrite.mock.invocationCallOrder[0],
      ).toBeLessThan(f.notifications.find.mock.invocationCallOrder[0]);
      expect(f.gateway.emitToUser).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      'activeAdminIds',
      (service: NotificationsService) => service.activeAdminIds(),
    ],
    [
      'recipientsFollowingTags',
      (service: NotificationsService) =>
        service.recipientsFollowingTags([id(7).toString()]),
    ],
  ])(
    'returns no recipients and logs when %s cannot read users',
    async (_name, lookup) => {
      const f = fixture();
      const warn = spyOnWarn();
      f.users.find.mockImplementation(() => {
        throw new Error('users unavailable');
      });
      await expect(lookup(f.service)).resolves.toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
    },
  );

  it('selects only active verified students following tags, optionally excluding the actor', async () => {
    const f = fixture();
    f.userQuery.lean.mockResolvedValue([{ _id: id(1) }, { _id: id(6) }]);
    await expect(f.service.recipientsFollowingTags([])).resolves.toEqual([]);
    expect(f.users.find).not.toHaveBeenCalled();
    for (const actorId of [undefined, actor]) {
      await expect(
        f.service.recipientsFollowingTags([id(7).toString()], actorId),
      ).resolves.toEqual([recipient, id(6).toString()]);
      expect(f.users.find).toHaveBeenLastCalledWith({
        role: 'student',
        deactivated: false,
        emailVerified: true,
        followedTags: { $in: [id(7).toString()] },
        ...(actorId ? { _id: { $ne: actorId } } : {}),
      });
    }
    expect(f.userQuery.select).toHaveBeenCalledWith('_id');
  });

  it('keeps course enrollee selection separate from account/role filtering', async () => {
    const f = fixture();
    f.enrolmentQuery.lean.mockResolvedValue([
      { userId: id(1) },
      { userId: id(2) },
    ]);
    for (const actorId of [undefined, actor]) {
      await expect(
        f.service.courseEnrolleeIds(id(8).toString(), actorId),
      ).resolves.toEqual([recipient, actor]);
      expect(f.enrolments.find).toHaveBeenLastCalledWith({
        courseId: id(8).toString(),
        ...(actorId ? { userId: { $ne: actorId } } : {}),
      });
    }
    expect(f.enrolmentQuery.select).toHaveBeenCalledWith('userId');
    expect(f.users.find).not.toHaveBeenCalled();
  });

  it('queries actors once, signs avatars for one hour and preserves read/metadata serialization', async () => {
    const records = [
      stored({
        actorId: id(2),
        metadata: { score: 80 },
        isRead: true,
        readAt: new Date('2026-01-02T00:00:00Z'),
      }),
      stored({ _id: id(11), actorId: id(2), metadata: undefined }),
    ];
    const f = fixture(records);
    f.userQuery.lean.mockResolvedValue([
      { _id: id(2), displayName: 'Tutor', avatarPath: 'avatars/actor.jpg' },
    ]);
    f.storage.signedGet.mockResolvedValue({ url: 'signed-avatar' });
    const result = await f.service.getNotifications(recipient, listQuery);
    expect(f.users.find).toHaveBeenCalledTimes(1);
    expect(f.users.find).toHaveBeenCalledWith({ _id: { $in: [actor] } });
    expect(f.userQuery.select).toHaveBeenCalledWith('displayName avatarPath');
    expect(f.storage.signedGet).toHaveBeenCalledTimes(1);
    expect(f.storage.signedGet).toHaveBeenCalledWith('avatars/actor.jpg', 3600);
    expect(result.items[0]).toEqual(
      expect.objectContaining({
        actor: { id: actor, displayName: 'Tutor', avatarUrl: 'signed-avatar' },
        metadata: { score: 80 },
        isRead: true,
        readAt: '2026-01-02T00:00:00.000Z',
      }),
    );
    expect(result.items[1].metadata).toEqual({});
  });

  it('suppresses asynchronous avatar signing failure but keeps the actor', async () => {
    const f = fixture([stored({ actorId: id(2) })]);
    f.userQuery.lean.mockResolvedValue([
      { _id: id(2), displayName: 'Tutor', avatarPath: 'avatars/actor.jpg' },
    ]);
    f.storage.signedGet.mockRejectedValue(new Error('R2 unavailable'));
    const result = await f.service.getNotifications(recipient, listQuery);
    expect(result.items[0].actor).toEqual({
      id: actor,
      displayName: 'Tutor',
      avatarUrl: undefined,
    });
  });

  it('retains the existing propagation of a synchronous storage failure', async () => {
    const f = fixture([stored({ actorId: id(2) })]),
      failure = new Error('synchronous adapter failure');
    f.userQuery.lean.mockResolvedValue([
      { _id: id(2), displayName: 'Tutor', avatarPath: 'avatars/actor.jpg' },
    ]);
    f.storage.signedGet.mockImplementation(() => {
      throw failure;
    });
    await expect(f.service.getNotifications(recipient, listQuery)).rejects.toBe(
      failure,
    );
  });

  it('uses null for a missing actor and skips signing an empty avatar path', async () => {
    const f = fixture([
      stored({ actorId: id(2) }),
      stored({ _id: id(11), actorId: id(6) }),
    ]);
    f.userQuery.lean.mockResolvedValue([
      { _id: id(6), displayName: 'Student', avatarPath: '' },
    ]);
    const result = await f.service.getNotifications(recipient, listQuery);
    expect(result.items[0].actor).toBeNull();
    expect(result.items[1].actor).toEqual({
      id: id(6).toString(),
      displayName: 'Student',
      avatarUrl: undefined,
    });
    expect(f.storage.signedGet).not.toHaveBeenCalled();
  });

  it.each([
    ['pending_review', NotificationType.COURSE_REVIEW_PENDING, true],
    ['published', NotificationType.COURSE_REVIEW_PENDING, false],
    ['draft', NotificationType.COURSE_REVIEW_PENDING, false],
    ['published', NotificationType.COURSE_PUBLISHED, true],
    ['hidden', NotificationType.COURSE_PUBLISHED, false],
    ['rejected', NotificationType.COURSE_PUBLISHED, false],
    ['draft', NotificationType.COURSE_APPROVED, true],
    ['rejected', NotificationType.COURSE_REJECTED, true],
    ['hidden', NotificationType.COURSE_HIDDEN, true],
    ['pending_review', NotificationType.COURSE_APPROVED, true],
  ])(
    'preserves availability for course status %s and type %s',
    async (status, type, isAvailable) => {
      const f = fixture([
        stored({ entityType: 'course', entityId: id(3), type }),
      ]);
      f.courseQuery.lean.mockResolvedValue([
        { _id: id(3), title: 'Course title', status },
      ]);
      const result = await f.service.getNotifications(recipient, listQuery);
      expect(f.courses.find).toHaveBeenCalledWith({ _id: { $in: [id(3)] } });
      expect(f.courseQuery.select).toHaveBeenCalledWith('_id title status');
      expect(result.items[0]).toEqual(
        expect.objectContaining({ entityLabel: 'Course title', isAvailable }),
      );
    },
  );

  it('scopes question/quiz availability, leaves missing course unavailable and preserves system/payment/recommendation fallbacks', async () => {
    const records = [
      stored({ entityType: 'question', entityId: id(3) }),
      stored({ _id: id(11), entityType: 'question', entityId: id(4) }),
      stored({ _id: id(12), entityType: 'quiz', entityId: id(5) }),
      stored({ _id: id(13), entityType: 'quiz', entityId: id(6) }),
      stored({
        _id: id(14),
        entityType: 'course',
        entityId: id(7),
        type: NotificationType.COURSE_REJECTED,
      }),
      ...(
        ['system', 'payment', 'recommendation'] as NotificationEntityType[]
      ).map((entityType, index) =>
        stored({ _id: id(15 + index), entityType, entityId: id(8) }),
      ),
      stored({ _id: id(18), entityType: 'question' }),
    ];
    const f = fixture(records);
    f.questionQuery.lean.mockResolvedValue([
      { _id: id(3), title: 'Visible question' },
    ]);
    f.quizQuery.lean.mockResolvedValue([
      { _id: id(5), title: 'Published quiz' },
    ]);
    const result = await f.service.getNotifications(recipient, listQuery);
    expect(f.questions.find).toHaveBeenCalledWith({
      _id: { $in: [id(3), id(4)] },
      status: 'visible',
    });
    expect(f.quizzes.find).toHaveBeenCalledWith({
      _id: { $in: [id(5), id(6)] },
      published: true,
    });
    expect(f.questionQuery.select).toHaveBeenCalledWith('_id title');
    expect(f.quizQuery.select).toHaveBeenCalledWith('_id title');
    expect(result.items.map((item) => item.isAvailable)).toEqual([
      true,
      false,
      true,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);
    expect(result.items.map((item) => item.entityLabel)).toEqual([
      'Visible question',
      undefined,
      'Published quiz',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('keeps unread filtering, stable ordering and pagination defaults', async () => {
    const f = fixture([]);
    await expect(
      f.service.getNotifications(recipient, {
        filter: 'unread',
        page: 0,
        limit: 0,
      }),
    ).resolves.toEqual({ items: [], page: 1, total: 0, pageCount: 1 });
    expect(f.notifications.find).toHaveBeenCalledWith({
      recipientId: id(1),
      isRead: false,
    });
    expect(f.notifications.countDocuments).toHaveBeenCalledWith({
      recipientId: id(1),
      isRead: false,
    });
    expect(f.notificationQuery.sort).toHaveBeenCalledWith({
      createdAt: -1,
      _id: -1,
    });
    expect(f.notificationQuery.skip).toHaveBeenCalledWith(0);
    expect(f.notificationQuery.limit).toHaveBeenCalledWith(20);
  });
});
