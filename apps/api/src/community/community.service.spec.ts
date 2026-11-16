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
import { encodeQuestionCursor } from './utils/question-cursor';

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

describe('CommunityService cursor feed', () => {
  const date = new Date('2026-11-14T00:00:00.000Z');
  const first = { _id: new Types.ObjectId(), createdAt: date, voteScore: 3 };
  const second = { _id: new Types.ObjectId(), createdAt: date, voteScore: 3 };
  const topic = new Types.ObjectId();
  const records = {
    populate: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn(),
  };
  const questions = {
    find: jest.fn().mockReturnValue(records),
    exists: jest.fn().mockResolvedValue({ _id: first._id }),
    create: jest.fn(),
  };
  const tags = {
    distinct: jest.fn().mockResolvedValue([topic]),
    countDocuments: jest.fn().mockResolvedValue(1),
  };
  const gateway = { emitQuestionCreated: jest.fn() };
  const service = new CommunityService(
    questions as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    tags as never,
    {} as never,
    gateway as never,
  );
  beforeEach(() => jest.clearAllMocks());

  it('fetches one extra row and advances through identical timestamps by ID', async () => {
    records.lean
      .mockResolvedValueOnce([second, first])
      .mockResolvedValueOnce([first]);
    const page = await service.feed({ limit: 1 });
    expect(page).toEqual({
      items: [second],
      hasNextPage: true,
      nextCursor: encodeQuestionCursor(second),
      headCursor: encodeQuestionCursor(second),
    });
    expect(records.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(records.limit).toHaveBeenCalledWith(2);
    await expect(
      service.feed({ limit: 1, cursor: page.nextCursor! }),
    ).resolves.toMatchObject({
      items: [first],
      hasNextPage: false,
      nextCursor: null,
    });
    expect(questions.find).toHaveBeenLastCalledWith({
      $and: [
        { status: 'visible' },
        {
          $or: [
            { createdAt: { $lt: date } },
            { createdAt: date, _id: { $lt: second._id } },
          ],
        },
      ],
    });
  });

  it('uses votes for Popular and chronological reconciliation for filtered Unanswered', async () => {
    records.lean.mockResolvedValueOnce([]);
    await service.feed({
      sort: 'votes',
      cursor: encodeQuestionCursor(second, true),
    });
    expect(records.sort).toHaveBeenCalledWith({
      voteScore: -1,
      createdAt: -1,
      _id: -1,
    });
    expect(questions.find).toHaveBeenCalledWith({
      $and: [
        { status: 'visible' },
        {
          $or: [
            { voteScore: { $lt: 3 } },
            { voteScore: 3, createdAt: { $lt: date } },
            { voteScore: 3, createdAt: date, _id: { $lt: second._id } },
          ],
        },
      ],
    });
    await expect(
      service.feed({
        sort: 'unanswered',
        tag: String(topic),
        q: 'C++',
        since: encodeQuestionCursor(second),
      }),
    ).resolves.toEqual({ hasNewQuestions: true });
    expect(questions.exists).toHaveBeenCalledWith({
      $and: [
        {
          status: 'visible',
          answerCount: 0,
          tagIds: topic,
          $or: [{ title: /C\+\+/i }, { tagIds: { $in: [topic] } }],
        },
        {
          $or: [
            { createdAt: { $gt: date } },
            { createdAt: date, _id: { $gt: second._id } },
          ],
        },
      ],
    });
    await expect(service.feed({ cursor: 'bad!' })).rejects.toHaveProperty(
      'status',
      400,
    );
    await expect(
      service.feed({ sort: 'votes', cursor: encodeQuestionCursor(second) }),
    ).rejects.toHaveProperty('status', 400);
  });

  it('emits one public event after save and none for hidden or failed writes', async () => {
    const user = {
      id: String(first._id),
      role: 'student' as const,
      email: 'reader@example.test',
    };
    const dto = {
      title: 'Visible question',
      body: 'A body for the test.',
      tagIds: [String(topic)],
    };
    questions.create
      .mockRejectedValueOnce(new Error('Save failed'))
      .mockResolvedValueOnce({ ...first, status: 'hidden' })
      .mockResolvedValueOnce({ ...second, status: 'visible', tagIds: [topic] });
    await expect(service.create(user, dto)).rejects.toThrow('Save failed');
    await service.create(user, dto);
    expect(gateway.emitQuestionCreated).not.toHaveBeenCalled();
    await service.create(user, dto);
    expect(gateway.emitQuestionCreated).toHaveBeenCalledTimes(1);
    expect(gateway.emitQuestionCreated).toHaveBeenCalledWith({
      questionId: String(second._id),
      createdAt: date.toISOString(),
      tagIds: [String(topic)],
    });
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

describe('CommunityService notifications after saving contributions', () => {
  function setup() {
    const authorId = new Types.ObjectId();
    const actorId = new Types.ObjectId().toString();
    const questionId = new Types.ObjectId().toString();
    const answerId = new Types.ObjectId();
    const answer = { _id: answerId };
    const comment = { _id: new Types.ObjectId() };
    const questions = {
      findOne: jest.fn().mockResolvedValue({ authorId }),
      findByIdAndUpdate: jest.fn().mockResolvedValue(undefined),
    };
    const answers = {
      create: jest.fn().mockResolvedValue(answer),
      findOne: jest.fn().mockResolvedValue({ authorId, questionId }),
    };
    const comments = { create: jest.fn().mockResolvedValue(comment) };
    const notifications = {
      createNotification: jest.fn().mockResolvedValue(null),
    };
    const service = new CommunityService(
      questions as never,
      answers as never,
      comments as never,
      {} as never,
      {} as never,
      {} as never,
      notifications as never,
      {} as never,
    );
    const actor = {
      id: actorId,
      role: 'student' as const,
      email: 'actor@example.test',
    };
    return {
      authorId,
      actor,
      questionId,
      answer,
      comment,
      service,
      notifications,
    };
  }

  it('notifies the question author after an answer is saved', async () => {
    const { authorId, actor, questionId, service, notifications } = setup();
    await service.answer(questionId, actor, { body: 'A useful answer.' });

    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: authorId.toString(),
        actorId: actor.id,
        entityId: questionId,
      }),
    );
  });

  it('returns the saved answer even when its notification is unavailable', async () => {
    const { actor, questionId, service, notifications, answer } = setup();
    notifications.createNotification.mockRejectedValue(
      new Error('Notification unavailable'),
    );
    await expect(
      service.answer(questionId, actor, { body: 'A useful answer.' }),
    ).resolves.toBe(answer);
    expect(notifications.createNotification).toHaveBeenCalledTimes(1);
  });

  it('returns the saved reply even when its notification is unavailable', async () => {
    const { actor, service, notifications, answer, comment } = setup();
    notifications.createNotification.mockRejectedValue(
      new Error('Notification unavailable'),
    );
    await expect(
      service.comment('answer', String(answer._id), actor, {
        body: 'A useful reply.',
      }),
    ).resolves.toBe(comment);
    expect(notifications.createNotification).toHaveBeenCalledTimes(1);
  });
});
