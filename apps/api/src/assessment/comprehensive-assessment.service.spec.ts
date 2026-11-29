import { Types } from 'mongoose';
import { ComprehensiveAssessmentService } from './services/comprehensive-assessment.service';
import {
  gradeOverallAssessment,
  OVERALL_BLUEPRINT_VERSION,
  OVERALL_POLICY_VERSION,
  OVERALL_RULES,
  OVERALL_TOPICS,
  OVERALL_TRACK,
} from './utils/comprehensive-assessment';

const ownerId = String(new Types.ObjectId());
const attemptId = new Types.ObjectId();
const now = new Date('2026-11-16T01:00:00Z');
const questions = OVERALL_TOPICS.flatMap((topic) =>
  Array.from({ length: 4 }, (_, index) => ({
    id: String(new Types.ObjectId()),
    topic,
    stem: `Synthetic question ${topic.slug} ${index}`,
    options: ['Choice A', 'Choice B', 'Choice C', 'Choice D'],
    answerIndex: index,
    difficulty: index < 2 ? ('beginner' as const) : ('intermediate' as const),
  })),
);
const choices = questions.map(({ id, answerIndex }) => ({
  questionId: id,
  answerIndex,
}));
const result = gradeOverallAssessment(
  questions,
  new Map(
    choices.map(({ questionId, answerIndex }) => [questionId, answerIndex]),
  ),
);
const active = {
  _id: attemptId,
  ownerId,
  trackId: OVERALL_TRACK.id,
  trackTitle: OVERALL_TRACK.title,
  blueprintVersion: OVERALL_BLUEPRINT_VERSION,
  policyVersion: OVERALL_POLICY_VERSION,
  rules: OVERALL_RULES,
  startedAt: now,
  expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
  status: 'in-progress',
  questions,
};

function query<T>(value: T) {
  return {
    select: jest.fn().mockReturnThis(),
    session: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(value),
  };
}

function fixture() {
  const session = { id: 'fake-transaction' };
  const attempts = {
    init: jest.fn().mockResolvedValue(undefined),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    exists: jest
      .fn()
      .mockReturnValue({ session: jest.fn().mockResolvedValue(null) }),
    create: jest.fn(),
    updateOne: jest.fn(),
  };
  const questionBank = { find: jest.fn() };
  const tags = { find: jest.fn() };
  const users = {
    updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
    find: jest.fn(),
  };
  const connection = {
    transaction: jest.fn((work: (value: unknown) => Promise<unknown>) =>
      work(session),
    ),
  };
  return {
    attempts,
    questionBank,
    tags,
    users,
    session,
    service: new ComprehensiveAssessmentService(
      attempts as never,
      questionBank as never,
      tags as never,
      users as never,
      connection as never,
    ),
  };
}

describe('ComprehensiveAssessmentService', () => {
  beforeEach(() => jest.useFakeTimers({ now }));
  afterEach(() => jest.useRealTimers());

  it('lists shortages and prevents a new attempt when the approved pool is empty', async () => {
    const { attempts, service, tags, questionBank, users } = fixture();
    attempts.findOne.mockReturnValue(query(null));
    const tagId = new Types.ObjectId();
    tags.find.mockReturnValue(
      query([{ _id: tagId, name: 'JavaScript', slug: 'javascript' }]),
    );
    questionBank.find.mockReturnValue(query([]));
    users.find.mockReturnValue(query([]));
    await expect(service.summary(ownerId)).resolves.toMatchObject({
      readiness: {
        ready: false,
        shortages: expect.arrayContaining([
          {
            slug: 'javascript',
            name: 'JavaScript',
            beginner: 0,
            intermediate: 0,
            missingBeginner: 1,
            missingIntermediate: 2,
            missingTotal: 4,
          },
        ]),
      },
      activeAttemptId: null,
      latestResult: null,
      achievement: null,
    });
    await expect(service.start(ownerId)).rejects.toMatchObject({ status: 409 });
    expect(questionBank.find).toHaveBeenCalledWith({
      tagId: { $in: [tagId] },
      source: 'manual',
      status: 'approved',
      difficulty: { $in: ['beginner', 'intermediate'] },
    });
    expect(attempts.create).not.toHaveBeenCalled();
  });

  it('checks the owner and resumes the exact eligible snapshot without rebuilding the bank', async () => {
    const { attempts, service, session, users, tags } = fixture();
    attempts.findOne.mockReturnValue(query(active));
    const attempt = await service.start(ownerId);
    expect(attempts.findOne).toHaveBeenCalledWith({
      ownerId,
      trackId: OVERALL_TRACK.id,
      policyVersion: OVERALL_POLICY_VERSION,
      status: 'in-progress',
    });
    expect(users.updateOne).toHaveBeenCalledWith(
      { _id: ownerId, emailVerified: true, deactivated: false },
      { $inc: { __v: 1 } },
      { session, timestamps: false },
    );
    expect(attempt).toMatchObject({
      id: String(attemptId),
      status: 'in-progress',
      questions: questions.map(({ id, topic, stem, options }) => ({
        id,
        topic,
        stem,
        options,
      })),
    });
    expect(JSON.stringify(attempt)).not.toMatch(
      /answerIndex|explanation|ownerId|difficulty/,
    );
    expect(tags.find).not.toHaveBeenCalled();
    expect(attempts.create).not.toHaveBeenCalled();
  });

  it('refuses attempts owned by someone else', async () => {
    const { attempts, service } = fixture();
    const other = String(new Types.ObjectId());
    attempts.findOne.mockReturnValue(query(null));
    await expect(service.get(other, String(attemptId))).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      service.submit(other, String(attemptId), choices),
    ).rejects.toMatchObject({
      status: 404,
    });
    expect(attempts.findOne.mock.calls).toEqual([
      [{ _id: String(attemptId), ownerId: other }],
      [{ _id: String(attemptId), ownerId: other }],
    ]);
    expect(attempts.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('can show an expired attempt but cannot submit it', async () => {
    const { attempts, service } = fixture();
    attempts.findOne.mockReturnValue(query({ ...active, expiresAt: now }));
    const expired = await service.get(ownerId, String(attemptId));
    expect(expired).toMatchObject({ id: String(attemptId), status: 'expired' });
    expect(expired).not.toHaveProperty('questions');
    await expect(
      service.submit(ownerId, String(attemptId), choices),
    ).rejects.toMatchObject({
      status: 409,
    });
    expect(attempts.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it.each([
    ['duplicate', [choices[1], ...choices.slice(1)]],
    [
      'substituted',
      [
        { questionId: String(new Types.ObjectId()), answerIndex: 0 },
        ...choices.slice(1),
      ],
    ],
    [
      'option out of range',
      [{ ...choices[0], answerIndex: 4 }, ...choices.slice(1)],
    ],
    ['unanswered', choices.slice(1)],
  ])('rejects %s answers before persisting', async (_reason, invalid) => {
    const { attempts, service } = fixture();
    attempts.findOne.mockReturnValue(query(active));
    await expect(
      service.submit(ownerId, String(attemptId), invalid),
    ).rejects.toMatchObject({
      status: 400,
    });
    expect(attempts.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('persists one graded snapshot and achievement, then replays it without grading again', async () => {
    const { attempts, service, session, questionBank } = fixture();
    const submitted = {
      ...active,
      status: 'submitted',
      submittedAt: now,
      result,
      achievedAt: now,
    };
    attempts.findOne
      .mockReturnValueOnce(query(active))
      .mockReturnValueOnce(query(submitted));
    attempts.findOneAndUpdate.mockReturnValue(query(submitted));
    const response = await service.submit(ownerId, String(attemptId), choices);
    expect(response).toMatchObject({
      status: 'submitted',
      passed: true,
      score: { correct: 28, total: 28 },
      achievement: {
        attemptId: String(attemptId),
        achievedAt: now.toISOString(),
      },
    });
    expect(attempts.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: String(attemptId),
        ownerId,
        status: 'in-progress',
        expiresAt: { $gt: now },
      },
      {
        $set: {
          status: 'submitted',
          submittedAt: now,
          result,
          answers: choices,
          achievedAt: now,
        },
      },
      { new: true, session, runValidators: true },
    );
    const retry = await service.submit(
      ownerId,
      String(attemptId),
      choices.map((choice) => ({ ...choice, answerIndex: 0 })),
    );
    expect(retry).toEqual(response);
    expect(attempts.findOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(questionBank.find).not.toHaveBeenCalled();
  });

  it('omits a second badge on another passing attempt for the same track and policy', async () => {
    const { attempts, service } = fixture();
    attempts.findOne.mockReturnValue(query(active));
    attempts.exists.mockReturnValue({
      session: jest.fn().mockResolvedValue({ _id: 'older' }),
    });
    attempts.findOneAndUpdate.mockReturnValue(
      query({
        ...active,
        status: 'submitted',
        submittedAt: now,
        result,
      }),
    );
    const submitted = await service.submit(ownerId, String(attemptId), choices);
    expect(submitted).toMatchObject({ passed: true, achievement: null });
    expect(attempts.findOneAndUpdate.mock.calls[0][1].$set).not.toHaveProperty(
      'achievedAt',
    );
  });
});
