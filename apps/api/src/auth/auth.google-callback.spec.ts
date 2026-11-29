import { Logger } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { AuthService } from './auth.service';
import { GoogleAuthService } from './services/google-auth.service';

// Pins the googleCallback branches auth.security.spec.ts does not cover, before splitting the method.
const validTransaction = {
  type: 'google-oauth',
  state: 'expected-state',
  nonce: 'expected-nonce',
  requestedRole: 'student',
};

function setup(transaction: unknown = validTransaction) {
  const jwt = {
    sign: jest.fn(),
    verify: jest.fn(() => {
      if (transaction instanceof Error) throw transaction;
      return transaction;
    }),
  };
  const users = { findOne: jest.fn() };
  const auth = new AuthService(
    users as never,
    {} as never,
    jwt as never,
    {} as never,
    { configured: false } as never,
    {} as never,
  );
  const service = new GoogleAuthService(users as never, jwt as never, auth);
  const response = { clearCookie: jest.fn(), redirect: jest.fn() };
  const callback = (
    input: {
      code?: string;
      state?: string;
      error?: string;
      cookie?: string;
    } = {},
  ) =>
    service.googleCallback(
      'code' in input ? input.code : 'code',
      'state' in input ? input.state : 'expected-state',
      input.error,
      {
        cookies:
          'cookie' in input
            ? { codenest_google_transaction: input.cookie }
            : { codenest_google_transaction: 'signed-transaction' },
      } as never,
      response as never,
    );
  const redirectedTo = () => response.redirect.mock.calls[0]?.[0] as string;
  return { callback, response, redirectedTo, users };
}

const errorUrl = (code: string) =>
  `http://localhost:5173/auth/callback?error=${code}`;

describe('GoogleAuthService.googleCallback failure branches', () => {
  const originalEnvironment = process.env;
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    process.env = {
      ...originalEnvironment,
      GOOGLE_CLIENT_ID: 'google-client',
      GOOGLE_CLIENT_SECRET: 'google-secret',
      GOOGLE_CALLBACK_URL: 'http://localhost:3000/auth/google/callback',
      WEB_ORIGIN: 'http://localhost:5173/',
    };
    fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id_token: 'signed-token' }),
    });
    global.fetch = fetchMock as never;
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = originalEnvironment;
    global.fetch = originalFetch;
  });

  it('always clears the transaction cookie', async () => {
    const f = setup();
    await f.callback({ error: 'access_denied' });
    expect(f.response.clearCookie).toHaveBeenCalledWith(
      'codenest_google_transaction',
      expect.objectContaining({ httpOnly: true, path: '/auth' }),
    );
  });

  it('maps a provider error other than consent denial to google_unavailable', async () => {
    const f = setup();
    await f.callback({ error: 'server_error' });
    expect(f.redirectedTo()).toBe(errorUrl('google_unavailable'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports google_unavailable when Google sign-in is not configured', async () => {
    delete process.env.GOOGLE_CLIENT_SECRET;
    const f = setup();
    await f.callback();
    expect(f.redirectedTo()).toBe(errorUrl('google_unavailable'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['the transaction cookie', { cookie: undefined }],
    ['the code', { code: undefined }],
    ['the state', { state: undefined }],
  ])('rejects a callback without %s', async (_name, input) => {
    const f = setup();
    await f.callback(input);
    expect(f.redirectedTo()).toBe(errorUrl('invalid_google_response'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['an unreadable transaction', new Error('jwt expired')],
    ['a different transaction type', { ...validTransaction, type: 'other' }],
    ['a state mismatch', { ...validTransaction, state: 'other-state' }],
    ['an unsupported role', { ...validTransaction, requestedRole: 'admin' }],
  ])('rejects %s before token exchange', async (_name, transaction) => {
    const f = setup(transaction);
    await f.callback();
    expect(f.redirectedTo()).toBe(errorUrl('invalid_google_response'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports google_unavailable when the token request fails', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    const f = setup();
    await f.callback();
    expect(f.redirectedTo()).toBe(errorUrl('google_unavailable'));
  });

  it('reports google_unavailable when Google rejects the code', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    const f = setup();
    await f.callback();
    expect(f.redirectedTo()).toBe(errorUrl('google_unavailable'));
  });

  it('sends the code exchange to Google with the configured client', async () => {
    jest
      .spyOn(OAuth2Client.prototype, 'verifyIdToken')
      .mockRejectedValue(new Error('stop after exchange') as never);
    const f = setup();
    await f.callback({ code: 'auth-code' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    expect(Object.fromEntries(new URLSearchParams(init.body))).toEqual({
      code: 'auth-code',
      client_id: 'google-client',
      client_secret: 'google-secret',
      redirect_uri: 'http://localhost:3000/auth/google/callback',
      grant_type: 'authorization_code',
    });
  });

  it('rejects a token response without an id_token', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    const f = setup();
    await f.callback();
    expect(f.redirectedTo()).toBe(errorUrl('invalid_google_response'));
  });

  it('treats an id_token that fails verification as an invalid response', async () => {
    jest
      .spyOn(OAuth2Client.prototype, 'verifyIdToken')
      .mockRejectedValue(new Error('bad signature') as never);
    const f = setup();
    await f.callback();
    expect(f.redirectedTo()).toBe(errorUrl('invalid_google_response'));
    expect(f.users.findOne).not.toHaveBeenCalled();
  });

  it.each([
    ['no subject', { email: 'a@b.test', email_verified: true }],
    ['no email', { sub: 'g1', email_verified: true }],
  ])('rejects a Google profile with %s', async (_name, payload) => {
    jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({ nonce: 'expected-nonce', ...payload }),
    } as never);
    const f = setup();
    await f.callback();
    expect(f.redirectedTo()).toBe(errorUrl('invalid_google_response'));
    expect(f.users.findOne).not.toHaveBeenCalled();
  });

  it('logs the failure code without any token or profile data', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn');
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    const f = setup();
    await f.callback();
    expect(warn).toHaveBeenCalledWith(
      'auth.google.failed code=google_unavailable',
    );
  });
});
