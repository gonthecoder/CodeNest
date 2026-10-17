import { Types } from 'mongoose';
import { RecommendationController } from './recommendation.controller';
import { RecommendationService } from './recommendation.service';

describe('My Learning recommendations', () => {
  const userId = new Types.ObjectId();
  const tagId = new Types.ObjectId();
  const user = {
    id: userId.toString(),
    role: 'student' as const,
    email: 'learner@example.test',
  };

  it('keeps the personal GET endpoint on deterministic explanations', async () => {
    const forUser = jest.fn().mockResolvedValue([]);
    const controller = new RecommendationController({ forUser } as never);
    await expect(controller.list(user)).resolves.toEqual([]);
    expect(forUser).toHaveBeenCalledWith(user, false);
  });

  it('returns ranked, bounded suggestions without an AI request even when Gemini is configured', async () => {
    const originalKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'test-key-no-provider';
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('External calls are forbidden'));
    try {
      const users = {
        findById: jest.fn().mockResolvedValue({
          _id: userId,
          followedTags: [tagId],
          skillLevel: 'beginner',
        }),
      };
      const candidates = Array.from({ length: 4 }, (_, i) => ({
        _id: new Types.ObjectId(`00000000000000000000000${i + 1}`),
        title: `Course ${i + 1}`,
        summary: 'Summary',
        difficulty: 'beginner',
        priceCents: 0,
        currency: 'USD',
        tagIds: [{ _id: tagId, name: 'JavaScript', slug: 'javascript' }],
      })).reverse();
      const courses = {
        find: jest.fn().mockReturnValue({
          populate: jest.fn().mockResolvedValue(candidates),
        }),
      };
      const enrolments = { find: jest.fn().mockResolvedValue([]) };
      const attempts = {
        find: jest.fn().mockReturnValue({
          sort: jest
            .fn()
            .mockReturnValue({ limit: jest.fn().mockResolvedValue([]) }),
        }),
      };
      const progress = { find: jest.fn().mockResolvedValue([]) };
      const service = new RecommendationService(
        users as never,
        courses as never,
        enrolments as never,
        attempts as never,
        progress as never,
      );
      const result = await service.forUser(user, false);
      expect(result.map((item) => item.course.title)).toEqual([
        'Course 1',
        'Course 2',
        'Course 3',
      ]);
      expect(result[0].explanation).toContain(
        'is recommended with a suitability score',
      );
      expect(result[0].evidence).toContain('It matches 1 topic you follow.');
      expect(courses.find).toHaveBeenCalledWith({
        status: 'published',
        _id: { $nin: [] },
        tutorId: { $ne: userId },
      });
      expect(enrolments.find).toHaveBeenCalledWith({ userId });
      expect(attempts.find).toHaveBeenCalledWith({ studentId: userId });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
      if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = originalKey;
    }
  });
});
