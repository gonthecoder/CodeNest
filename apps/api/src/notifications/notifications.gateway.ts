import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Model } from 'mongoose';
import { Server, Socket } from 'socket.io';
import { User } from '../auth/schemas/user.schema';
import { AuthUser } from '../common';

@Injectable()
@WebSocketGateway({
  cors: {
    origin: process.env.WEB_ORIGIN || 'http://localhost:5173',
    credentials: true,
  },
})
export class NotificationsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer() private server!: Server;

  constructor(
    private readonly jwt: JwtService,
    @InjectModel(User.name) private readonly users: Model<User>,
  ) {}

  async handleConnection(client: Socket) {
    const authToken = client.handshake.auth.token;
    const headerToken = client.handshake.headers.authorization;
    const token =
      typeof authToken === 'string'
        ? authToken
        : typeof headerToken === 'string' && headerToken.startsWith('Bearer ')
          ? headerToken.slice(7)
          : undefined;
    if (!token) return client.disconnect(true);
    try {
      const payload = this.jwt.verify<AuthUser>(token);
      if (!/^[a-f\d]{24}$/i.test(payload.id))
        throw new Error('Invalid subject');
      const user = await this.users.exists({
        _id: payload.id,
        deactivated: false,
        emailVerified: true,
      });
      if (!user) throw new Error('Account unavailable');
      client.data.userId = payload.id;
      await client.join([this.room(payload.id), 'verified-users']);
      client.emit('session:ready');
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    delete client.data.userId;
  }

  emitToUser(userId: string, notification: unknown) {
    this.server.to(this.room(userId)).emit('notification:new', notification);
  }

  emitChangedToUser(userId: string, reason?: 'assessments-cleared') {
    const room = this.server.to(this.room(userId));
    if (reason) room.emit('notifications:changed', reason);
    else room.emit('notifications:changed');
  }

  emitQuestionCreated(question: {
    questionId: string;
    createdAt: string;
    tagIds: string[];
  }) {
    this.server?.to('verified-users').emit('question:created', question);
  }

  private room(userId: string) {
    return `user:${userId}`;
  }
}
