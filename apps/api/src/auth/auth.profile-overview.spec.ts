import { AssessmentAnalyticsService } from '../assessment/services/assessment-analytics.service';
import { Types } from 'mongoose';
import { AccountUnavailableException } from '../common/exceptions';
import { AuthService } from './auth.service';
import { ProfileOverviewService } from './services/profile-overview.service';

const id = (value: number) =>
  new Types.ObjectId(value.toString(16).padStart(24, '0'));
const date = (day: number) =>
  new Date(`2026-01-${String(day).padStart(2, '0')}T00:00:00Z`);
const query = <T>(value: T) => {
  const promise = Promise.resolve(value);
  return {
    then: promise.then.bind(promise),
    populate: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    cursor: jest.fn(() => {
      async function* entries() {
        if (Array.isArray(value)) yield* value;
      }
      return Object.assign(entries(), {
        close: jest.fn().mockResolvedValue(undefined),
      });
    }),
    distinct: jest.fn().mockResolvedValue([]),
  };
};
function fixture() {
  const userId = id(1).toString();
  const user = {
    _id: id(1),
    displayName: 'Student',
    email: 'private@example.test',
    passwordHash: 'private hash',
    googleId: 'private google',
    followedTags: [id(20)],
  };
  const subject = (value: number) => ({
    _id: id(value),
    name: `Tag ${value}`,
    slug: `tag-${value}`,
    description: `Subject ${value}`,
    active: true,
  });
  const tags = [subject(20), subject(21), subject(22)];
  const course = (value: number, status = 'published') => ({
    _id: id(value),
    status,
    title: `Course ${value}`,
    summary: 'Course summary',
    difficulty: 'beginner',
    tutorId: { _id: id(2), displayName: 'Tutor', email: 'private tutor' },
    tagIds: [tags[2]],
    storagePath: 'private media',
    modules: [
      { lessons: [{ _id: id(value + 100) }, { _id: id(value + 200) }] },
    ],
  });
  const enrolment = (value: number, status = 'published') => ({
    _id: id(value + 300),
    courseId: course(value, status),
    createdAt: date(1),
  });
  const users = {
    findById: jest.fn().mockResolvedValue(user),
    findOne: jest.fn().mockResolvedValue({
      ...user,
      role: 'student',
      deactivated: false,
      tutorApproval: 'none',
    }),
  };
  const tagsQuery = query(tags);
  const progressQuery = query([
    {
      courseId: id(10),
      lessonId: id(110),
      completed: true,
      updatedAt: date(5),
    },
    {
      courseId: id(10),
      lessonId: id(999),
      completed: true,
      updatedAt: date(9),
    },
  ]);
  const enrolmentsQuery = query([
    enrolment(10),
    enrolment(11, 'draft'),
    enrolment(12, 'hidden'),
    enrolment(13, 'rejected'),
    enrolment(14, 'pending_review'),
    { _id: id(400), courseId: null, createdAt: date(1) },
  ]);
  const attemptsQuery = query([
    {
      _id: id(40),
      quizId: id(50),
      score: 70,
      tagScores: new Map([
        [id(20).toString(), 80],
        [id(21).toString(), 60],
        [id(99).toString(), 90],
      ]),
      createdAt: date(3),
    },
    {
      _id: id(41),
      quizId: id(51),
      score: 80,
      tagScores: { [id(21).toString()]: 40, [id(22).toString()]: 100 },
      createdAt: date(2),
    },
  ]);
  const dependencies = {
    users,
    refreshSessions: {},
    tags: { find: jest.fn().mockReturnValue(tagsQuery) },
    progress: { find: jest.fn().mockReturnValue(progressQuery) },
    attempts: {
      find: jest.fn().mockReturnValue(attemptsQuery),
      countDocuments: jest.fn().mockResolvedValue(2),
    },
    quizzes: {
      find: jest
        .fn()
        .mockReturnValue(query([{ _id: id(50), title: 'Quiz one' }])),
    },
    courses: { find: jest.fn() },
    enrolments: { find: jest.fn().mockReturnValue(enrolmentsQuery) },
    questions: {
      find: jest.fn().mockReturnValue(query([])),
      countDocuments: jest.fn().mockResolvedValue(0),
    },
    answers: {
      find: jest.fn().mockReturnValue(query([])),
      countDocuments: jest.fn().mockResolvedValue(0),
    },
    jwt: {},
    storage: {},
    email: {},
    notifications: {},
    courseProgress: {
      find: jest.fn().mockResolvedValue([
        {
          courseId: id(10),
          currentLessonId: id(210),
          startedAt: date(1),
          lastAccessedAt: date(7),
        },
      ]),
    },
  };
  const service = new AuthService(
    dependencies.users as never,
    dependencies.refreshSessions as never,
    dependencies.tags as never,
    dependencies.progress as never,
    dependencies.attempts as never,
    dependencies.courses as never,
    dependencies.jwt as never,
    dependencies.storage as never,
    dependencies.email as never,
    dependencies.notifications as never,
    dependencies.courseProgress as never,
    new ProfileOverviewService(
      dependencies.users as never,
      dependencies.tags as never,
      dependencies.progress as never,
      new AssessmentAnalyticsService(
        dependencies.attempts as never,
        dependencies.quizzes as never,
        dependencies.courses as never,
        dependencies.tags as never,
        {} as never,
        {} as never,
      ),
      dependencies.enrolments as never,
      dependencies.questions as never,
      dependencies.answers as never,
      dependencies.courseProgress as never,
    ),
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return {
    service,
    dependencies,
    userId,
    course,
    enrolment,
    tags,
    tagsQuery,
    progressQuery,
    enrolmentsQuery,
    attemptsQuery,
  };
}

describe('AuthService profile overview characterization', () => {
  it('includes enrolled courses in all five statuses, omits missing courses and ignores removed lessons', async () => {
    const { service, userId } = fixture();
    const result = await service.profileOverview(userId);
    expect(result.summary).toEqual({
      enrolledCourses: 5,
      completedLessons: 1,
      averageProgress: 10,
      followedSubjects: 1,
    });
    expect(result.currentStudies.map((item) => item.course.id)).toEqual(
      [10, 11, 12, 13, 14].map((value) => id(value).toString()),
    );
    expect(result.currentStudies[0]).toMatchObject({
      completedLessons: 1,
      lessonCount: 2,
      progressPercent: 50,
      status: 'IN_PROGRESS',
      currentLessonId: id(210).toString(),
      lastActivityAt: date(7),
    });
    expect(result.currentStudies.slice(1).map((item) => item.status)).toEqual([
      'NOT_STARTED',
      'NOT_STARTED',
      'NOT_STARTED',
      'NOT_STARTED',
    ]);
  });

  it('preserves query filters, populate fields, sorting and the twelve-attempt limit', async () => {
    const f = fixture();
    await f.service.profileOverview(f.userId);
    expect(f.dependencies.enrolments.find).toHaveBeenCalledWith({
      userId: f.userId,
    });
    expect(f.enrolmentsQuery.populate).toHaveBeenCalledWith({
      path: 'courseId',
      populate: [
        { path: 'tutorId', select: 'displayName' },
        { path: 'tagIds', select: 'name slug description' },
      ],
    });
    expect(f.enrolmentsQuery.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(f.dependencies.progress.find).toHaveBeenCalledWith({
      userId: f.userId,
    });
    expect(f.progressQuery.sort).toHaveBeenCalledWith({ updatedAt: -1 });
    expect(f.dependencies.courseProgress.find).toHaveBeenCalledWith({
      userId: f.userId,
    });
    expect(f.dependencies.attempts.find).toHaveBeenCalledWith({
      studentId: f.userId,
    });
    expect(f.attemptsQuery.sort).toHaveBeenCalledWith({
      createdAt: -1,
      _id: -1,
    });
    expect(f.attemptsQuery.limit).toHaveBeenCalledWith(12);
    expect(f.dependencies.tags.find).toHaveBeenCalledWith({ active: true });
    expect(f.tagsQuery.sort).toHaveBeenCalledWith({ name: 1 });
  });

  it('normalizes Map/object tag scores, omits unavailable tags and retains missing-quiz fallback', async () => {
    const f = fixture();
    const result = await f.service.profileOverview(f.userId);
    expect(result.assessments.attempts.map((item) => item.quiz.title)).toEqual([
      'Quiz one',
      'Assessment',
    ]);
    expect(
      result.assessments.attempts[0].tagScores.map((item) => item.score),
    ).toEqual([80, 60]);
    expect(
      result.assessments.topicScores.map((item) => [
        item.tag._id.toString(),
        item.score,
      ]),
    ).toEqual([
      [id(22).toString(), 100],
      [id(20).toString(), 80],
      [id(21).toString(), 50],
    ]);
    expect(result.assessments.strengths.map((item) => item.score)).toEqual([
      100, 80,
    ]);
    expect(
      result.assessments.developmentAreas.map((item) => item.score),
    ).toEqual([50]);
  });

  it('excludes followed subjects and prioritizes assessment development before curriculum suggestions', async () => {
    const f = fixture();
    const result = await f.service.profileOverview(f.userId);
    expect(result.followedSubjects).toEqual([f.tags[0]]);
    expect(result.suggestedSubjects.map((item) => item._id.toString())).toEqual(
      [id(21).toString(), id(22).toString()],
    );
    expect(result.suggestedSubjects[0].reason).toBe(
      'Your assessment average is 50% in this subject.',
    );
    expect(result.suggestedSubjects[1].reason).toBe(
      'Related to the curriculum available in CodeNest.',
    );
  });

  it('sorts by session activity, then current-lesson progress, then enrolment time', async () => {
    const f = fixture();
    f.dependencies.enrolments.find.mockReturnValue(
      query([
        { ...f.enrolment(10), createdAt: date(1) },
        { ...f.enrolment(11), createdAt: date(8) },
        { ...f.enrolment(12), createdAt: date(2) },
      ]),
    );
    f.dependencies.progress.find.mockReturnValue(
      query([
        {
          courseId: id(12),
          lessonId: id(112),
          completed: false,
          updatedAt: date(10),
        },
        {
          courseId: id(10),
          lessonId: id(999),
          completed: true,
          updatedAt: date(12),
        },
      ]),
    );
    const result = await f.service.profileOverview(f.userId);
    expect(result.currentStudies.map((item) => item.course.id)).toEqual(
      [12, 11, 10].map((value) => id(value).toString()),
    );
    expect(result.currentStudies.map((item) => item.lastActivityAt)).toEqual([
      date(10),
      date(8),
      date(7),
    ]);
  });

  it('keeps empty overview values and skips quiz lookups when no attempts exist', async () => {
    const f = fixture();
    f.dependencies.enrolments.find.mockReturnValue(query([]));
    f.dependencies.attempts.find.mockReturnValue(query([]));
    f.dependencies.progress.find.mockReturnValue(query([]));
    f.dependencies.courseProgress.find.mockResolvedValue([]);
    const result = await f.service.profileOverview(f.userId);
    expect(result.summary).toEqual({
      enrolledCourses: 0,
      completedLessons: 0,
      averageProgress: 0,
      followedSubjects: 1,
    });
    expect(result.currentStudies).toEqual([]);
    expect(result.assessments).toEqual({
      attempts: [],
      topicScores: [],
      strengths: [],
      developmentAreas: [],
    });
    expect(result.contributions).toEqual({
      questionCount: 0,
      answerCount: 0,
      acceptedAnswers: 0,
      recent: [],
    });
    expect(f.dependencies.quizzes.find).not.toHaveBeenCalled();
  });

  it('rejects a missing user before querying the other domains', async () => {
    const f = fixture();
    f.dependencies.users.findById.mockResolvedValue(null);
    await expect(f.service.profileOverview(f.userId)).rejects.toBeInstanceOf(
      AccountUnavailableException,
    );
    expect(f.dependencies.enrolments.find).not.toHaveBeenCalled();
    expect(f.dependencies.attempts.find).not.toHaveBeenCalled();
    expect(f.dependencies.questions.find).not.toHaveBeenCalled();
  });

  it('preserves cross-domain query failures rather than returning a partial overview', async () => {
    const f = fixture();
    const failure = new Error('quiz lookup failed');
    f.dependencies.quizzes.find.mockImplementation(() => {
      throw failure;
    });
    await expect(f.service.profileOverview(f.userId)).rejects.toBe(failure);
  });

  it('returns only the existing presentation fields for user, course and tutor data', async () => {
    const f = fixture();
    const overview = await f.service.profileOverview(f.userId);
    expect(overview).not.toHaveProperty('email');
    expect(overview).not.toHaveProperty('passwordHash');
    expect(overview.currentStudies[0].course).not.toHaveProperty('storagePath');
    expect(overview.currentStudies[0].course).not.toHaveProperty('status');
    expect(overview.currentStudies[0].course.tutor).toEqual({
      id: id(2).toString(),
      displayName: 'Tutor',
    });
    const profile = await f.service.publicUserProfile(f.userId);
    expect(profile).not.toHaveProperty('email');
    expect(profile).not.toHaveProperty('passwordHash');
    expect(profile).not.toHaveProperty('googleId');
    expect(profile).not.toHaveProperty('followedTags');
    expect(profile.contributions).toEqual({
      questionCount: 0,
      answerCount: 0,
      acceptedAnswers: 0,
      recent: [],
    });
  });

  it('uses visible contributions, accepted-answer counts, parent fallback and newest eight entries', async () => {
    const f = fixture();
    const questions = Array.from({ length: 6 }, (_, index) => ({
      _id: id(60 + index),
      title: `Question ${index}`,
      body: 'Q'.repeat(170),
      createdAt: date(index + 1),
    }));
    const answers = Array.from({ length: 6 }, (_, index) => ({
      _id: id(70 + index),
      questionId: id(index ? 90 + index : 60),
      body: 'A'.repeat(170),
      createdAt: date(index + 7),
    }));
    const questionQuery = query(questions);
    const answerQuery = query(answers);
    answerQuery.distinct.mockResolvedValue(answers.map((answer) => answer._id));
    f.dependencies.questions.find.mockImplementation((filter) =>
      filter.authorId ? questionQuery : query([questions[0]]),
    );
    f.dependencies.answers.find.mockReturnValue(answerQuery);
    f.dependencies.questions.countDocuments.mockImplementation((filter) =>
      Promise.resolve(filter.acceptedAnswerId ? 2 : 16),
    );
    f.dependencies.answers.countDocuments.mockResolvedValue(20);
    const result = await f.service.profileOverview(f.userId);
    expect(result.contributions).toMatchObject({
      questionCount: 16,
      answerCount: 20,
      acceptedAnswers: 2,
    });
    expect(result.contributions.recent).toHaveLength(8);
    expect(result.contributions.recent[0]).toMatchObject({
      type: 'answer',
      id: id(75).toString(),
      title: 'Community answer',
      excerpt: 'A'.repeat(150),
      createdAt: date(12),
    });
    expect(
      result.contributions.recent.find((item) => item.id === id(70).toString())
        ?.title,
    ).toBe('Question 0');
    expect(questionQuery.limit).toHaveBeenCalledWith(6);
    expect(answerQuery.limit).toHaveBeenCalledWith(6);
    expect(answerQuery.distinct).toHaveBeenCalledWith('_id');
    expect(f.dependencies.questions.find).toHaveBeenCalledWith({
      authorId: f.userId,
      status: 'visible',
    });
    expect(f.dependencies.answers.find).toHaveBeenCalledWith({
      authorId: f.userId,
      status: 'visible',
    });
    expect(f.dependencies.questions.countDocuments).toHaveBeenCalledWith({
      acceptedAnswerId: { $in: answers.map((answer) => answer._id) },
      status: 'visible',
    });
  });
});
