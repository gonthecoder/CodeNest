import { NotFoundException, RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { Types } from 'mongoose';
import { JwtAuthGuard } from '../common';
import { CommunityController } from './controllers/community.controller';
import { CommunityService } from './services/community.service';

describe('CommunityService question search', () => {
  it('matches literal text in the title or a topic name while applying filters and pagination', async () => {
    const selectedTopic = new Types.ObjectId();
    const matchingTopic = new Types.ObjectId();
    const tags = { distinct: jest.fn().mockResolvedValue([matchingTopic]) };
    const query = {
      populate: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockResolvedValue([]),
    };
    const questions = {
      find: jest.fn().mockReturnValue(query),
      countDocuments: jest.fn().mockResolvedValue(13),
    };
    const service = new CommunityService(
      questions as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      tags as never,
      {} as never,
    );

    await expect(
      service.list({
        q: '  C++  ',
        tag: selectedTopic.toString(),
        sort: 'unanswered',
        page: 2,
      }),
    ).resolves.toMatchObject({ page: 2, pageCount: 2, total: 13 });
    expect(tags.distinct).toHaveBeenCalledWith('_id', { name: /C\+\+/i });
    const filter = {
      status: 'visible',
      tagIds: selectedTopic,
      answerCount: 0,
      $or: [{ title: /C\+\+/i }, { tagIds: { $in: [matchingTopic] } }],
    };
    expect(questions.find).toHaveBeenCalledWith(filter);
    expect(questions.countDocuments).toHaveBeenCalledWith(filter);
    expect(query.skip).toHaveBeenCalledWith(12);
    expect(query.limit).toHaveBeenCalledWith(12);
    expect(query.sort).toHaveBeenLastCalledWith({ createdAt: -1, _id: -1 });

    await service.list({ sort: 'votes' });
    expect(query.sort).toHaveBeenLastCalledWith({
      voteScore: -1,
      createdAt: -1,
      _id: -1,
    });
    await service.list({});
    expect(query.sort).toHaveBeenLastCalledWith({ createdAt: -1, _id: -1 });
  });
});

describe('CommunityService persisted personal votes', () => {
  const questionId = new Types.ObjectId();
  const answerId = new Types.ObjectId();
  const reader = {
    id: new Types.ObjectId().toString(),
    role: 'student' as const,
    email: 'reader@example.com',
  };
  const questions = { findOne: jest.fn() };
  const answers = { find: jest.fn() };
  const votes = { find: jest.fn() };
  const service = new CommunityService(
    questions as never,
    answers as never,
    {} as never,
    votes as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const selected = (value: unknown) => ({
    select: jest
      .fn()
      .mockReturnValue({ lean: jest.fn().mockResolvedValue(value) }),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    questions.findOne.mockReturnValue(selected({ _id: questionId }));
    answers.find.mockReturnValue(selected([{ _id: answerId }]));
    votes.find.mockReturnValue(selected([]));
  });

  it('reads only this reader and the visible question and its visible answers', async () => {
    votes.find.mockReturnValue(
      selected([
        { targetId: questionId, value: 1 },
        { targetId: answerId, value: -1 },
      ]),
    );
    await expect(
      service.myVotes(questionId.toString(), reader),
    ).resolves.toEqual({
      [questionId.toString()]: 1,
      [answerId.toString()]: -1,
    });
    expect(questions.findOne).toHaveBeenCalledWith({
      _id: questionId.toString(),
      status: 'visible',
    });
    expect(answers.find).toHaveBeenCalledWith({
      questionId: questionId.toString(),
      status: 'visible',
    });
    expect(votes.find).toHaveBeenCalledWith({
      userId: reader.id,
      $or: [
        { targetType: 'question', targetId: questionId },
        { targetType: 'answer', targetId: { $in: [answerId] } },
      ],
    });
  });

  it('returns no selections for a reader with no votes', async () => {
    await expect(
      service.myVotes(questionId.toString(), reader),
    ).resolves.toEqual({});
  });

  it('does not expose votes for a missing or hidden question', async () => {
    questions.findOne.mockReturnValue(selected(null));
    await expect(
      service.myVotes(questionId.toString(), reader),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(answers.find).not.toHaveBeenCalled();
    expect(votes.find).not.toHaveBeenCalled();
  });

  it('requires JWT for personal votes and leaves the public detail route unguarded', () => {
    const route = CommunityController.prototype.myVotes;
    expect(Reflect.getMetadata(PATH_METADATA, route)).toBe(
      'questions/:id/my-votes',
    );
    expect(Reflect.getMetadata(METHOD_METADATA, route)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(GUARDS_METADATA, route)).toEqual([JwtAuthGuard]);
    expect(
      Reflect.getMetadata(
        GUARDS_METADATA,
        CommunityController.prototype.detail,
      ),
    ).toBeUndefined();
  });
});

describe('CommunityService accepted answers', () => {
  const questions = { findOne: jest.fn(), findByIdAndUpdate: jest.fn() };
  const answers = { findOne: jest.fn() };
  const service = new CommunityService(
    questions as never,
    answers as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('cannot accept a hidden question or answer', async () => {
    const questionId = new Types.ObjectId().toString();
    const answerId = new Types.ObjectId().toString();
    questions.findOne.mockResolvedValue(null);
    answers.findOne.mockResolvedValue(null);

    await expect(
      service.accept(questionId, answerId, {
        id: new Types.ObjectId().toString(),
        role: 'student',
        email: 'student@example.com',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(questions.findOne).toHaveBeenCalledWith({
      _id: questionId,
      status: 'visible',
    });
    expect(answers.findOne).toHaveBeenCalledWith({
      _id: answerId,
      status: 'visible',
    });
  });
});

describe('CommunityService vote state', () => {
  it('returns the newly selected vote when switching direction', async () => {
    const targetId = new Types.ObjectId();
    const authorId = new Types.ObjectId();
    const existing = {
      value: 1,
      save: jest.fn().mockResolvedValue(undefined),
    };
    const questions = {
      findOne: jest.fn().mockResolvedValue({
        _id: targetId,
        authorId,
        voteScore: 3,
      }),
      findByIdAndUpdate: jest.fn().mockResolvedValue(undefined),
    };
    const votes = { findOne: jest.fn().mockResolvedValue(existing) };
    const service = new CommunityService(
      questions as never,
      {} as never,
      {} as never,
      votes as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.vote(
        'question',
        targetId.toString(),
        {
          id: new Types.ObjectId().toString(),
          role: 'student',
          email: 'student@example.com',
        },
        -1,
      ),
    ).resolves.toEqual({ voteScore: 1, activeVote: -1 });
    expect(existing.value).toBe(-1);
  });
});

describe('CommunityService answer notifications', () => {
  it('notifies the question author after an answer is saved', async () => {
    const authorId = new Types.ObjectId();
    const actorId = new Types.ObjectId().toString();
    const questionId = new Types.ObjectId().toString();
    const answerId = new Types.ObjectId();
    const questions = {
      findOne: jest.fn().mockResolvedValue({ authorId }),
      findByIdAndUpdate: jest.fn().mockResolvedValue(undefined),
    };
    const answers = {
      create: jest.fn().mockResolvedValue({ _id: answerId }),
    };
    const notifications = { createNotification: jest.fn() };
    const service = new CommunityService(
      questions as never,
      answers as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      notifications as never,
    );

    await service.answer(
      questionId,
      { id: actorId, role: 'student', email: 'actor@example.com' },
      { body: 'A useful answer.' },
    );

    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: authorId.toString(),
        actorId,
        entityId: questionId,
      }),
    );
  });
});
