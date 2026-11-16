import { Types } from 'mongoose';
import { NotificationsGateway } from './notifications.gateway';

describe('NotificationsGateway authentication', () => {
  const userId = new Types.ObjectId().toString();
  const jwt = { verify: jest.fn() };
  const users = { exists: jest.fn() };
  const gateway = new NotificationsGateway(jwt as never, users as never);

  beforeEach(() => jest.clearAllMocks());

  it('joins the JWT subject room and ignores client-provided identity', async () => {
    jwt.verify.mockReturnValue({
      id: userId,
      role: 'student',
      email: 'student@example.com',
    });
    users.exists.mockResolvedValue({ _id: userId });
    const client = {
      handshake: {
        auth: { token: 'signed-token', userId: 'spoofed-user' },
        headers: {},
        query: { userId: 'spoofed-user' },
      },
      data: {},
      join: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn(),
      emit: jest.fn(),
    };

    await gateway.handleConnection(client as never);

    expect(jwt.verify).toHaveBeenCalledWith('signed-token');
    expect(client.join).toHaveBeenCalledWith([
      `user:${userId}`,
      'verified-users',
    ]);
    expect(client.emit).toHaveBeenCalledWith('session:ready');
    expect(client.data).toEqual({ userId });
  });

  it('disconnects a socket with an invalid token', async () => {
    jwt.verify.mockImplementation(() => {
      throw new Error('invalid');
    });
    const client = {
      handshake: { auth: { token: 'invalid' }, headers: {} },
      data: {},
      join: jest.fn(),
      disconnect: jest.fn(),
    };

    await gateway.handleConnection(client as never);

    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(client.join).not.toHaveBeenCalled();
  });

  it('emits only to the recipient private room', () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    Reflect.set(gateway, 'server', { to });

    gateway.emitToUser(userId, { id: 'notification-1' });

    expect(to).toHaveBeenCalledWith(`user:${userId}`);
    expect(emit).toHaveBeenCalledWith('notification:new', {
      id: 'notification-1',
    });
  });

  it('sends assessment refresh signals to the owner without result data', () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    Reflect.set(gateway, 'server', { to });

    gateway.emitChangedToUser(userId);
    gateway.emitChangedToUser(userId, 'assessments-cleared');

    expect(to.mock.calls).toEqual([[`user:${userId}`], [`user:${userId}`]]);
    expect(emit.mock.calls).toEqual([
      ['notifications:changed'],
      ['notifications:changed', 'assessments-cleared'],
    ]);
  });

  it('broadcasts each new question once to the authenticated room', () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    Reflect.set(gateway, 'server', { to });
    const event = {
      questionId: 'question-1',
      createdAt: '2026-11-14T00:00:00.000Z',
      tagIds: ['first-tag', 'second-tag'],
    };
    gateway.emitQuestionCreated(event);
    expect(to).toHaveBeenCalledWith('verified-users');
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('question:created', event);
  });
});
