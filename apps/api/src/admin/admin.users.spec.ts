import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AdminService } from './admin.service';

describe('AdminService user management', () => {
  const listQuery = {
    select: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn(),
  };
  const users = {
    find: jest.fn(),
    countDocuments: jest.fn(),
    findOne: jest.fn(),
    findById: jest.fn(),
  };
  const refreshSessions = { updateMany: jest.fn() };
  const service = new AdminService(
    users as never,
    refreshSessions as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    users.find.mockReturnValue(listQuery);
    users.countDocuments.mockResolvedValue(1);
    listQuery.lean.mockResolvedValue([{ displayName: 'Sam Student' }]);
  });

  it('lists only registered students and safely escapes search text', async () => {
    const result = await service.usersList({
      group: 'student',
      status: 'active',
      q: 'sam.*',
      page: 2,
      limit: 5,
    });

    const filter = users.find.mock.calls[0][0];
    expect(filter.deactivated).toBe(false);
    expect(filter.$and).toEqual(
      expect.arrayContaining([
        { role: { $ne: 'admin' } },
        { role: 'student', requestedRole: 'student' },
      ]),
    );
    const searchClause = filter.$and[2].$or[0].displayName as RegExp;
    expect(searchClause.source).toBe('sam\\.\\*');
    expect(listQuery.skip).toHaveBeenCalledWith(5);
    expect(result.pagination).toEqual({
      page: 2,
      limit: 5,
      total: 1,
      totalPages: 1,
    });
  });

  it('groups pending and approved tutor accounts together', async () => {
    await service.usersList({ group: 'tutor', approval: 'pending' });

    const filter = users.find.mock.calls[0][0];
    expect(filter.tutorApproval).toBe('pending');
    expect(filter.$and).toEqual(
      expect.arrayContaining([
        { role: { $ne: 'admin' } },
        { $or: [{ role: 'tutor' }, { requestedRole: 'tutor' }] },
      ]),
    );
  });

  it('deactivates a managed user and revokes every active refresh session', async () => {
    const id = new Types.ObjectId();
    const account = {
      _id: id,
      role: 'student',
      deactivated: false,
      save: jest.fn().mockResolvedValue(undefined),
    };
    users.findOne.mockResolvedValue(account);
    users.findById.mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: id, deactivated: true }),
    });
    refreshSessions.updateMany.mockResolvedValue({ modifiedCount: 2 });

    await expect(
      service.updateUserStatus(id.toString(), 'deactivate'),
    ).resolves.toMatchObject({
      deactivated: true,
    });

    expect(account.save).toHaveBeenCalled();
    expect(refreshSessions.updateMany).toHaveBeenCalledWith(
      { userId: id, revokedAt: { $exists: false } },
      { $set: { revokedAt: expect.any(Date) } },
    );
  });

  it('reactivates a managed user without restoring revoked sessions', async () => {
    const id = new Types.ObjectId();
    const account = {
      _id: id,
      role: 'tutor',
      deactivated: true,
      save: jest.fn().mockResolvedValue(undefined),
    };
    users.findOne.mockResolvedValue(account);
    users.findById.mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: id, deactivated: false }),
    });

    await service.updateUserStatus(id.toString(), 'reactivate');

    expect(account.deactivated).toBe(false);
    expect(refreshSessions.updateMany).not.toHaveBeenCalled();
  });

  it('never manages admin accounts and blocks approval while deactivated', async () => {
    users.findOne.mockResolvedValueOnce(null);
    await expect(
      service.updateUserStatus(new Types.ObjectId().toString(), 'deactivate'),
    ).rejects.toBeInstanceOf(NotFoundException);

    users.findOne.mockResolvedValueOnce({
      deactivated: true,
      requestedRole: 'tutor',
    });
    await expect(
      service.decideTutor(new Types.ObjectId().toString(), 'approved'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
