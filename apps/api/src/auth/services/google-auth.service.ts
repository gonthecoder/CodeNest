import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { randomBytes } from 'crypto';
import type { Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { Model } from 'mongoose';
import { DIFFICULTIES, Level } from '../../common/types/domain.types';
import { isDuplicateKeyError } from '../../common/utils/mongo-errors';
import { googleAuthConfigured } from '../../config';
import { AuthService, authCookieOptions } from '../auth.service';
import { User } from '../schemas/user.schema';

type GoogleErrorCode =
  | 'oauth_cancelled'
  | 'invalid_google_response'
  | 'account_requires_password'
  | 'account_unavailable'
  | 'email_verification_required'
  | 'email_verification_delivery_failed'
  | 'google_unavailable';

type GoogleTransaction = {
  type: string;
  state: string;
  nonce: string;
  requestedRole: 'student' | 'tutor';
  skillLevel?: Level;
};

class GoogleFlowError extends Error {
  constructor(readonly code: GoogleErrorCode) {
    super(code);
  }
}

@Injectable()
export class GoogleAuthService {
  private readonly logger = new Logger(GoogleAuthService.name);

  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly jwt: JwtService,
    private readonly auth: AuthService,
  ) {}

  async googleStart(
    response: Response,
    requestedRole: 'student' | 'tutor' = 'student',
    skillLevel?: Level,
  ) {
    if (!googleAuthConfigured())
      throw new ServiceUnavailableException(
        'Google sign-in is not configured.',
      );
    const state = randomBytes(24).toString('base64url');
    const nonce = randomBytes(24).toString('base64url');
    const transaction = this.jwt.sign(
      { type: 'google-oauth', state, nonce, requestedRole, skillLevel },
      { expiresIn: '10m' },
    );
    response.cookie('codenest_google_transaction', transaction, {
      ...authCookieOptions(),
      maxAge: 10 * 60 * 1000,
    });
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      redirect_uri: process.env.GOOGLE_CALLBACK_URL || '',
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
    });
    response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  }

  async googleCallback(
    code: string | undefined,
    state: string | undefined,
    providerError: string | undefined,
    request: Request,
    response: Response,
  ) {
    const transactionCookie = request.cookies?.codenest_google_transaction as
      string | undefined;
    response.clearCookie('codenest_google_transaction', authCookieOptions());

    if (providerError)
      return this.redirectGoogleError(
        response,
        providerError === 'access_denied'
          ? 'oauth_cancelled'
          : 'google_unavailable',
      );

    try {
      if (!googleAuthConfigured())
        throw new GoogleFlowError('google_unavailable');
      if (!transactionCookie || !code || !state)
        throw new GoogleFlowError('invalid_google_response');
      const transaction = this.verifyTransaction(transactionCookie, state);
      const idToken = await this.exchangeCode(code);
      const profile = await this.verifiedProfile(idToken, transaction.nonce);
      const user = await this.resolveGoogleUser({
        googleId: profile.sub,
        email: profile.email.toLowerCase(),
        displayName: profile.name,
        requestedRole: transaction.requestedRole,
        skillLevel: transaction.skillLevel,
      });
      if (!user.emailVerified) {
        const delivery = await this.auth.sendVerificationEmail(user);
        return this.redirectGoogleError(
          response,
          delivery.status === 'sent'
            ? 'email_verification_required'
            : 'email_verification_delivery_failed',
        );
      }
      const session = await this.auth.createSession(user, response);
      return response.redirect(
        `${this.webOrigin()}/auth/callback#access_token=${encodeURIComponent(session.accessToken)}`,
      );
    } catch (error) {
      const code =
        error instanceof GoogleFlowError
          ? error.code
          : 'invalid_google_response';
      this.logger.warn(`auth.google.failed code=${code}`);
      return this.redirectGoogleError(response, code);
    }
  }

  /** The signed cookie googleStart set, checked against the state Google returned. */
  private verifyTransaction(cookie: string, state: string) {
    const transaction = this.jwt.verify<GoogleTransaction>(cookie);
    if (
      transaction.type !== 'google-oauth' ||
      transaction.state !== state ||
      !['student', 'tutor'].includes(transaction.requestedRole) ||
      (transaction.skillLevel !== undefined &&
        !DIFFICULTIES.includes(transaction.skillLevel))
    )
      throw new GoogleFlowError('invalid_google_response');
    return transaction;
  }

  /** Exchanges the authorization code for Google's id_token. */
  private async exchangeCode(code: string) {
    const body = new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      redirect_uri: process.env.GOOGLE_CALLBACK_URL || '',
      grant_type: 'authorization_code',
    });
    let tokenResponse: globalThis.Response;
    try {
      tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new GoogleFlowError('google_unavailable');
    }
    if (!tokenResponse.ok) throw new GoogleFlowError('google_unavailable');
    const token = (await tokenResponse.json()) as { id_token?: string };
    if (!token.id_token) throw new GoogleFlowError('invalid_google_response');
    return token.id_token;
  }

  /** Verifies the id_token: a verified email that belongs to this sign-in attempt (nonce). */
  private async verifiedProfile(idToken: string, nonce: string) {
    const ticket = await new OAuth2Client().verifyIdToken({
      idToken,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const profile = ticket.getPayload();
    if (
      !profile?.sub ||
      !profile.email ||
      !profile.email_verified ||
      profile.nonce !== nonce
    )
      throw new GoogleFlowError('invalid_google_response');
    return { sub: profile.sub, email: profile.email, name: profile.name };
  }

  private async resolveGoogleUser(input: {
    googleId: string;
    email: string;
    displayName?: string;
    requestedRole: 'student' | 'tutor';
    skillLevel?: Level;
  }) {
    const linked = await this.users.findOne({ googleId: input.googleId });
    if (linked) return this.assertGoogleAccountAllowed(linked);

    const existing = await this.users.findOne({ email: input.email });
    if (existing) {
      this.assertGoogleAccountAllowed(existing);
      if (existing.googleId && existing.googleId !== input.googleId)
        throw new GoogleFlowError('account_requires_password');
      const linkedUser = await this.users.findOneAndUpdate(
        { _id: existing._id, googleId: { $exists: false } },
        { $set: { googleId: input.googleId } },
        { new: true },
      );
      if (linkedUser) return linkedUser;
      const racedUser = await this.users.findOne({
        _id: existing._id,
        googleId: input.googleId,
      });
      if (racedUser) return this.assertGoogleAccountAllowed(racedUser);
      throw new GoogleFlowError('account_requires_password');
    }

    try {
      return await this.users.create({
        displayName: (input.displayName || input.email.split('@')[0]).slice(
          0,
          80,
        ),
        email: input.email,
        googleId: input.googleId,
        emailVerified: false,
        role: 'student',
        requestedRole: input.requestedRole,
        tutorApproval: input.requestedRole === 'tutor' ? 'pending' : 'none',
        skillLevel: input.skillLevel ?? 'beginner',
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const racedUser = await this.users.findOne({
        $or: [{ googleId: input.googleId }, { email: input.email }],
      });
      if (racedUser?.googleId === input.googleId)
        return this.assertGoogleAccountAllowed(racedUser);
      throw new GoogleFlowError('account_requires_password');
    }
  }

  private assertGoogleAccountAllowed<T extends User>(user: T): T {
    if (user.deactivated) throw new GoogleFlowError('account_unavailable');
    if (user.role === 'admin')
      throw new GoogleFlowError('account_requires_password');
    return user;
  }

  private webOrigin() {
    return (process.env.WEB_ORIGIN || 'http://localhost:5173').replace(
      /\/$/,
      '',
    );
  }

  private redirectGoogleError(response: Response, code: GoogleErrorCode) {
    return response.redirect(
      `${this.webOrigin()}/auth/callback?error=${encodeURIComponent(code)}`,
    );
  }
}
