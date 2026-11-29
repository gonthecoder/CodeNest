import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { User } from '../../auth/schemas/user.schema';
import { AccountUnavailableException } from '../../common/exceptions';
import {
  AssistantReply,
  GoalProposal,
  StoredRoadmap,
} from '../types/learning-assistant.types';
import { LearningMessagesQueryDto } from '../dto/learning-assistant-query.dto';
import { LearningMessage } from '../schemas/learning-message.schema';
import { LearningRoadmap } from '../schemas/learning-roadmap.schema';

export type AssistantState = LearningRoadmap & { _id: Types.ObjectId };
export type StoredMessage = LearningMessage & {
  _id: Types.ObjectId;
  createdAt: Date;
};
export type AssistantTurn = {
  state: AssistantState;
  turnId: Types.ObjectId;
  userMessage: StoredMessage;
};
export const learningConflict = () =>
  new ConflictException({
    code: 'LEARNING_STATE_CONFLICT',
    message:
      'Your learning data or conversation changed. Refresh and try again.',
  });

@Injectable()
export class LearningAssistantStore {
  private readonly logger = new Logger(LearningAssistantStore.name);
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(LearningRoadmap.name)
    private readonly states: Model<LearningRoadmap>,
    @InjectModel(LearningMessage.name)
    private readonly messages: Model<LearningMessage>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  read(userId: string) {
    return this.states.findOne({ userId }).lean<AssistantState | null>();
  }

  private async transaction<T>(
    userId: string,
    work: (session: ClientSession, goal: string | null) => Promise<T>,
  ) {
    await Promise.all([this.states.init(), this.messages.init()]);
    return this.connection.transaction(async (session) => {
      // Serialize assistant writes with profile changes and learning-data resets on the same user document.
      const user = await this.users
        .findOneAndUpdate(
          { _id: userId, deactivated: false, emailVerified: true },
          { $inc: { learningAssistantRevision: 1 } },
          { session, new: true },
        )
        .select('learningGoal')
        .lean();
      if (!user) throw new AccountUnavailableException();
      return work(session, user.learningGoal?.trim() || null);
    });
  }

  private async state(userId: string, session: ClientSession) {
    return this.states
      .findOne({ userId })
      .session(session)
      .lean<AssistantState | null>();
  }

  private requireRevision(
    state: AssistantState | null,
    expected: number,
  ): asserts state is AssistantState {
    if (!state || state.revision !== expected) throw learningConflict();
  }

  async begin(
    userId: string,
    expectedRevision: number,
    content: string,
  ): Promise<AssistantTurn> {
    return this.transaction(userId, async (session) => {
      let state = await this.state(userId, session);
      if (!state && expectedRevision === 0) {
        const [created] = await this.states.create([{ userId }], { session });
        state = created.toObject() as AssistantState;
      }
      this.requireRevision(state, expectedRevision);
      if (
        state.operationId &&
        state.operationExpiresAt &&
        state.operationExpiresAt.getTime() > Date.now()
      )
        throw new ConflictException({
          code: 'LEARNING_TURN_BUSY',
          message: 'A reply is already being prepared. Please wait.',
        });
      const turnId = new Types.ObjectId();
      const operationExpiresAt = new Date(Date.now() + 300_000);
      await this.states.updateOne(
        { _id: state._id, revision: state.revision },
        {
          $inc: { revision: 1 },
          $set: { operationId: turnId, operationExpiresAt },
        },
        { session },
      );
      const [message] = await this.messages.create(
        [
          {
            _id: turnId,
            userId,
            conversationId: state.conversationId,
            turnId,
            role: 'user',
            content,
          },
        ],
        { session },
      );
      return {
        state: {
          ...state,
          revision: state.revision + 1,
          operationId: turnId,
          operationExpiresAt,
        },
        turnId,
        userMessage: message.toObject() as StoredMessage,
      };
    });
  }

  async recent(turn: AssistantTurn) {
    return this.messages
      .find({
        userId: turn.state.userId,
        conversationId: turn.state.conversationId,
        _id: { $lt: turn.turnId },
      })
      .sort({ _id: -1 })
      .limit(6)
      .select('role content')
      .lean<StoredMessage[]>();
  }

  async finish(
    turn: AssistantTurn,
    goal: string | null,
    reply: AssistantReply,
    changes: { pendingGoal?: GoalProposal; pending?: StoredRoadmap } = {},
  ) {
    const userId = String(turn.state.userId);
    return this.transaction(userId, async (session, currentGoal) => {
      if (currentGoal !== goal) throw learningConflict();
      const state = await this.states
        .findOneAndUpdate(
          {
            _id: turn.state._id,
            userId,
            revision: turn.state.revision,
            conversationId: turn.state.conversationId,
            operationId: turn.turnId,
          },
          {
            $inc: { revision: 1 },
            $set: { operationId: null, operationExpiresAt: null, ...changes },
          },
          { session, new: true },
        )
        .lean<AssistantState | null>();
      if (!state) throw learningConflict();
      const [message] = await this.messages.create(
        [
          {
            userId,
            conversationId: state.conversationId,
            turnId: turn.turnId,
            role: 'assistant',
            content: reply.content,
            reply,
          },
        ],
        { session },
      );
      return { state, message: message.toObject() as StoredMessage };
    });
  }

  async release(turn: AssistantTurn) {
    try {
      await this.states.updateOne(
        {
          _id: turn.state._id,
          userId: turn.state.userId,
          revision: turn.state.revision,
          operationId: turn.turnId,
        },
        {
          $inc: { revision: 1 },
          $set: { operationId: null, operationExpiresAt: null },
        },
      );
    } catch {
      this.logger.warn('learning.turn.release_failed');
    }
  }

  async history(userId: string, query: LearningMessagesQueryDto) {
    const state = await this.read(userId);
    if (!state)
      return { state, items: [] as StoredMessage[], nextCursor: null };
    const items = await this.messages
      .find({
        userId,
        conversationId: state.conversationId,
        ...(query.before
          ? { _id: { $lt: new Types.ObjectId(query.before) } }
          : {}),
      })
      .sort({ _id: -1 })
      .limit(query.limit + 1)
      .lean<StoredMessage[]>();
    const hasMore = items.length > query.limit;
    const page = items.slice(0, query.limit);
    const current = await this.read(userId);
    if (String(current?.conversationId) !== String(state.conversationId))
      return { state: current, items: [] as StoredMessage[], nextCursor: null };
    const nextCursor = hasMore ? String(page[page.length - 1]._id) : null;
    return { state: current, items: page.reverse(), nextCursor };
  }

  async clearChat(userId: string, revision: number) {
    return this.transaction(userId, async (session) => {
      const state = await this.state(userId, session);
      if (!state && revision === 0) return null;
      this.requireRevision(state, revision);
      await this.messages.deleteMany({ userId }, { session });
      return this.states
        .findOneAndUpdate(
          { _id: state._id, revision },
          {
            $inc: { revision: 1 },
            $set: {
              conversationId: new Types.ObjectId(),
              pendingGoal: null,
              pending: null,
              operationId: null,
              operationExpiresAt: null,
            },
          },
          { session, new: true },
        )
        .lean<AssistantState | null>();
    });
  }

  async confirmGoal(userId: string, revision: number, proposalId: string) {
    return this.transaction(userId, async (session, goal) => {
      const state = await this.state(userId, session);
      if (!state?.pendingGoal || state.pendingGoal.id !== proposalId)
        throw new NotFoundException('Goal proposal not found.');
      this.requireRevision(state, revision);
      if (state.pendingGoal.baseGoal !== goal) throw learningConflict();
      await this.users.updateOne(
        { _id: userId },
        { $set: { learningGoal: state.pendingGoal.goal } },
        { session },
      );
      return this.states
        .findOneAndUpdate(
          { _id: state._id, revision },
          {
            $inc: { revision: 1 },
            $set: {
              pendingGoal: null,
              pending: null,
              operationId: null,
              operationExpiresAt: null,
            },
          },
          { session, new: true },
        )
        .lean<AssistantState | null>();
    });
  }

  async discard(
    userId: string,
    revision: number,
    field: 'pendingGoal' | 'pending',
    proposalId: string,
  ) {
    return this.transaction(userId, async (session) => {
      const state = await this.state(userId, session);
      if (!state?.[field] || state[field].id !== proposalId)
        throw new NotFoundException('Proposal not found.');
      this.requireRevision(state, revision);
      return this.states
        .findOneAndUpdate(
          { _id: state._id, revision },
          {
            $inc: { revision: 1 },
            $set: {
              [field]: null,
              operationId: null,
              operationExpiresAt: null,
            },
          },
          { session, new: true },
        )
        .lean<AssistantState | null>();
    });
  }

  async accept(
    userId: string,
    revision: number,
    proposalId: string,
    fingerprint: string,
  ) {
    return this.transaction(userId, async (session, goal) => {
      const state = await this.state(userId, session);
      if (state?.active?.id === proposalId) return state;
      if (!state?.pending || state.pending.id !== proposalId)
        throw new NotFoundException('Roadmap proposal not found.');
      this.requireRevision(state, revision);
      if (
        state.pending.fingerprint !== fingerprint ||
        state.pending.goal !== goal ||
        state.pending.baseActiveVersion !== state.activeVersion
      )
        throw learningConflict();
      return this.states
        .findOneAndUpdate(
          { _id: state._id, revision },
          {
            $inc: { revision: 1, activeVersion: 1 },
            $set: {
              active: { ...state.pending, version: state.activeVersion + 1 },
              pending: null,
              operationId: null,
              operationExpiresAt: null,
            },
          },
          { session, new: true },
        )
        .lean<AssistantState | null>();
    });
  }
}
