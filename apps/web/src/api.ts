const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

export type ApiError = Error & {
  status?: number;
  code?: string;
  details?: unknown;
};

export type RequestOptions = RequestInit & { timeoutMs?: number };
type BlobRequestOptions = RequestOptions & { responseType: 'blob' };

const applicationError = (
  message: string,
  code: string,
  fields: Pick<ApiError, 'status' | 'details'> = {},
) => {
  const error = new Error(message) as ApiError;
  error.code = code;
  if (fields.status !== undefined) error.status = fields.status;
  if (fields.details !== undefined) error.details = fields.details;
  return error;
};

export function request(
  path: string,
  token: string | null,
  init: BlobRequestOptions,
): Promise<Blob>;
export function request<T>(
  path: string,
  token?: string | null,
  init?: RequestOptions,
): Promise<T>;
export async function request<T>(
  path: string,
  token?: string | null,
  init: RequestOptions & { responseType?: 'blob' } = {},
): Promise<T | Blob> {
  const {
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    responseType,
    signal,
    ...requestInit
  } = init;
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type'))
    headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const controller = new AbortController();
  let timedOut = false;
  const abortFromCaller = () => controller.abort(signal?.reason);
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeout = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...requestInit,
      headers,
      credentials: 'include',
      signal: controller.signal,
    });
    if (response.ok && responseType === 'blob') return await response.blob();
  } catch (error) {
    if (timedOut)
      throw applicationError(
        'The request timed out. Please try again.',
        'REQUEST_TIMEOUT',
      );
    throw applicationError(
      'Unable to reach CodeNest. Check your connection and try again.',
      'NETWORK_ERROR',
      { details: error instanceof Error ? { cause: error.name } : undefined },
    );
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', abortFromCaller);
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as {
      statusCode?: number;
      code?: string;
      message?: string | string[];
      details?: unknown;
    };
    throw applicationError(
      Array.isArray(payload.message)
        ? payload.message.join(' ')
        : payload.message || 'Something went wrong.',
      payload.code || `HTTP_${response.status}`,
      {
        status: payload.statusCode || response.status,
        details: payload.details,
      },
    );
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function apiUrl(path: string) {
  return `${API_URL}${path}`;
}
