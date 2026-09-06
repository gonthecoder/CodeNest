import { AvatarService } from './avatar.service';

describe('AvatarService', () => {
  const users = { findById: jest.fn() };
  const storage = { delete: jest.fn() };
  const auth = { profile: jest.fn() };
  const service = new AvatarService(
    users as never,
    storage as never,
    auth as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('clears the stored avatar path before deleting the R2 object', async () => {
    const user = {
      avatarPath: 'avatars/student-1/avatar.jpg',
      save: jest.fn().mockResolvedValue(undefined),
    };
    users.findById.mockResolvedValue(user);
    storage.delete.mockResolvedValue(undefined);
    auth.profile.mockResolvedValue({ id: 'student-1', hasAvatar: false });

    await expect(service.remove('student-1')).resolves.toEqual({
      id: 'student-1',
      hasAvatar: false,
    });

    expect(user.avatarPath).toBe('');
    expect(user.save).toHaveBeenCalledTimes(1);
    expect(storage.delete).toHaveBeenCalledWith(
      'avatars/student-1/avatar.jpg',
    );
    expect(auth.profile).toHaveBeenCalledWith('student-1');
  });

  it('is idempotent when the user already has no avatar', async () => {
    const user = {
      avatarPath: '',
      save: jest.fn(),
    };
    users.findById.mockResolvedValue(user);
    auth.profile.mockResolvedValue({ id: 'student-1', hasAvatar: false });

    await service.remove('student-1');

    expect(user.save).not.toHaveBeenCalled();
    expect(storage.delete).not.toHaveBeenCalled();
    expect(auth.profile).toHaveBeenCalledWith('student-1');
  });

  it('keeps the avatar removed when R2 cleanup fails', async () => {
    const user = {
      avatarPath: 'avatars/student-1/avatar.jpg',
      save: jest.fn().mockResolvedValue(undefined),
    };
    users.findById.mockResolvedValue(user);
    storage.delete.mockRejectedValue(new Error('R2 unavailable'));
    auth.profile.mockResolvedValue({ id: 'student-1', hasAvatar: false });
    const warn = jest
      .spyOn(
        service as unknown as { logger: { warn: (message: string) => void } },
        'logger',
        'get',
      )
      .mockReturnValue({ warn: jest.fn() });

    await expect(service.remove('student-1')).resolves.toEqual({
      id: 'student-1',
      hasAvatar: false,
    });

    expect(user.avatarPath).toBe('');
    expect(auth.profile).toHaveBeenCalledWith('student-1');
    warn.mockRestore();
  });
});
