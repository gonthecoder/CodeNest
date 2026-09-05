import { BadRequestException } from '@nestjs/common';
import { ObjectStorageService } from './object-storage.service';

describe('ObjectStorageService avatar verification', () => {
  it('deletes and invalidates an object that fails size or MIME verification', async () => {
    const upload = {
      objectPath: 'avatars/user/untrusted.png',
      status: 'initiated',
      save: jest.fn().mockResolvedValue(undefined),
    };
    const uploads = { findOne: jest.fn().mockResolvedValue(upload) };
    const service = new ObjectStorageService(uploads as never);
    jest
      .spyOn(
        service as unknown as { verifyObject: () => Promise<void> },
        'verifyObject',
      )
      .mockRejectedValue(new BadRequestException('mismatch'));
    const remove = jest.spyOn(service, 'delete').mockResolvedValue(undefined);

    await expect(
      service.confirmAvatarUpload(
        '507f1f77bcf86cd799439011',
        '507f1f77bcf86cd799439012',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(remove).toHaveBeenCalledWith(upload.objectPath);
    expect(upload.status).toBe('aborted');
    expect(upload.save).toHaveBeenCalled();
  });
});
