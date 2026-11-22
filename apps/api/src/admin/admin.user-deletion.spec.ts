import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AdminUserDeletionService } from './services/admin-user-deletion.service';

const uid = new Types.ObjectId();
const courseId = new Types.ObjectId();
const questionId = new Types.ObjectId();

/** Chainable find() stub that resolves to `rows` at .lean(). */
const finder = (rows: unknown[]) => {
  const chain = {
    select: () => chain,
    session: () => chain,
    lean: () => Promise.resolve(rows),
  };
  return chain;
};

function setup(user: unknown = { _id: uid, avatarPath: 'avatars/u.png' }) {
  const rows: Record<string, unknown[]> = {
    Course: [
      {
        _id: courseId,
        modules: [{ lessons: [{ storagePath: 'videos/l1.mp4' }] }],
      },
    ],
    MediaUpload: [
      { objectPath: 'avatars/u.png', status: 'completed' },
      {
        objectPath: 'videos/half.mp4',
        status: 'initiated',
        providerUploadId: 'mp-1',
      },
    ],
    Question: [{ _id: questionId }],
    Vote: [{ targetType: 'answer', targetId: new Types.ObjectId(), value: 1 }],
  };
  const models: Record<string, Record<string, jest.Mock>> = {};
  const model = (name: string) =>
    (models[name] ??= {
      init: jest.fn().mockResolvedValue(undefined),
      find: jest.fn(() => finder(rows[name] ?? [])),
      deleteMany: jest.fn().mockResolvedValue({}),
      deleteOne: jest.fn().mockResolvedValue({}),
      bulkWrite: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({}),
    });
  const connection = {
    model,
    transaction: (work: (session: object) => Promise<void>) => work({}),
  };
  const users = { findOne: jest.fn(() => finder([]).select()) };
  users.findOne.mockReturnValue({
    select: () => ({ lean: () => Promise.resolve(user) }),
  } as never);
  const storage = {
    configured: true,
    delete: jest.fn().mockResolvedValue(undefined),
    abortMultipart: jest.fn().mockResolvedValue(undefined),
  };
  const service = new AdminUserDeletionService(
    connection as never,
    users as never,
    storage as never,
  );
  return { service, models, users, storage };
}

describe('AdminUserDeletionService', () => {
  it('rejects a missing or admin account', async () => {
    const { service } = setup(null);
    await expect(service.deleteUser(uid.toString())).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('removes the user, their courses and every dependent record but keeps payments', async () => {
    const { service, models } = setup();
    await service.deleteUser(uid.toString());

    expect(models.User.deleteOne).toHaveBeenCalledWith(
      { _id: uid },
      expect.anything(),
    );
    for (const name of [
      'Course',
      'Enrolment',
      'LessonProgress',
      'CourseProgress',
      'Certificate',
      'CourseStudentReview',
      'CourseKnowledge',
      'Question',
      'Answer',
      'Comment',
      'Vote',
      'Report',
      'Notification',
      'Quiz',
      'QuizAttempt',
      'QuestionBankItem',
      'LearningRoadmap',
      'LearningMessage',
      'RefreshSession',
      'MediaUpload',
    ])
      expect(models[name].deleteMany).toHaveBeenCalled();
    expect(models.Payment).toBeUndefined();
    // Other students' enrolments in the tutor's course go too.
    expect(models.Enrolment.deleteMany).toHaveBeenCalledWith(
      { $or: [{ userId: uid }, { courseId: { $in: [courseId] } }] },
      expect.anything(),
    );
  });

  it("reverses the user's votes on surviving answers", async () => {
    const { service, models } = setup();
    await service.deleteUser(uid.toString());
    expect(models.Answer.bulkWrite).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          updateOne: expect.objectContaining({
            update: { $inc: { voteScore: -1 } },
          }),
        }),
      ],
      expect.anything(),
    );
  });

  it('deletes avatar and lesson video objects once, after the transaction', async () => {
    const { service, storage } = setup();
    await service.deleteUser(uid.toString());
    expect(storage.delete.mock.calls.map(([path]) => path).sort()).toEqual([
      'avatars/u.png',
      'videos/half.mp4',
      'videos/l1.mp4',
    ]);
  });

  it('aborts only multipart uploads that are still in flight', async () => {
    const { service, storage } = setup();
    await service.deleteUser(uid.toString());
    expect(storage.abortMultipart).toHaveBeenCalledTimes(1);
    expect(storage.abortMultipart).toHaveBeenCalledWith(
      'videos/half.mp4',
      'mp-1',
    );
  });
});
