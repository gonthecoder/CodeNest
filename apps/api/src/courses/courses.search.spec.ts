import { Types } from 'mongoose';
import { LearningService } from './services/learning.service';
import { PUBLIC_COURSE_PROJECTION } from './utils/public-course.projection';

function setup(titles: string[] = []) {
  const records = titles.map((title) => ({
    _id: new Types.ObjectId(),
    title,
    toObject: () => ({ title }),
  }));
  const sorted = jest.fn().mockResolvedValue([...records]);
  const catalogue = {
    select: jest.fn().mockReturnThis(),
    populate: jest.fn().mockReturnThis(),
    sort: sorted,
  };
  const detail = Object.assign(Promise.resolve(records[0]), {
    select: jest.fn().mockReturnThis(),
    populate: jest.fn().mockReturnThis(),
  });
  const courses = {
    distinct: jest.fn().mockResolvedValue(records.map(({ _id }) => _id)),
    find: jest.fn().mockReturnValue(catalogue),
    findOne: jest.fn().mockReturnValue(detail),
  };
  const tags = { distinct: jest.fn().mockResolvedValue([]) };
  const users = { distinct: jest.fn().mockResolvedValue([]) };
  const summaries = jest.fn().mockResolvedValue(new Map());
  const service = new LearningService(
    courses as never,
    tags as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { summaries } as never,
    users as never,
  );
  return {
    service,
    courses,
    tags,
    users,
    summaries,
    records,
    sorted,
    catalogue,
    detail,
  };
}

it('allows public metadata and the course outline in catalogue and detail queries', async () => {
  const { service, records, catalogue, detail } = setup(['Paid course']);

  await service.list({ price: 'paid' });
  await service.detail(String(records[0]._id));

  for (const query of [catalogue, detail])
    expect(query.select).toHaveBeenCalledWith(PUBLIC_COURSE_PROJECTION);
});

it('searches published courses by literal title or topic and ranks title matches first', async () => {
  const topicId = new Types.ObjectId();
  const tutorId = new Types.ObjectId();
  const { service, courses, tags, users, sorted } = setup([
    'Programming Basics',
    'Modern c++',
    'C++ Projects',
    'c++ Fundamentals',
  ]);
  tags.distinct.mockResolvedValue([topicId]);
  users.distinct.mockResolvedValue([tutorId]);

  const result = await service.list({ q: '  C++  ', tag: topicId.toString() });

  expect(tags.distinct).toHaveBeenCalledWith('_id', {
    $or: [{ name: /C\+\+/i }, { slug: /C\+\+/i }],
  });
  expect(users.distinct).toHaveBeenCalledWith('_id', {
    role: 'tutor',
    displayName: /C\+\+/i,
  });
  expect(courses.find).toHaveBeenCalledWith({
    status: 'published',
    tagIds: topicId.toString(),
    $or: [
      { title: /C\+\+/i },
      { tagIds: { $in: [topicId] } },
      { tutorId: { $in: [tutorId] } },
    ],
  });
  expect(sorted).toHaveBeenCalledWith({ createdAt: -1 });
  expect(result.map((course) => course.title)).toEqual([
    'C++ Projects',
    'c++ Fundamentals',
    'Modern c++',
    'Programming Basics',
  ]);
});

it.each([
  ['free', 'beginner', 0],
  ['paid', 'intermediate', { $gt: 0 }],
  ['free', 'advanced', 0],
] as const)(
  'combines %s and %s filters and ignores blank search',
  async (price, difficulty, priceVnd) => {
    const { courses, service, tags, users } = setup();
    await expect(service.list({ q: '  ', price, difficulty })).resolves.toEqual(
      [],
    );
    expect(courses.find).toHaveBeenCalledWith({
      status: 'published',
      priceVnd,
      difficulty,
    });
    expect(tags.distinct).not.toHaveBeenCalled();
    expect(users.distinct).not.toHaveBeenCalled();
  },
);

it('requires both the topic and active language and applies the shared rating result before fetching cards', async () => {
  const topic = new Types.ObjectId().toString();
  const language = new Types.ObjectId();
  const { service, courses, tags, summaries, records, sorted } = setup([
    'React Components',
    'React Tools',
    'React Testing',
  ]);
  const [match, below, unrated] = records;
  tags.distinct.mockResolvedValueOnce([language]).mockResolvedValueOnce([]);
  summaries.mockResolvedValue(
    new Map([
      [String(match._id), { averageRating: 4.5, reviewCount: 2 }],
      [String(below._id), { averageRating: 3.9, reviewCount: 2 }],
      [String(unrated._id), { averageRating: null, reviewCount: 0 }],
    ]),
  );
  sorted.mockResolvedValue([match]);

  await expect(
    service.list({
      q: 'react',
      tag: topic,
      language: 'javascript',
      price: 'free',
      difficulty: 'beginner',
      minRating: 4,
    }),
  ).resolves.toEqual([
    { title: match.title, averageRating: 4.5, reviewCount: 2 },
  ]);

  expect(tags.distinct).toHaveBeenCalledWith('_id', {
    slug: 'javascript',
    active: true,
  });
  const filter = {
    status: 'published',
    priceVnd: 0,
    difficulty: 'beginner',
    tagIds: { $all: [language, topic] },
    $or: [
      { title: /react/i },
      { tagIds: { $in: [] } },
      { tutorId: { $in: [] } },
    ],
  };
  expect(courses.distinct).toHaveBeenCalledWith('_id', filter);
  expect(courses.find).toHaveBeenCalledWith({
    ...filter,
    _id: { $in: [match._id] },
  });
  expect(summaries).toHaveBeenCalledTimes(1);
  expect(summaries).toHaveBeenCalledWith(records.map(({ _id }) => String(_id)));
});

it('returns an empty result if a recognized language has no active tag', async () => {
  const { service, courses } = setup();
  await expect(service.list({ language: 'python' })).resolves.toEqual([]);
  expect(courses.find).not.toHaveBeenCalled();
});
