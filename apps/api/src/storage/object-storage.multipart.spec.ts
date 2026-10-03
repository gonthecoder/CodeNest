import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  HeadObjectCommand,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Types } from 'mongoose';
import {
  ObjectStorageService,
  VIDEO_PART_SIZE,
} from './object-storage.service';

jest.mock('@aws-sdk/s3-request-presigner', () => ({ getSignedUrl: jest.fn() }));

describe('ObjectStorageService multipart boundaries', () => {
  const keys = [
    'R2_ACCOUNT_ID',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_BUCKET',
  ] as const;
  let environment: Record<string, string | undefined>;
  const clock = new Date('2026-01-01T00:00:00Z');
  const id = new Types.ObjectId().toString();
  const input = {
    ownerId: 'owner',
    courseId: 'course',
    lessonId: 'lesson',
    objectPath: 'courses/course/lessons/lesson/video.mp4',
    contentType: 'video/mp4',
    sizeBytes: VIDEO_PART_SIZE + 2,
  };
  const parts = [
    { partNumber: 2, etag: 'two' },
    { partNumber: 1, etag: 'one' },
  ];

  function fixture() {
    const upload = {
      _id: new Types.ObjectId(id),
      objectPath: input.objectPath,
      providerUploadId: 'provider',
      expectedSize: input.sizeBytes,
      contentType: input.contentType,
      status: 'initiated',
      save: jest.fn().mockResolvedValue(undefined),
    };
    const uploads = {
      create: jest.fn().mockResolvedValue(upload),
      findOne: jest.fn().mockResolvedValue(upload),
    };
    const send = jest.fn().mockResolvedValue({
      UploadId: 'provider',
      ContentLength: input.sizeBytes,
      ContentType: input.contentType,
    });
    const service = new ObjectStorageService(uploads as never);
    Object.assign(service, { s3: { send } });
    return { upload, uploads, send, service };
  }

  beforeEach(() => {
    environment = Object.fromEntries(
      keys.map((key) => [key, process.env[key]]),
    );
    Object.assign(process.env, {
      R2_ACCOUNT_ID: 'test',
      R2_ACCESS_KEY_ID: 'test',
      R2_SECRET_ACCESS_KEY: 'test',
      R2_BUCKET: 'test-bucket',
    });
    jest.useFakeTimers().setSystemTime(clock);
    jest.mocked(getSignedUrl).mockResolvedValue('signed-part');
  });
  afterEach(() => {
    for (const key of keys)
      if (environment[key] === undefined) delete process.env[key];
      else process.env[key] = environment[key];
    jest.useRealTimers();
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('stores owner, expected metadata and 24-hour expiry after provider initiation', async () => {
    const f = fixture();
    await expect(f.service.createVideoUpload(input)).resolves.toEqual({
      uploadId: id,
      objectPath: input.objectPath,
      partSize: VIDEO_PART_SIZE,
      expiresAt: new Date(clock.getTime() + 86400000),
    });
    expect(f.uploads.create).toHaveBeenCalledWith({
      ownerId: input.ownerId,
      kind: 'video',
      courseId: input.courseId,
      lessonId: input.lessonId,
      objectPath: input.objectPath,
      providerUploadId: 'provider',
      contentType: input.contentType,
      expectedSize: input.sizeBytes,
      status: 'initiated',
      expiresAt: new Date(clock.getTime() + 86400000),
    });
    expect(f.send.mock.invocationCallOrder[0]).toBeLessThan(
      f.uploads.create.mock.invocationCallOrder[0],
    );
  });

  it('aborts an initiated provider upload when persistence fails, preserving the write error', async () => {
    const f = fixture();
    const error = new Error('write failed');
    f.uploads.create.mockRejectedValue(error);
    f.send
      .mockResolvedValueOnce({ UploadId: 'provider' })
      .mockRejectedValueOnce(new Error('abort failed'));
    await expect(f.service.createVideoUpload(input)).rejects.toBe(error);
    expect(f.send.mock.calls[1][0]).toBeInstanceOf(AbortMultipartUploadCommand);
    expect(f.send.mock.calls[1][0].input).toEqual({
      Bucket: 'test-bucket',
      Key: input.objectPath,
      UploadId: 'provider',
    });
  });

  it('requires an initiated, unexpired upload scoped to owner, course and lesson before signing', async () => {
    const f = fixture();
    f.uploads.findOne.mockResolvedValue(null);
    await expect(
      f.service.signedPartUrls(id, 'owner', 'course', 'lesson', [1]),
    ).rejects.toMatchObject({ code: 'UPLOAD_NOT_FOUND' });
    expect(f.uploads.findOne).toHaveBeenCalledWith({
      _id: id,
      ownerId: 'owner',
      courseId: 'course',
      lessonId: 'lesson',
      kind: 'video',
      status: 'initiated',
      expiresAt: { $gt: clock },
    });
    expect(getSignedUrl).not.toHaveBeenCalled();
    expect(f.send).not.toHaveBeenCalled();
  });

  it('rejects an invalid id before database lookup', async () => {
    const f = fixture();
    await expect(
      f.service.abortVideoUpload('invalid', 'owner', 'course', 'lesson'),
    ).rejects.toMatchObject({ code: 'UPLOAD_NOT_FOUND' });
    expect(f.uploads.findOne).not.toHaveBeenCalled();
    expect(f.send).not.toHaveBeenCalled();
  });

  it('preserves requested part order and 15-minute URL expiry', async () => {
    const f = fixture();
    await expect(
      f.service.signedPartUrls(id, 'owner', 'course', 'lesson', [2, 1]),
    ).resolves.toEqual({
      parts: [
        { partNumber: 2, uploadUrl: 'signed-part' },
        { partNumber: 1, uploadUrl: 'signed-part' },
      ],
      expiresAt: new Date(clock.getTime() + 900000),
    });
    for (const [index, number] of [2, 1].entries()) {
      const call = jest.mocked(getSignedUrl).mock.calls[index];
      expect(call[1]).toBeInstanceOf(UploadPartCommand);
      expect((call[1] as UploadPartCommand).input).toEqual({
        Bucket: 'test-bucket',
        Key: input.objectPath,
        UploadId: 'provider',
        PartNumber: number,
      });
      expect(call[2]).toEqual({ expiresIn: 900 });
    }
  });

  it('rejects out-of-range parts before signing', async () => {
    const f = fixture();
    await expect(
      f.service.signedPartUrls(id, 'owner', 'course', 'lesson', [3]),
    ).rejects.toThrow('One or more upload parts are out of range.');
    expect(getSignedUrl).not.toHaveBeenCalled();
  });

  it.each([
    { invalid: [{ partNumber: 1, etag: 'one' }] },
    {
      invalid: [
        { partNumber: 1, etag: 'one' },
        { partNumber: 1, etag: 'duplicate' },
      ],
    },
  ])('requires every expected part exactly once: %j', async ({ invalid }) => {
    const f = fixture();
    await expect(
      f.service.completeVideoUpload(id, 'owner', 'course', 'lesson', invalid),
    ).rejects.toThrow(
      'The completed upload must include every expected part exactly once.',
    );
    expect(f.send).not.toHaveBeenCalled();
    expect(f.upload.save).not.toHaveBeenCalled();
  });

  it('completes in ascending part order, verifies metadata, then persists completed status', async () => {
    const f = fixture();
    await expect(
      f.service.completeVideoUpload(
        id,
        'owner',
        'course',
        'lesson',
        parts.map((part) => ({ ...part })),
      ),
    ).resolves.toBe(f.upload);
    expect(f.send.mock.calls[0][0]).toBeInstanceOf(
      CompleteMultipartUploadCommand,
    );
    expect(f.send.mock.calls[0][0].input.MultipartUpload.Parts).toEqual([
      { PartNumber: 1, ETag: 'one' },
      { PartNumber: 2, ETag: 'two' },
    ]);
    expect(f.send.mock.calls[1][0]).toBeInstanceOf(HeadObjectCommand);
    expect(f.upload.status).toBe('completed');
    expect(f.send.mock.invocationCallOrder[1]).toBeLessThan(
      f.upload.save.mock.invocationCallOrder[0],
    );
  });

  it.each([
    { ContentLength: 1, ContentType: input.contentType },
    { ContentLength: input.sizeBytes, ContentType: 'video/webm' },
  ])(
    'deletes and invalidates a completed object with wrong metadata %j',
    async (head) => {
      const f = fixture();
      f.send.mockResolvedValueOnce({}).mockResolvedValueOnce(head);
      const remove = jest
        .spyOn(f.service, 'delete')
        .mockRejectedValue(new Error('cleanup failed'));
      await expect(
        f.service.completeVideoUpload(
          id,
          'owner',
          'course',
          'lesson',
          parts.map((part) => ({ ...part })),
        ),
      ).rejects.toMatchObject({ code: 'UPLOAD_VERIFICATION_FAILED' });
      expect(remove).toHaveBeenCalledWith(input.objectPath);
      expect(f.upload.status).toBe('aborted');
      expect(f.upload.save).toHaveBeenCalled();
    },
  );

  it('persists abort after the provider abort without deleting an existing video', async () => {
    const f = fixture();
    const remove = jest.spyOn(f.service, 'delete');
    await expect(
      f.service.abortVideoUpload(id, 'owner', 'course', 'lesson'),
    ).resolves.toEqual({ message: 'Upload aborted.' });
    expect(f.send.mock.calls[0][0]).toBeInstanceOf(AbortMultipartUploadCommand);
    expect(f.upload.status).toBe('aborted');
    expect(f.upload.save).toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
});
