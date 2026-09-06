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
    };

    await gateway.handleConnection(client as never);

    expect(jwt.verify).toHaveBeenCalledWith('signed-token');
    expect(client.join).toHaveBeenCalledWith(`user:${userId}`);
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
});
