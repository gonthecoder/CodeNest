import { PUBLIC_COURSE_PROJECTION } from '../courses/utils/public-course.projection';
import { AuthService } from './auth.service';
import { ProfileOverviewService } from './services/profile-overview.service';

const query = <T>(value: T) => ({
  select: jest.fn().mockReturnThis(),
  populate: jest.fn().mockReturnThis(),
  sort: jest.fn().mockResolvedValue(value),
});

describe('AuthService profile data', () => {
  const users = {
    findById: jest.fn(),
    findByIdAndUpdate: jest.fn(),
    findOne: jest.fn(),
  };
  const refreshSessions = {};
  const tags = { countDocuments: jest.fn() };
  const progress = { deleteMany: jest.fn() };
  const attempts = { deleteMany: jest.fn() };
  const comprehensiveAttempts = { init: jest.fn(), deleteMany: jest.fn() };
  const certificates = { init: jest.fn(), deleteMany: jest.fn() };
  const courses = { find: jest.fn() };
  const enrolments = {};
  const questions = {};
  const answers = {};
  const jwt = {};
  const storage = { signedGet: jest.fn() };
  const email = { configured: false };
  const notifications = {
    clearAssessmentResults: jest.fn().mockResolvedValue(undefined),
    notifyChanged: jest.fn(),
  };
  const courseProgress = { deleteMany: jest.fn() };
  const session = { id: 'learning-reset-transaction' };
  const learningRoadmaps = { init: jest.fn(), deleteMany: jest.fn() };
  const learningMessages = { init: jest.fn(), deleteMany: jest.fn() };
  const connection = {
    transaction: jest.fn(async (work: (value: unknown) => Promise<void>) =>
      work(session),
    ),
  };

  const service = new AuthService(
    users as never,
    refreshSessions as never,
    tags as never,
    progress as never,
    attempts as never,
    courses as never,
    jwt as never,
    storage as never,
    email as never,
    notifications as never,
    courseProgress as never,
    new ProfileOverviewService(
      users as never,
      tags as never,
      progress as never,
      {} as never,
      enrolments as never,
      questions as never,
      answers as never,
      courseProgress as never,
    ),
    learningRoadmaps as never,
    learningMessages as never,
    connection as never,
    comprehensiveAttempts as never,
    certificates as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('resets progress without removing enrolments', async () => {
    progress.deleteMany.mockResolvedValue({ deletedCount: 3 });
    courseProgress.deleteMany.mockResolvedValue({ deletedCount: 1 });

    await expect(
      service.clearLearningData('student-1', 'progress'),
    ).resolves.toEqual({
      message: 'Course progress reset. Your enrolments are unchanged.',
    });

    expect(progress.deleteMany).toHaveBeenCalledWith(
      { userId: 'student-1' },
      { session },
    );
    expect(courseProgress.deleteMany).toHaveBeenCalledWith(
      {
        userId: 'student-1',
      },
      { session },
    );
    expect(attempts.deleteMany).not.toHaveBeenCalled();
    expect(comprehensiveAttempts.deleteMany).not.toHaveBeenCalled();
    expect(certificates.deleteMany).not.toHaveBeenCalled();
    expect(notifications.notifyChanged).not.toHaveBeenCalled();
    expect(users.findByIdAndUpdate).toHaveBeenCalledWith(
      'student-1',
      {
        $set: { learningGoal: '' },
        $inc: { learningAssistantRevision: 1 },
      },
      { session },
    );
    expect(learningRoadmaps.deleteMany).toHaveBeenCalledWith(
      { userId: 'student-1' },
      { session },
    );
    expect(learningMessages.deleteMany).toHaveBeenCalledWith(
      { userId: 'student-1' },
      { session },
    );
  });

  it('clears each learning signal while preserving enrolments', async () => {
    progress.deleteMany.mockResolvedValue({ deletedCount: 3 });
    courseProgress.deleteMany.mockResolvedValue({ deletedCount: 1 });
    attempts.deleteMany.mockResolvedValue({ deletedCount: 2 });
    users.findByIdAndUpdate.mockResolvedValue({});

    await service.clearLearningData('student-1', 'all');

    expect(progress.deleteMany).toHaveBeenCalled();
    expect(attempts.deleteMany).toHaveBeenCalled();
    expect(comprehensiveAttempts.deleteMany).toHaveBeenCalledWith(
      { ownerId: 'student-1' },
      { session },
    );
    expect(certificates.deleteMany).toHaveBeenCalledWith(
      { userId: 'student-1' },
      { session },
    );
    expect(notifications.clearAssessmentResults).toHaveBeenCalledWith(
      'student-1',
      session,
    );
    expect(notifications.notifyChanged).toHaveBeenCalledWith(
      'student-1',
      'assessments-cleared',
    );
    expect(users.findByIdAndUpdate).toHaveBeenCalledWith(
      'student-1',
      {
        $set: { followedTags: [], learningGoal: '' },
        $inc: { learningAssistantRevision: 1 },
      },
      { session },
    );
  });

  it('refreshes only the owner after assessment deletion commits', async () => {
    const order: string[] = [];
    connection.transaction.mockImplementationOnce(async (work) => {
      await work(session);
      order.push('commit');
    });
    notifications.notifyChanged.mockImplementationOnce(() => order.push('hint'));
    await service.clearLearningData('student-1', 'assessments');
    expect(order).toEqual(['commit', 'hint']);
    expect(attempts.deleteMany).toHaveBeenCalledWith(
      {
        studentId: 'student-1',
      },
      { session },
    );
    expect(comprehensiveAttempts.deleteMany).toHaveBeenCalledWith(
      { ownerId: 'student-1' },
      { session },
    );
    expect(notifications.clearAssessmentResults).toHaveBeenCalledWith(
      'student-1',
      session,
    );
    expect(progress.deleteMany).not.toHaveBeenCalled();
    expect(users.findByIdAndUpdate).toHaveBeenCalledWith(
      'student-1',
      {
        $set: { learningGoal: '' },
        $inc: { learningAssistantRevision: 1 },
      },
      { session },
    );
  });

  it.each([
    ['practice', attempts],
    ['comprehensive', comprehensiveAttempts],
  ])(
    'reports failed %s assessment deletion rather than claiming success',
    async (_name, model) => {
      model.deleteMany.mockRejectedValueOnce(new Error('database unavailable'));
      await expect(
        service.clearLearningData('student-1', 'assessments'),
      ).rejects.toThrow('database unavailable');
      expect(notifications.notifyChanged).not.toHaveBeenCalled();
    },
  );

  it('clears the goal and followed subjects without removing progress or assessments', async () => {
    await service.clearLearningData('student-1', 'subjects');
    expect(users.findByIdAndUpdate).toHaveBeenCalledWith(
      'student-1',
      {
        $set: { followedTags: [], learningGoal: '' },
        $inc: { learningAssistantRevision: 1 },
      },
      { session },
    );
    expect(progress.deleteMany).not.toHaveBeenCalled();
    expect(attempts.deleteMany).not.toHaveBeenCalled();
    expect(comprehensiveAttempts.deleteMany).not.toHaveBeenCalled();
    expect(notifications.notifyChanged).not.toHaveBeenCalled();
  });

  it('normalizes expertise and maps followed subjects to the stored field', async () => {
    tags.countDocuments.mockResolvedValue(2);
    users.findByIdAndUpdate.mockResolvedValue({ _id: 'student-1' });
    users.findById.mockResolvedValue({
      _id: { toString: () => 'student-1' },
      displayName: 'Student',
      email: 'student@example.test',
      emailVerified: true,
      role: 'student',
      requestedRole: 'student',
      tutorApproval: 'none',
      followedTags: ['tag-1', 'tag-2'],
      skillLevel: 'intermediate',
      learningGoal: 'Build APIs',
      shortBio: '',
      institution: '',
      fieldOfStudy: '',
      areasOfExpertise: ['TypeScript'],
      avatarPath: '',
    });

    const updated = await service.updateProfile('student-1', {
      followedTagIds: ['tag-1', 'tag-2'],
      areasOfExpertise: [' TypeScript ', 'TypeScript', 'Testing'],
      learningGoal: 'Build APIs',
      skillLevel: 'intermediate',
    });
    expect(updated.learningGoal).toBe('Build APIs');
    expect(updated.skillLevel).toBe('intermediate');

    expect(users.findByIdAndUpdate).toHaveBeenCalledWith(
      'student-1',
      {
        followedTags: ['tag-1', 'tag-2'],
        areasOfExpertise: ['TypeScript', 'Testing'],
        learningGoal: 'Build APIs',
        skillLevel: 'intermediate',
      },
      { new: true },
    );
  });

  it('returns only academic public fields for an approved tutor', async () => {
    const tutorId = '507f1f77bcf86cd799439011';
    users.findOne.mockResolvedValue({
      _id: { toString: () => tutorId },
      displayName: 'Tutor',
      email: 'private@example.test',
      role: 'tutor',
      tutorApproval: 'approved',
      shortBio: 'Researcher and educator.',
      institution: 'CodeNest Institute',
      fieldOfStudy: 'Computer Science',
      areasOfExpertise: ['Testing'],
      avatarPath: '',
    });
    const courseQuery = query([]);
    courses.find.mockReturnValue(courseQuery);
    jest
      .spyOn(
        (service as unknown as { profileOverviewData: ProfileOverviewService })
          .profileOverviewData,
        'communityContributions',
      )
      .mockResolvedValue({
        questionCount: 0,
        answerCount: 1,
        acceptedAnswers: 1,
        recent: [],
      });

    const result = await service.publicTutorProfile(tutorId);

    expect(result).toMatchObject({
      id: tutorId,
      displayName: 'Tutor',
      institution: 'CodeNest Institute',
      fieldOfStudy: 'Computer Science',
    });
    expect(result).not.toHaveProperty('email');
    expect(courseQuery.select).toHaveBeenCalledWith(PUBLIC_COURSE_PROJECTION);
  });

  it.each(['student', 'admin'] as const)(
    'returns a privacy-safe public profile for a %s',
    async (role) => {
      const userId = '507f1f77bcf86cd799439012';
      users.findOne.mockResolvedValue({
        _id: { toString: () => userId },
        displayName: role === 'admin' ? 'Administrator' : 'Student',
        email: `${role}@private.example`,
        role,
        tutorApproval: 'none',
        shortBio: 'A CodeNest community member.',
        institution: 'CodeNest Institute',
        fieldOfStudy: 'Computer Science',
        areasOfExpertise: ['TypeScript'],
        avatarPath: '',
        learningGoal: 'Private goal',
      });
      jest
        .spyOn(
          (
            service as unknown as {
              profileOverviewData: ProfileOverviewService;
            }
          ).profileOverviewData,
          'communityContributions',
        )
        .mockResolvedValue({
          questionCount: 1,
          answerCount: 0,
          acceptedAnswers: 0,
          recent: [],
        });

      const result = await service.publicUserProfile(userId);

      expect(result).toMatchObject({ id: userId, role });
      expect(result).not.toHaveProperty('email');
      expect(result).not.toHaveProperty('followedTags');
      expect(result).not.toHaveProperty('skillLevel');
      expect(result).not.toHaveProperty('learningGoal');
      expect(result.courses).toEqual([]);
      expect(courses.find).not.toHaveBeenCalled();
    },
  );
});
