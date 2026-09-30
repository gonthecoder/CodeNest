import { ObjectStorageService } from './object-storage.service';
import {
  StorageUnavailableException,
  UploadVerificationException,
} from '../common/exceptions';

const originalR2Environment = {
  R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
  R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
  R2_BUCKET: process.env.R2_BUCKET,
};

afterEach(() => {
  for (const [key, value] of Object.entries(originalR2Environment)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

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
      .mockRejectedValue(new UploadVerificationException());
    const remove = jest.spyOn(service, 'delete').mockResolvedValue(undefined);

    await expect(
      service.confirmAvatarUpload(
        '507f1f77bcf86cd799439011',
        '507f1f77bcf86cd799439012',
      ),
    ).rejects.toBeInstanceOf(UploadVerificationException);
    expect(remove).toHaveBeenCalledWith(upload.objectPath);
    expect(upload.status).toBe('aborted');
    expect(upload.save).toHaveBeenCalled();
  });

  it('reports invalid uploaded object metadata as a 400 domain error', async () => {
    const service = new ObjectStorageService({} as never);
    const send = jest.fn().mockResolvedValue({
      ContentLength: 9,
      ContentType: 'image/png',
    });
    Object.assign(service as object, { s3: { send } });
    Object.assign(process.env, {
      R2_ACCOUNT_ID: 'account',
      R2_ACCESS_KEY_ID: 'access',
      R2_SECRET_ACCESS_KEY: 'secret',
      R2_BUCKET: 'bucket',
    });

    await expect(
      (
        service as unknown as {
          verifyObject(upload: unknown): Promise<void>;
        }
      ).verifyObject({
        objectPath: 'avatars/user/avatar.png',
        expectedSize: 10,
        contentType: 'image/png',
      }),
    ).rejects.toMatchObject({
      code: 'UPLOAD_VERIFICATION_FAILED',
      status: 400,
    });
  });

  it('translates an R2 SDK failure to 503 and preserves its cause', async () => {
    const cause = new Error('socket timeout');
    const service = new ObjectStorageService({} as never);
    Object.assign(service as object, {
      s3: { send: jest.fn().mockRejectedValue(cause) },
    });
    Object.assign(process.env, {
      R2_ACCOUNT_ID: 'account',
      R2_ACCESS_KEY_ID: 'access',
      R2_SECRET_ACCESS_KEY: 'secret',
      R2_BUCKET: 'bucket',
    });

    const result = (
      service as unknown as { verifyObject(upload: unknown): Promise<void> }
    ).verifyObject({
      objectPath: 'avatars/user/avatar.png',
      expectedSize: 10,
      contentType: 'image/png',
    });

    await expect(result).rejects.toBeInstanceOf(StorageUnavailableException);
    await expect(result).rejects.toMatchObject({ cause });
  });
});
