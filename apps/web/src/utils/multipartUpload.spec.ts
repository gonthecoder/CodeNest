import { beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from '../api';
import { uploadVideoMultipart } from './multipartUpload';

vi.mock('../api', () => ({ request: vi.fn() }));

describe('multipart video upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uploads every part, exposes progress, and completes', async () => {
    vi.mocked(request)
      .mockResolvedValueOnce({ uploadId: 'upload-1', partSize: 5 } as never)
      .mockResolvedValueOnce({
        parts: [
          { partNumber: 1, uploadUrl: 'https://r2.test/1' },
          { partNumber: 2, uploadUrl: 'https://r2.test/2' },
        ],
      } as never)
      .mockResolvedValueOnce({ message: 'completed' } as never);
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ ETag: '"etag"' }),
    });
    const progress: number[] = [];

    await uploadVideoMultipart({
      courseId: 'course',
      lessonId: 'lesson',
      file: new File(['123456789'], 'lesson.mp4', { type: 'video/mp4' }),
      token: 'token',
      onProgress: (value) => progress.push(value),
    });

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(progress.at(-1)).toBe(100);
    expect(request).toHaveBeenLastCalledWith(
      expect.stringContaining('/complete'),
      'token',
      expect.anything(),
    );
  });

  it('aborts the multipart upload after an unrecoverable part error', async () => {
    vi.mocked(request)
      .mockResolvedValueOnce({ uploadId: 'upload-1', partSize: 5 } as never)
      .mockResolvedValueOnce({
        parts: [{ partNumber: 1, uploadUrl: 'https://r2.test/1' }],
      } as never)
      .mockResolvedValueOnce({ message: 'aborted' } as never);
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      headers: new Headers(),
    });

    await expect(
      uploadVideoMultipart({
        courseId: 'course',
        lessonId: 'lesson',
        file: new File(['1234'], 'lesson.mp4', { type: 'video/mp4' }),
        token: 'token',
        onProgress: () => undefined,
      }),
    ).rejects.toThrow('Cloudflare R2 rejected');

    expect(request).toHaveBeenLastCalledWith(
      expect.stringContaining('/upload-1'),
      'token',
      { method: 'DELETE' },
    );
  });
});
