import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import {
  CourseNotFoundException,
  GeminiInvalidResponseException,
  GeminiUnavailableException,
} from '../common/exceptions';
import { AssessmentService } from './services/assessment.service';
import { QuestionGenerationService } from './services/question-generation.service';

const id = (value: number) =>
  new Types.ObjectId(value.toString(16).padStart(24, '0'));
const query = <T>(value: T) => {
  const promise = Promise.resolve(value);
  return {
    then: promise.then.bind(promise),
    populate: jest.fn().mockReturnThis(),
  };
};
const generatedItem = {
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
    count: 1,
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
  const dependencies = {
    questions: {
      insertMany: jest.fn().mockResolvedValue(['stored']),
      find: jest.fn().mockResolvedValue(items),
    },
    quizzes: {
      findOne: jest.fn().mockReturnValue(quizQuery),
      create: jest.fn().mockResolvedValue(quiz),
    },
    attempts: { create: jest.fn().mockResolvedValue({ _id: id(50) }) },
    tags: {
      exists: jest.fn().mockResolvedValue(true),
      countDocuments: jest.fn().mockResolvedValue(2),
    },
    courses: { findById: jest.fn().mockResolvedValue({ tutorId: id(1) }) },
    recommendations: {
      forUser: jest.fn().mockResolvedValue({ courses: ['recommendation'] }),
    },
    notifications: {
      courseEnrolleeIds: jest.fn().mockResolvedValue([id(2).toString()]),
      recipientsFollowingTags: jest.fn().mockResolvedValue([id(3).toString()]),
      createManyNotifications: jest.fn().mockResolvedValue([]),
      createNotification: jest.fn().mockResolvedValue({}),
    },
  };
  const service = new AssessmentService(
    dependencies.questions as never,
    dependencies.quizzes as never,
    dependencies.attempts as never,
    dependencies.tags as never,
    dependencies.courses as never,
    dependencies.recommendations as never,
    dependencies.notifications as never,
    new QuestionGenerationService(),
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
    quizDto,
    answers,
  };
}
function geminiText(text: string) {
  return {
    ok: true,
    json: jest
      .fn()
      .mockResolvedValue({
        candidates: [
          {
            content: {
              parts: [{ text: text.slice(0, 15) }, { text: text.slice(15) }],
            },
          },
        ],
      }),
  };
}

describe('Assessment contracts before generation extraction', () => {
  const originalFetch = global.fetch;
  const originalEnvironment = process.env;
  beforeEach(() => {
    process.env = { ...originalEnvironment, GEMINI_API_KEY: 'test key/%' };
    delete process.env.GEMINI_MODEL;
  });
  afterEach(() => {
    global.fetch = originalFetch;
    process.env = originalEnvironment;
    jest.restoreAllMocks();
  });

  it('preserves the Gemini endpoint, prompt, structured response contract, timeout and inserted ownership fields', async () => {
    const f = fixture();
    global.fetch = jest
      .fn()
      .mockResolvedValue(geminiText(JSON.stringify([generatedItem]))) as never;
    const signal = new AbortController().signal;
    const timeout = jest.spyOn(AbortSignal, 'timeout').mockReturnValue(signal);
    await expect(
      f.service.generate(f.user, { ...f.dto, courseId: id(10).toString() }),
    ).resolves.toEqual(['stored']);
    expect(global.fetch).toHaveBeenCalledWith(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=test%20key%2F%25',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
      }),
    );
    const init = (global.fetch as jest.Mock).mock.calls[0][1] as RequestInit;
    const body = JSON.parse(init.body as string);
    expect(body.contents).toEqual([
      {
        parts: [
          {
            text: `Create exactly 1 formative programming multiple-choice questions. Topic tag: ${f.dto.tagId}. Learning outcome: Understand return values. Difficulty: beginner. Each item must have one unambiguous correct answer, four distinct plausible options, and a concise explanation. Return only JSON matching the provided schema. Do not include personal data.`,
          },
        ],
      },
    ]);
    expect(body.generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      responseJsonSchema: {
        type: 'array',
        minItems: 1,
        maxItems: 1,
        items: {
          required: ['stem', 'options', 'answerIndex', 'explanation'],
          properties: {
            options: { minItems: 4, maxItems: 4 },
            answerIndex: { minimum: 0, maximum: 3 },
          },
        },
      },
    });
    expect(timeout).toHaveBeenCalledWith(15_000);
    expect(f.dependencies.questions.insertMany).toHaveBeenCalledWith([
      {
        ...generatedItem,
        tutorId: f.user.id,
        tagId: f.dto.tagId,
        courseId: id(10).toString(),
        learningOutcome: f.dto.learningOutcome,
        difficulty: f.dto.difficulty,
        status: 'draft',
        source: 'gemini',
      },
    ]);
    expect(f.dependencies.tags.exists).toHaveBeenCalledWith({
      _id: f.dto.tagId,
      active: true,
    });
    expect(f.dependencies.courses.findById).toHaveBeenCalledWith(
      id(10).toString(),
    );
  });

  it.each([
    ['invalid JSON', 'not json'],
    ['object', '{}'],
    ['null', 'null'],
    ['wrong count', '[]'],
    [
      'empty option',
      JSON.stringify([
        { ...generatedItem, options: ['', 'Two', 'Three', 'Four'] },
      ]),
    ],
    [
      'whitespace option',
      JSON.stringify([
        { ...generatedItem, options: [' ', 'Two', 'Three', 'Four'] },
      ]),
    ],
    [
      'duplicate normalized option',
      JSON.stringify([
        { ...generatedItem, options: ['One', ' one ', 'Three', 'Four'] },
      ]),
    ],
    ['invalid answer', JSON.stringify([{ ...generatedItem, answerIndex: 4 }])],
    [
      'wrong option count',
      JSON.stringify([{ ...generatedItem, options: ['One', 'Two', 'Three'] }]),
    ],
    [
      'short explanation',
      JSON.stringify([{ ...generatedItem, explanation: 'x' }]),
    ],
  ])('stores nothing for a %s response', async (_name, text) => {
    const f = fixture();
    global.fetch = jest.fn().mockResolvedValue(geminiText(text)) as never;
    await expect(f.service.generate(f.user, f.dto)).rejects.toBeInstanceOf(
      GeminiInvalidResponseException,
    );
    expect(f.dependencies.questions.insertMany).not.toHaveBeenCalled();
  });

  it.each(['inactive tag', 'missing course', 'other tutor course'])(
    'rejects %s before requesting Gemini',
    async (condition) => {
      const f = fixture();
      global.fetch = jest.fn() as never;
      if (condition === 'inactive tag')
        f.dependencies.tags.exists.mockResolvedValue(false);
      else
        f.dependencies.courses.findById.mockResolvedValue(
          condition === 'missing course' ? null : { tutorId: id(2) },
        );
      await expect(
        f.service.generate(f.user, { ...f.dto, courseId: id(10).toString() }),
      ).rejects.toBeInstanceOf(
        condition === 'inactive tag'
          ? BadRequestException
          : CourseNotFoundException,
      );
      expect(global.fetch).not.toHaveBeenCalled();
      expect(f.dependencies.questions.insertMany).not.toHaveBeenCalled();
    },
  );

  it('checks ownership before reporting missing configuration', async () => {
    const f = fixture();
    delete process.env.GEMINI_API_KEY;
    global.fetch = jest.fn() as never;
    await expect(
      f.service.generate(f.user, { ...f.dto, courseId: id(10).toString() }),
    ).rejects.toBeInstanceOf(GeminiUnavailableException);
    expect(f.dependencies.courses.findById).toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('preserves network/status error mapping without reading an unsuccessful response', async () => {
    const f = fixture();
    global.fetch = jest.fn().mockRejectedValue(new Error('timeout')) as never;
    await expect(f.service.generate(f.user, f.dto)).rejects.toBeInstanceOf(
      GeminiUnavailableException,
    );
    const response = { ok: false, status: 429, json: jest.fn() };
    global.fetch = jest.fn().mockResolvedValue(response) as never;
    await expect(f.service.generate(f.user, f.dto)).rejects.toBeInstanceOf(
      GeminiUnavailableException,
    );
    expect(response.json).not.toHaveBeenCalled();
    expect(f.dependencies.questions.insertMany).not.toHaveBeenCalled();
  });

  it('propagates a response body read failure with its existing semantics', async () => {
    const f = fixture(),
      failure = new Error('response read failed');
    global.fetch = jest
      .fn()
      .mockResolvedValue({
        ok: true,
        json: jest.fn().mockRejectedValue(failure),
      }) as never;
    await expect(f.service.generate(f.user, f.dto)).rejects.toBe(failure);
    expect(f.dependencies.questions.insertMany).not.toHaveBeenCalled();
  });

  it('propagates insertion failure after generated-item validation', async () => {
    const f = fixture(),
      failure = new Error('insert failed');
    global.fetch = jest
      .fn()
      .mockResolvedValue(geminiText(JSON.stringify([generatedItem]))) as never;
    f.dependencies.questions.insertMany.mockRejectedValue(failure);
    await expect(f.service.generate(f.user, f.dto)).rejects.toBe(failure);
  });

  it('returns only approved questions and never exposes answers, explanations or author fields while loading a quiz', async () => {
    const f = fixture();
    f.quiz.questionIds.push({ ...f.items[0], _id: id(39), status: 'draft' });
    const result = await f.service.takeQuiz(f.quiz._id.toString());
    expect(result).toEqual({
      id: id(40).toString(),
      title: 'Quiz fixture',
      tags: f.quiz.tagIds,
      questions: f.items
        .slice(0, 3)
        .map((item) => ({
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
    'saves a quiz before selecting recipients and notifying (course=%s)',
    async (courseSpecific) => {
      const f = fixture(),
        order: string[] = [];
      f.dependencies.quizzes.create.mockImplementation(async () => {
        order.push('save');
        return f.quiz;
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
        'save',
        courseSpecific ? 'course recipients' : 'tag recipients',
        'notify',
      ]);
      expect(f.dependencies.quizzes.create).toHaveBeenCalledWith({
        ...dto,
        tutorId: f.user.id,
        published: true,
      });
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
      f.dependencies.tags.countDocuments.mockResolvedValue(1);
    if (condition === 'missing questions')
      f.dependencies.questions.find.mockResolvedValue([]);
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

  it('keeps score/tagScores, feedback ordering and attempt → notification → recommendation order', async () => {
    const f = fixture(),
      order: string[] = [],
      user = { ...f.user, role: 'student' as const };
    f.dependencies.attempts.create.mockImplementation(async () => {
      order.push('attempt');
      return { _id: id(50) };
    });
    f.dependencies.notifications.createNotification.mockImplementation(
      async () => {
        order.push('notification');
        return {};
      },
    );
    f.dependencies.recommendations.forUser.mockImplementation(async () => {
      order.push('recommendation');
      return { courses: ['recommendation'] };
    });
    const result = await f.service.submit(id(40).toString(), user, {
      answers: f.answers,
    });
    expect(order).toEqual(['attempt', 'notification', 'recommendation']);
    expect(result.attempt).toEqual({
      id: id(50).toString(),
      score: 67,
      tagScores: { [id(20).toString()]: 50, [id(21).toString()]: 100 },
    });
    expect(f.dependencies.attempts.create).toHaveBeenCalledWith({
      studentId: user.id,
      quizId: id(40).toString(),
      answers: f.answers,
      score: 67,
      tagScores: result.attempt.tagScores,
    });
    expect(result.feedback).toEqual(
      f.items.map((item, index) => ({
        questionId: item._id.toString(),
        correctIndex: item.answerIndex,
        explanation: item.explanation,
        correct: index !== 1,
      })),
    );
    expect(
      f.dependencies.notifications.createNotification,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        allowSelf: true,
        actorId: user.id,
        recipientId: user.id,
        type: 'QUIZ_RESULT',
        metadata: { score: 67, attemptId: id(50).toString() },
      }),
    );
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
      f.dependencies.notifications.createNotification,
    ).not.toHaveBeenCalled();
    expect(f.dependencies.recommendations.forUser).not.toHaveBeenCalled();
  });

  it('propagates notification failure after the attempt and skips recommendations', async () => {
    const f = fixture(),
      failure = new Error('notification failed');
    f.dependencies.notifications.createNotification.mockRejectedValue(failure);
    await expect(
      f.service.submit(id(40).toString(), f.user, { answers: f.answers }),
    ).rejects.toBe(failure);
    expect(f.dependencies.attempts.create).toHaveBeenCalledTimes(1);
    expect(f.dependencies.recommendations.forUser).not.toHaveBeenCalled();
  });

  it('propagates recommendation failure after the stored attempt and notification', async () => {
    const f = fixture(),
      failure = new Error('recommendation failed');
    f.dependencies.recommendations.forUser.mockRejectedValue(failure);
    await expect(
      f.service.submit(id(40).toString(), f.user, { answers: f.answers }),
    ).rejects.toBe(failure);
    expect(f.dependencies.attempts.create).toHaveBeenCalledTimes(1);
    expect(
      f.dependencies.notifications.createNotification,
    ).toHaveBeenCalledTimes(1);
  });
});
