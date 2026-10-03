import {
  GeminiInvalidResponseException,
  GeminiUnavailableException,
} from '../common/exceptions';
import { AssessmentService } from './services/assessment.service';
import { QuestionGenerationService } from './services/question-generation.service';

describe('Gemini question generation boundary', () => {
  const questions = { insertMany: jest.fn() };
  const tags = { exists: jest.fn().mockResolvedValue(true) };
  const service = new AssessmentService(
    questions as never,
    {} as never,
    {} as never,
    tags as never,
    {} as never,
    {} as never,
    {} as never,
    new QuestionGenerationService(),
  );
  const originalFetch = global.fetch;
  const originalKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GEMINI_API_KEY = 'test-key';
  });

  afterAll(() => {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  });

  it('stores nothing when Gemini returns fewer items than requested', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify([
                    {
                      stem: 'Which value is returned?',
                      options: ['One', 'Two', 'Three', 'Four'],
                      answerIndex: 0,
                      explanation: 'The first option is returned.',
                    },
                  ]),
                },
              ],
            },
          },
        ],
      }),
    }) as never;

    await expect(
      service.generate(
        {
          id: '507f1f77bcf86cd799439011',
          role: 'tutor',
          email: 't@example.com',
        },
        {
          tagId: '507f1f77bcf86cd799439012',
          learningOutcome: 'Understand return values',
          difficulty: 'beginner',
          count: 2,
        },
      ),
    ).rejects.toBeInstanceOf(GeminiInvalidResponseException);
    expect(questions.insertMany).not.toHaveBeenCalled();
  });

  it('maps network failures to a retryable service error', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('timeout')) as never;

    await expect(
      service.generate(
        {
          id: '507f1f77bcf86cd799439011',
          role: 'tutor',
          email: 't@example.com',
        },
        {
          tagId: '507f1f77bcf86cd799439012',
          learningOutcome: 'Understand return values',
          difficulty: 'beginner',
          count: 1,
        },
      ),
    ).rejects.toBeInstanceOf(GeminiUnavailableException);
    expect(questions.insertMany).not.toHaveBeenCalled();
  });
});
