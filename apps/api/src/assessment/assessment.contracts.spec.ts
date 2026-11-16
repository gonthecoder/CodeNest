import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { mongo, Types } from 'mongoose';
import { QuestionCreateDto } from './dto/assessment.dto';
import { AssessmentService } from './services/assessment.service';

const id = (value: number) =>
  new Types.ObjectId(value.toString(16).padStart(24, '0'));
const query = <T>(value: T) => {
  const promise = Promise.resolve(value);
  return {
    then: promise.then.bind(promise),
    populate: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    session: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
  };
};
const questionContent = {
  stem: 'Which value is returned?',
  options: ['One', 'Two', 'Three', 'Four'],
  answerIndex: 0,
  explanation: 'The first option is returned.',
};
function fixture() {
  const user = {
    id: id(1).toString(),
    role: 'tutor' as const,
    email: 'tutor@example.test',
  };
  const dto = {
    tagId: id(20).toString(),
    learningOutcome: 'Understand return values',
    difficulty: 'beginner' as const,
    ...questionContent,
  };
  const items = [0, 1, 2].map((index) => ({
    _id: id(30 + index),
    tutorId: id(1),
    tagId: id(index === 2 ? 21 : 20),
    status: 'approved',
    stem: `Question ${index}`,
    options: ['One', 'Two', 'Three', 'Four'],
    answerIndex: index,
    explanation: `Explanation ${index}`,
    difficulty: 'beginner',
    source: 'seed',
    learningOutcome: 'Private author notes',
  }));
  const quiz = {
    _id: id(40),
    title: 'Quiz fixture',
    tutorId: id(1),
    published: true,
    tagIds: [{ _id: id(20), name: 'Topic one' }],
    questionIds: items,
  };
  const quizQuery = query(quiz);
  const session = { id: 'assessment-transaction' };
  const question = { ...items[0], save: jest.fn().mockResolvedValue('saved') };
  const editableQuestion = query(question);
  const dependencies = {
    questions: {
      create: jest.fn().mockResolvedValue('stored'),
      find: jest.fn().mockReturnValue(query(items)),
      findOne: jest.fn().mockReturnValue(editableQuestion),
      updateMany: jest.fn().mockResolvedValue({ modifiedCount: items.length }),
    },
    quizzes: {
      find: jest.fn().mockReturnValue(query([quiz])),
      findOne: jest.fn().mockReturnValue(quizQuery),
      findOneAndUpdate: jest
        .fn()
        .mockResolvedValue({ ...quiz, published: false }),
      exists: jest.fn().mockReturnValue(query(null)),
      create: jest.fn().mockResolvedValue([quiz]),
    },
    attempts: {
      create: jest.fn(async ([{ _id }]: { _id: Types.ObjectId }[]) => [{ _id }]),
    },
    tags: {
      exists: jest.fn().mockResolvedValue(true),
      countDocuments: jest.fn().mockReturnValue(query(2)),
    },
    courses: { findById: jest.fn().mockResolvedValue({ tutorId: id(1) }) },
    users: { updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }) },
    analytics: { skillEstimateImprovement: jest.fn().mockResolvedValue(null) },
    recommendations: {
      forUser: jest.fn().mockResolvedValue({ courses: ['recommendation'] }),
    },
    notifications: {
      courseEnrolleeIds: jest.fn().mockResolvedValue([id(2).toString()]),
      recipientsFollowingTags: jest.fn().mockResolvedValue([id(3).toString()]),
      createManyNotifications: jest.fn().mockResolvedValue([]),
      storeNotifications: jest.fn().mockResolvedValue([id(56)]),
      notifyChanged: jest.fn(),
    },
    connection: {
      transaction: jest.fn(
        (work: (session: { id: string }) => Promise<unknown>) => work(session),
      ),
    },
  };
  const service = new AssessmentService(
    dependencies.questions as never,
    dependencies.quizzes as never,
    dependencies.attempts as never,
    dependencies.tags as never,
    dependencies.courses as never,
    dependencies.users as never,
    dependencies.analytics as never,
    dependencies.recommendations as never,
    dependencies.notifications as never,
    dependencies.connection as never,
  );
  const quizDto = {
    title: 'Quiz fixture',
    tagIds: [id(20).toString(), id(21).toString()],
    questionIds: items.map((item) => item._id.toString()),
  };
  const answers = [
    { questionId: id(32).toString(), answerIndex: 2 },
    { questionId: id(30).toString(), answerIndex: 0 },
    { questionId: id(31).toString(), answerIndex: 3 },
  ];
  return {
    service,
    dependencies,
    user,
    dto,
    items,
    quiz,
    quizQuery,
    editableQuestion,
    question,
    session,
    quizDto,
    answers,
  };
}
describe('Assessment contracts', () => {
  it('stores a manual draft for the authenticated tutor and an active topic', async () => {
    const f = fixture();
    await expect(f.service.createQuestion(f.user, f.dto)).resolves.toBe(
      'stored',
    );
    expect(f.dependencies.tags.exists).toHaveBeenCalledWith({
      _id: f.dto.tagId,
      active: true,
    });
    expect(f.dependencies.questions.create).toHaveBeenCalledWith({
      ...f.dto,
      tutorId: f.user.id,
      source: 'manual',
      status: 'draft',
    });
  });

  it('rejects an inactive topic before saving a manual question', async () => {
    const f = fixture();
    f.dependencies.tags.exists.mockResolvedValue(false);
    await expect(f.service.createQuestion(f.user, f.dto)).rejects.toThrow(
      'Select an active tag.',
    );
    expect(f.dependencies.questions.create).not.toHaveBeenCalled();
  });

  it.each([
    ['One', ' one ', 'Three', 'Four'],
    [' ', 'Two', 'Three', 'Four'],
  ])(
    'rejects blank or duplicate choices in both create and edit',
    async (...options) => {
      const f = fixture();
      await expect(
        f.service.createQuestion(f.user, { ...f.dto, options }),
      ).rejects.toThrow('Provide four distinct options.');
      await expect(
        f.service.edit(id(30).toString(), f.user, { ...f.dto, options }),
      ).rejects.toThrow('Provide four distinct options.');
      expect(f.dependencies.questions.create).not.toHaveBeenCalled();
      expect(f.dependencies.connection.transaction).not.toHaveBeenCalled();
    },
  );

  it('validates manual question fields at the HTTP boundary', async () => {
    const { dto } = fixture();
    const pipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    const metadata = { type: 'body' as const, metatype: QuestionCreateDto };
    await expect(
      pipe.transform({ ...dto, stem: '  ' + dto.stem + '  ' }, metadata),
    ).resolves.toMatchObject(dto);
    for (const invalid of [
      { answerIndex: 4 },
      { answerIndex: '0' },
      { stem: '        ' },
      { options: ['Only one'] },
      { tagId: 'not-a-mongo-id' },
      { tutorId: id(2).toString() },
      { status: 'approved' },
      { source: 'seed' },
    ]) {
      await expect(
        pipe.transform({ ...dto, ...invalid }, metadata),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('checks ownership and all quiz references before writing changes within the transaction', async () => {
    const f = fixture();
    const questionId = f.question._id.toString();
    await expect(f.service.edit(questionId, f.user, f.dto)).resolves.toBe(
      'saved',
    );
    expect(f.dependencies.questions.findOne).toHaveBeenCalledWith({
      _id: questionId,
      tutorId: f.user.id,
    });
    expect(f.editableQuestion.session).toHaveBeenCalledWith(f.session);
    expect(f.dependencies.quizzes.exists).toHaveBeenCalledWith({
      questionIds: questionId,
    });
    expect(f.question.save).toHaveBeenCalledWith({ session: f.session });
    expect(f.question.status).toBe('draft');
    await expect(
      f.service.setStatus(questionId, f.user, 'approved'),
    ).resolves.toBe('saved');
    expect(f.question.status).toBe('approved');
  });

  it('rejects edits and status changes to a question used by an archived quiz', async () => {
    const f = fixture();
    const questionId = f.question._id.toString();
    const archived = query({ _id: f.quiz._id, published: false });
    f.dependencies.quizzes.exists.mockReturnValue(archived);
    await expect(
      f.service.edit(questionId, f.user, f.dto),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      f.service.setStatus(questionId, f.user, 'rejected'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(archived.session).toHaveBeenCalledWith(f.session);
    expect(f.question.save).not.toHaveBeenCalled();
  });

  it('lists both tutor quiz states and archives only a quiz owned by the tutor', async () => {
    const f = fixture();
    const quizId = f.quiz._id.toString();
    const bothStates = [f.quiz, { ...f.quiz, _id: id(41), published: false }];
    f.dependencies.quizzes.find.mockReturnValue(query(bothStates));
    await expect(f.service.listTutorQuizzes(f.user)).resolves.toEqual(
      bothStates,
    );
    expect(f.dependencies.quizzes.find).toHaveBeenCalledWith({
      tutorId: f.user.id,
    });
    await expect(f.service.archiveQuiz(quizId, f.user)).resolves.toEqual({
      _id: f.quiz._id,
      published: false,
    });
    expect(f.dependencies.quizzes.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: quizId, tutorId: f.user.id },
      { $set: { published: false } },
      { new: true },
    );
    f.dependencies.quizzes.findOneAndUpdate.mockResolvedValue(null);
    await expect(
      f.service.archiveQuiz(quizId, { ...f.user, id: id(2).toString() }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(f.dependencies.attempts.create).not.toHaveBeenCalled();
  });

  it('returns unavailable when a student opens or submits an archived quiz', async () => {
    const f = fixture();
    f.dependencies.quizzes.findOne.mockReturnValue(query(null));
    const quizId = f.quiz._id.toString();
    await expect(f.service.takeQuiz(quizId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      f.service.submit(
        quizId,
        { ...f.user, role: 'student' },
        { answers: f.answers },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(f.dependencies.quizzes.findOne.mock.calls).toEqual([
      [{ _id: quizId, published: true }],
      [{ _id: quizId, published: true }],
    ]);
    expect(f.dependencies.attempts.create).not.toHaveBeenCalled();
  });

  it('returns only approved questions and never exposes answers, explanations or author fields while loading a quiz', async () => {
    const f = fixture();
    f.quiz.questionIds.push({ ...f.items[0], _id: id(39), status: 'draft' });
    const result = await f.service.takeQuiz(f.quiz._id.toString());
    expect(result).toEqual({
      id: id(40).toString(),
      title: 'Quiz fixture',
      tags: f.quiz.tagIds,
      questions: f.items.slice(0, 3).map((item) => ({
        id: item._id.toString(),
        stem: item.stem,
        options: item.options,
        difficulty: item.difficulty,
      })),
    });
    expect(f.dependencies.quizzes.findOne).toHaveBeenCalledWith({
      _id: id(40).toString(),
      published: true,
    });
    expect(f.quizQuery.populate).toHaveBeenCalledWith('questionIds');
    for (const item of result.questions) {
      expect(item).not.toHaveProperty('answerIndex');
      expect(item).not.toHaveProperty('explanation');
      expect(item).not.toHaveProperty('tutorId');
    }
  });

  it('rejects a quiz with no remaining approved questions', async () => {
    const f = fixture();
    f.quiz.questionIds.forEach((item) => {
      item.status = 'rejected';
    });
    await expect(f.service.takeQuiz(f.quiz._id.toString())).rejects.toThrow(
      'This quiz has no approved questions available.',
    );
  });

  it.each([false, true])(
    'commits the quiz and question fence before notifying (course=%s)',
    async (courseSpecific) => {
      const f = fixture(),
        order: string[] = [];
      f.dependencies.connection.transaction.mockImplementation(async (work) => {
        const created = await work(f.session);
        order.push('commit');
        return created;
      });
      f.dependencies.questions.updateMany.mockImplementation(async () => {
        order.push('fence');
        return { modifiedCount: f.items.length };
      });
      f.dependencies.quizzes.create.mockImplementation(async () => {
        order.push('save');
        return [f.quiz];
      });
      f.dependencies.notifications.courseEnrolleeIds.mockImplementation(
        async () => {
          order.push('course recipients');
          return [id(2).toString()];
        },
      );
      f.dependencies.notifications.recipientsFollowingTags.mockImplementation(
        async () => {
          order.push('tag recipients');
          return [id(3).toString()];
        },
      );
      f.dependencies.notifications.createManyNotifications.mockImplementation(
        async () => {
          order.push('notify');
          return [];
        },
      );
      const dto = {
        ...f.quizDto,
        ...(courseSpecific ? { courseId: id(10).toString() } : {}),
      };
      await expect(f.service.createQuiz(f.user, dto)).resolves.toBe(f.quiz);
      expect(order).toEqual([
        'fence',
        'save',
        'commit',
        courseSpecific ? 'course recipients' : 'tag recipients',
        'notify',
      ]);
      expect(f.dependencies.questions.updateMany).toHaveBeenCalledWith(
        { _id: { $in: dto.questionIds }, status: 'approved' },
        { $inc: { __v: 1 } },
        { session: f.session, timestamps: false },
      );
      expect(f.dependencies.quizzes.create).toHaveBeenCalledWith(
        [{ ...dto, tutorId: f.user.id, published: true }],
        { session: f.session },
      );
      expect(
        f.dependencies.notifications.createManyNotifications,
      ).toHaveBeenCalledWith([
        expect.objectContaining({
          recipientId: id(courseSpecific ? 2 : 3).toString(),
          actorId: f.user.id,
          type: 'QUIZ_AVAILABLE',
          entityType: 'quiz',
          entityId: id(40).toString(),
          dedupeKey: `quiz-available:${id(40)}`,
        }),
      ]);
    },
  );

  it.each([
    'missing tags',
    'missing questions',
    'other tutor',
    'unselected topic',
  ])('does not publish a quiz with %s', async (condition) => {
    const f = fixture();
    if (condition === 'missing tags')
      f.dependencies.tags.countDocuments.mockReturnValue(query(1));
    if (condition === 'missing questions')
      f.dependencies.questions.find.mockReturnValue(query([]));
    if (condition === 'other tutor') f.items[0].tutorId = id(2);
    if (condition === 'unselected topic') f.items[0].tagId = id(99);
    await expect(
      f.service.createQuiz(f.user, f.quizDto),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(f.dependencies.quizzes.create).not.toHaveBeenCalled();
    expect(
      f.dependencies.notifications.createManyNotifications,
    ).not.toHaveBeenCalled();
  });

  it('commits the score and result notification before notifying the owner and returning recommendations', async () => {
    const f = fixture(),
      order: string[] = [],
      user = { ...f.user, role: 'student' as const };
    f.dependencies.attempts.create.mockImplementation(async ([{ _id }]) => {
      order.push('attempt');
      return [{ _id }];
    });
    f.dependencies.users.updateOne.mockImplementation(async () => {
      order.push('lock');
      return { matchedCount: 1 };
    });
    f.dependencies.notifications.storeNotifications.mockImplementation(
      async () => {
        order.push('notification');
        return [id(56)];
      },
    );
    f.dependencies.connection.transaction.mockImplementation(async (work) => {
      const result = await work(f.session);
      order.push('commit');
      return result;
    });
    f.dependencies.notifications.notifyChanged.mockImplementation(() => {
      order.push('socket');
    });
    f.dependencies.recommendations.forUser.mockImplementation(async () => {
      order.push('recommendation');
      return { courses: ['recommendation'] };
    });
    const result = await f.service.submit(id(40).toString(), user, {
      answers: f.answers,
    });
    expect(order).toEqual([
      'lock', 'attempt', 'notification', 'commit', 'socket', 'recommendation',
    ]);
    expect(result.attempt).toMatchObject({
      score: 67,
      tagScores: { [id(20).toString()]: 50, [id(21).toString()]: 100 },
    });
    expect(f.dependencies.attempts.create).toHaveBeenCalledWith(
      [
        {
          _id: new Types.ObjectId(result.attempt.id),
          studentId: user.id,
          quizId: id(40).toString(),
          answers: f.answers,
          score: 67,
          tagScores: result.attempt.tagScores,
        },
      ],
      { session: f.session },
    );
    expect(f.dependencies.users.updateOne).toHaveBeenCalledWith(
      { _id: user.id, deactivated: false, emailVerified: true },
      { $inc: { __v: 1 } },
      { session: f.session, timestamps: false },
    );
    expect(result.feedback).toEqual(
      f.items.map((item, index) => ({
        questionId: item._id.toString(),
        correctIndex: item.answerIndex,
        explanation: item.explanation,
        correct: index !== 1,
      })),
    );
    expect(
      f.dependencies.notifications.storeNotifications,
    ).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          allowSelf: true,
          actorId: user.id,
          recipientId: user.id,
          type: 'QUIZ_RESULT',
          metadata: { score: 67, attemptId: result.attempt.id },
        }),
      ],
      f.session,
    );
    expect(f.dependencies.notifications.notifyChanged).toHaveBeenCalledWith(user.id);
    expect(f.dependencies.analytics.skillEstimateImprovement).not.toHaveBeenCalled();
    expect(f.dependencies.recommendations.forUser).toHaveBeenCalledWith(user);
    expect(result.recommendations).toEqual({ courses: ['recommendation'] });
  });

  it.each([
    'missing answer',
    'duplicate answer',
    'out of range',
    'unknown question',
  ])('rejects %s before storing an attempt', async (condition) => {
    const f = fixture(),
      answers = [...f.answers];
    if (condition === 'missing answer') answers.pop();
    if (condition === 'duplicate answer') answers[1] = { ...answers[0] };
    if (condition === 'out of range')
      answers[1] = { ...answers[1], answerIndex: 4 };
    if (condition === 'unknown question')
      answers[1] = { ...answers[1], questionId: id(99).toString() };
    await expect(
      f.service.submit(id(40).toString(), f.user, { answers }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(f.dependencies.attempts.create).not.toHaveBeenCalled();
    expect(
      f.dependencies.notifications.storeNotifications,
    ).not.toHaveBeenCalled();
    expect(f.dependencies.recommendations.forUser).not.toHaveBeenCalled();
  });

  it('keeps a legacy quiz without topic metadata available for practice', async () => {
    const f = fixture();
    Object.assign(f.quiz, { tagIds: null });
    await expect(
      f.service.submit(id(40).toString(), f.user, { answers: f.answers }),
    ).resolves.toMatchObject({ attempt: { score: 67 } });
    expect(
      f.dependencies.analytics.skillEstimateImprovement,
    ).not.toHaveBeenCalled();
  });

  it('returns the scored attempt after aborting optional activity and retrying with the same ID', async () => {
    const f = fixture(),
      failure = new Error('notification failed');
    f.dependencies.notifications.storeNotifications.mockRejectedValue(failure);
    const result = await f.service.submit(id(40).toString(), f.user, { answers: f.answers });
    expect(result.attempt).toMatchObject({ score: 67 });
    expect(f.dependencies.connection.transaction).toHaveBeenCalledTimes(2);
    expect(f.dependencies.attempts.create).toHaveBeenCalledTimes(2);
    const firstAttemptId = f.dependencies.attempts.create.mock.calls[0][0][0]._id;
    const retryAttemptId = f.dependencies.attempts.create.mock.calls[1][0][0]._id;
    expect(String(retryAttemptId)).toBe(result.attempt.id);
    expect(retryAttemptId.equals(firstAttemptId)).toBe(true);
    expect(f.dependencies.notifications.storeNotifications).toHaveBeenCalledTimes(1);
    expect(f.dependencies.notifications.notifyChanged).not.toHaveBeenCalled();
    expect(f.dependencies.recommendations.forUser).toHaveBeenCalledTimes(1);
  });

  it('passes a transient Mongo write failure through for driver retries', async () => {
    const f = fixture();
    const failure = new mongo.MongoServerError({ message: 'write conflict', code: 112 });
    failure.addErrorLabel('TransientTransactionError');
    f.dependencies.notifications.storeNotifications.mockRejectedValue(failure);
    await expect(
      f.service.submit(id(40).toString(), f.user, { answers: f.answers }),
    ).rejects.toBe(failure);
    expect(f.dependencies.connection.transaction).toHaveBeenCalledTimes(1);
    expect(f.dependencies.notifications.notifyChanged).not.toHaveBeenCalled();
  });

  it('stores the proven transition with an owner-scoped, stable attempt key', async () => {
    const f = fixture();
    for (const index of [33, 34]) {
      f.items.push({ ...f.items[0], _id: id(index) });
      f.answers.push({ questionId: String(id(index)), answerIndex: 0 });
    }
    f.dependencies.analytics.skillEstimateImprovement.mockResolvedValue({
      topicId: String(id(20)),
      topicName: 'JavaScript',
      previousLevel: 'beginner',
      nextLevel: 'intermediate',
    });
    const { attempt } = await f.service.submit(String(id(40)), f.user, { answers: f.answers });
    expect(f.dependencies.analytics.skillEstimateImprovement).toHaveBeenCalledWith(
      f.user.id, String(id(40)), new Types.ObjectId(attempt.id), f.session,
    );
    expect(f.dependencies.notifications.storeNotifications).toHaveBeenCalledWith(
      [
        expect.objectContaining({ type: 'QUIZ_RESULT' }),
        expect.objectContaining({
          recipientId: f.user.id,
          type: 'SKILL_ESTIMATE_IMPROVED',
          title: 'Estimated Intermediate in JavaScript · Low confidence',
          dedupeKey: `skill-estimate:${id(20)}:provisional-mvp-v1:beginner:intermediate:${attempt.id}`,
          metadata: {
            topicId: String(id(20)),
            level: 'intermediate',
            confidence: 'low',
            policyVersion: 'provisional-mvp-v1',
          },
        }),
      ],
      f.session,
    );
  });

  it('returns the saved quiz score and feedback when recommendations fail', async () => {
    const f = fixture();
    f.dependencies.recommendations.forUser.mockRejectedValue(
      new Error('recommendation failed'),
    );
    await expect(
      f.service.submit(id(40).toString(), { ...f.user, role: 'student' }, {
        answers: f.answers,
      }),
    ).resolves.toMatchObject({
      attempt: { score: 67 },
      feedback: [
        { questionId: id(30).toString(), correct: true },
        { questionId: id(31).toString(), correct: false },
        { questionId: id(32).toString(), correct: true },
      ],
      recommendations: [],
    });
    expect(f.dependencies.attempts.create).toHaveBeenCalledTimes(1);
    expect(
      f.dependencies.notifications.storeNotifications,
    ).toHaveBeenCalledTimes(1);
  });
});
