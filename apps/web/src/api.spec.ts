import { afterEach, describe, expect, it, vi } from 'vitest';
import { request } from './api';

describe('API client errors', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reads structured API errors without breaking message consumers', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({
        statusCode: 404,
        code: 'COURSE_NOT_FOUND',
        message: 'Course not found.',
        details: { courseId: 'course-1' },
      }),
    } as Response);

    await expect(request('/courses/course-1')).rejects.toMatchObject({
      message: 'Course not found.',
      status: 404,
      code: 'COURSE_NOT_FOUND',
      details: { courseId: 'course-1' },
    });
  });

  it('normalizes browser fetch failures', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch'));

    await expect(request('/courses')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: 'Unable to reach CodeNest. Check your connection and try again.',
    });
  });

  it('requests an authenticated PDF as a blob and retains structured errors', async () => {
    const pdf = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, blob: async () => pdf } as Response)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Certificate not found.' }), {
          status: 404,
        }),
      );
    const path = '/me/certificates/id/pdf';
    const options = {
      responseType: 'blob' as const,
      cache: 'no-store' as const,
    };

    await expect(request(path, 'owner-token', options)).resolves.toBe(pdf);
    const init = fetch.mock.calls[0][1];
    expect(new Headers(init?.headers).get('Authorization')).toBe(
      'Bearer owner-token',
    );
    expect(init?.credentials).toBe('include');
    expect(init?.cache).toBe('no-store');
    expect(init).not.toHaveProperty('responseType');
    await expect(request(path, 'other-token', options)).rejects.toMatchObject({
      message: 'Certificate not found.',
      status: 404,
    });
  });

  it('aborts and identifies requests that exceed their timeout', async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
    );

    const pending = request('/slow', null, { timeoutMs: 25 });
    const assertion = expect(pending).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(25);

    await assertion;
  });
});
