import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { CommunityService } from './community.service';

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
