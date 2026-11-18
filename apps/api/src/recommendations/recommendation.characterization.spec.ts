import { Types } from 'mongoose';
import { RecommendationService } from './recommendation.service';

// Pins RecommendationService.forUser scoring and evidence before the per-course scoring is extracted.
const oid = (n: number) => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const tag = (n: number, name: string) => ({ _id: oid(n), name, slug: name });
const tags = {
  js: tag(1, 'javascript'),
  react: tag(2, 'react'),
  node: tag(3, 'node'),
  css: tag(4, 'css'),
};
const course = (
  n: number,
  title: string,
  difficulty: string,
  courseTags: (typeof tags)[keyof typeof tags][],
) => ({
  _id: oid(100 + n),
  title,
  summary: `${title} summary`,
  priceVnd: n * 1000,
  currency: 'VND',
  difficulty,
  tagIds: courseTags,
});

const candidates = [
  course(1, 'React Basics', 'beginner', [tags.react, tags.js]),
  course(2, 'Node APIs', 'intermediate', [tags.node]),
  course(3, 'CSS Layout', 'beginner', [tags.css]),
  course(4, 'Advanced React', 'advanced', [tags.react]),
  course(5, 'JS Patterns', 'intermediate', [tags.js]),
  course(6, 'No Tags', 'beginner', []),
];
// Courses the learner already watched; their tags drive the engagement signal.
const watched = [
  { _id: oid(200), tagIds: [tags.js._id] },
  { _id: oid(201), tagIds: [tags.node] },
];

function service(skillLevel: string) {
  const user = {
    _id: oid(900),
    skillLevel,
    followedTags: [tags.react._id, tags.css._id],
  };
  const courses = {
    find: (filter: { status?: string }) =>
      filter.status === 'published'
        ? { populate: async () => candidates }
        : Promise.resolve(watched),
  };
  const attempts = [
    { tagScores: new Map([[String(tags.js._id), 30]]) },
    {
      tagScores: { [String(tags.react._id)]: 90, [String(tags.node._id)]: 20 },
    },
    { tagScores: new Map([[String(tags.node._id), 40]]) },
  ];
  const progress = [
    { courseId: oid(200), watchedSeconds: 1200 },
    { courseId: oid(201), watchedSeconds: Number.NaN },
    { courseId: oid(201), watchedSeconds: 300 },
  ];
  return new RecommendationService(
    { findById: async () => user } as never,
    courses as never,
    { find: async () => [{ courseId: oid(999) }] } as never,
    {
      find: () => ({ sort: () => ({ limit: async () => attempts }) }),
    } as never,
    { find: async () => progress } as never,
  );
}

describe('RecommendationService.forUser (characterization)', () => {
  it.each(['beginner', 'intermediate', 'advanced'])(
    'keeps the ranking, breakdown and evidence for a %s learner',
    async (level) => {
      const result = await service(level).forUser({
        id: String(oid(900)),
        role: 'student',
        email: 'x@example.test',
      });
      expect(result).toMatchSnapshot();
    },
  );
});
