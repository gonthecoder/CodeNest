import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { IsArray, IsEmail, IsEnum, IsOptional, IsString, Length } from 'class-validator';
import type { Request, Response } from 'express';
import { Model, Types } from 'mongoose';
import nodemailer from 'nodemailer';
import { DIFFICULTIES, Level, LessonProgress, QuizAttempt, RefreshSession, Tag, User } from '../schemas';

export class RegisterDto {
  @IsString() @Length(2, 80) displayName!: string;
  @IsEmail() email!: string;
  @IsString() @Length(10, 128) password!: string;
  @IsEnum(['student', 'tutor']) requestedRole!: 'student' | 'tutor';
  @IsEnum(DIFFICULTIES) skillLevel!: Level;
}
export class LoginDto { @IsEmail() email!: string; @IsString() @Length(1, 128) password!: string; }
export class EmailDto { @IsEmail() email!: string; }
export class ProfileDto {
  @IsOptional() @IsString() @Length(2, 80) displayName?: string;
  @IsOptional() @IsEnum(DIFFICULTIES) skillLevel?: Level;
  @IsOptional() @IsArray() @IsString({ each: true }) followedTagIds?: string[];
}

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(RefreshSession.name) private readonly refreshSessions: Model<RefreshSession>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(LessonProgress.name) private readonly progress: Model<LessonProgress>,
    @InjectModel(QuizAttempt.name) private readonly attempts: Model<QuizAttempt>,
    private readonly jwt: JwtService,
  ) {}

  private publicUser(user: User & { _id: Types.ObjectId }) {
    return { id: user._id.toString(), displayName: user.displayName, email: user.email, emailVerified: user.emailVerified, role: user.role, requestedRole: user.requestedRole, tutorApproval: user.tutorApproval, followedTags: user.followedTags?.map(String) || [], skillLevel: user.skillLevel };
  }

  async register(dto: RegisterDto) {
    const existing = await this.users.exists({ email: dto.email.toLowerCase() });
    if (existing) throw new UnauthorizedException('An account already exists for this email.');
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const user = await this.users.create({ ...dto, email: dto.email.toLowerCase(), passwordHash, tutorApproval: dto.requestedRole === 'tutor' ? 'pending' : 'none' });
    const delivery = await this.sendVerificationEmail(user);
    return { user: this.publicUser(user), message: delivery.sent ? 'Check your email to verify your CodeNest account.' : 'SMTP is not configured. Use the development verification link below.', verificationUrl: delivery.verificationUrl };
  }

  async sendVerificationEmail(user: User & { _id: Types.ObjectId }) {
    const token = this.jwt.sign({ sub: user._id.toString(), type: 'verify-email' }, { expiresIn: '24h' });
    const url = `${process.env.WEB_ORIGIN || 'http://localhost:5173'}/verify-email?token=${encodeURIComponent(token)}`;
    if (!process.env.SMTP_HOST) return { sent: false, verificationUrl: process.env.NODE_ENV === 'production' ? undefined : url };
    const transporter = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: Number(process.env.SMTP_PORT) === 465, auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined });
    await transporter.sendMail({ from: process.env.SMTP_FROM || 'CodeNest <noreply@example.com>', to: user.email, subject: 'Verify your CodeNest email', text: `Verify your email: ${url}` });
    return { sent: true, verificationUrl: undefined };
  }

  capabilities() {
    return { google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET), smtp: Boolean(process.env.SMTP_HOST), stripe: Boolean(process.env.STRIPE_SECRET_KEY), firebase: Boolean(process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_STORAGE_BUCKET), gemini: Boolean(process.env.GEMINI_API_KEY) };
  }

  async resendVerification(dto: EmailDto) {
    const user = await this.users.findOne({ email: dto.email.toLowerCase(), deactivated: false });
    if (!user || user.emailVerified) return { message: 'If this account needs verification, a new link has been prepared.' };
    const delivery = await this.sendVerificationEmail(user);
    return { message: delivery.sent ? 'A new verification email has been sent.' : 'SMTP is not configured. Use the development verification link below.', verificationUrl: delivery.verificationUrl };
  }

  async verifyEmail(token: string) {
    try {
      const payload = this.jwt.verify<{ sub: string; type: string }>(token);
      if (payload.type !== 'verify-email') throw new Error('Invalid verification token');
      await this.users.findByIdAndUpdate(payload.sub, { emailVerified: true });
      return { message: 'Your email is verified. You can now sign in.' };
    } catch { throw new UnauthorizedException('This verification link is invalid or expired.'); }
  }

  private cookieOptions() {
    const production = process.env.NODE_ENV === 'production';
    return { httpOnly: true, secure: production, sameSite: production ? 'none' as const : 'lax' as const, path: '/auth' };
  }

  async createSession(user: User & { _id: Types.ObjectId }, response: Response) {
    const accessToken = this.jwt.sign({ id: user._id.toString(), role: user.role, email: user.email }, { expiresIn: '15m' });
    const rawRefresh = randomBytes(48).toString('base64url');
    await this.refreshSessions.create({ userId: user._id, tokenHash: await argon2.hash(rawRefresh, { type: argon2.argon2id }), expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 14) });
    response.cookie('codenest_refresh', rawRefresh, { ...this.cookieOptions(), maxAge: 1000 * 60 * 60 * 24 * 14 });
    return { accessToken, user: this.publicUser(user) };
  }

  async login(dto: LoginDto, response: Response) {
    const user = await this.users.findOne({ email: dto.email.toLowerCase(), deactivated: false });
    if (!user?.passwordHash || !(await argon2.verify(user.passwordHash, dto.password))) throw new UnauthorizedException('Invalid email or password.');
    if (!user.emailVerified) throw new UnauthorizedException('Verify your email before signing in.');
    return this.createSession(user, response);
  }

  async refresh(rawRefresh: string | undefined, response: Response) {
    if (!rawRefresh) throw new UnauthorizedException('Refresh session is missing.');
    const sessions = await this.refreshSessions.find({ revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } }).populate('userId');
    const session = await Promise.all(sessions.map(async candidate => ({ candidate, valid: await argon2.verify(candidate.tokenHash, rawRefresh) }))).then(results => results.find(result => result.valid)?.candidate);
    if (!session) throw new UnauthorizedException('Refresh session is invalid.');
    const user = session.userId as unknown as User & { _id: Types.ObjectId };
    if (user.deactivated) throw new UnauthorizedException('Account is unavailable.');
    session.revokedAt = new Date();
    await session.save();
    return this.createSession(user, response);
  }

  async logout(rawRefresh: string | undefined, response: Response) {
    if (rawRefresh) {
      const sessions = await this.refreshSessions.find({ revokedAt: { $exists: false } });
      const matching = (await Promise.all(sessions.map(async session => ({ session, valid: await argon2.verify(session.tokenHash, rawRefresh) })))).find(result => result.valid)?.session;
      if (matching) await this.refreshSessions.findByIdAndUpdate(matching._id, { revokedAt: new Date() });
    }
    response.clearCookie('codenest_refresh', this.cookieOptions());
    return { message: 'Signed out.' };
  }

  async profile(userId: string) {
    const user = await this.users.findById(userId);
    if (!user) throw new UnauthorizedException();
    return this.publicUser(user);
  }

  async updateProfile(userId: string, dto: ProfileDto) {
    if (dto.followedTagIds) {
      const validTagCount = await this.tags.countDocuments({ _id: { $in: dto.followedTagIds }, active: true });
      if (validTagCount !== dto.followedTagIds.length) throw new UnauthorizedException('One or more selected tags are unavailable.');
    }
    const user = await this.users.findByIdAndUpdate(userId, { ...dto, followedTags: dto.followedTagIds }, { new: true });
    if (!user) throw new UnauthorizedException();
    return this.publicUser(user);
  }

  async clearLearningData(userId: string) {
    await Promise.all([
      this.users.findByIdAndUpdate(userId, { followedTags: [] }),
      this.progress.deleteMany({ userId }),
      this.attempts.deleteMany({ studentId: userId }),
    ]);
    return { message: 'Your followed tags, learning progress, and quiz history have been cleared.' };
  }

  async googleStart(response: Response) {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) throw new ServiceUnavailableException('Google sign-in is not configured.');
    const state = randomBytes(24).toString('base64url');
    const nonce = randomBytes(24).toString('base64url');
    response.cookie('codenest_google_state', `${state}.${nonce}`, { ...this.cookieOptions(), maxAge: 10 * 60 * 1000 });
    const params = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3000/auth/google/callback', response_type: 'code', scope: 'openid email profile', state, nonce });
    response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  }

  async googleCallback(code: string, state: string, request: Request, response: Response) {
    const cookie = request.cookies?.codenest_google_state as string | undefined;
    if (!cookie || cookie.split('.')[0] !== state) throw new UnauthorizedException('Google sign-in state did not match.');
    const body = new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID || '', client_secret: process.env.GOOGLE_CLIENT_SECRET || '', redirect_uri: process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3000/auth/google/callback', grant_type: 'authorization_code' });
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    if (!tokenResponse.ok) throw new UnauthorizedException('Google sign-in could not be completed.');
    const token = await tokenResponse.json() as { access_token: string };
    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${token.access_token}` } });
    const profile = await profileResponse.json() as { sub?: string; email?: string; name?: string; email_verified?: boolean };
    if (!profile.sub || !profile.email || !profile.email_verified) throw new UnauthorizedException('Google did not return a verified email address.');
    let user = await this.users.findOne({ googleId: profile.sub });
    if (!user) user = await this.users.findOneAndUpdate({ email: profile.email.toLowerCase() }, { $set: { googleId: profile.sub, emailVerified: true } }, { new: true });
    if (!user) user = await this.users.create({ displayName: profile.name || profile.email.split('@')[0], email: profile.email.toLowerCase(), googleId: profile.sub, emailVerified: true, role: 'student', requestedRole: 'student', tutorApproval: 'none', skillLevel: 'beginner' });
    const session = await this.createSession(user, response);
    response.clearCookie('codenest_google_state', this.cookieOptions());
    response.redirect(`${process.env.WEB_ORIGIN || 'http://localhost:5173'}/auth/callback#access_token=${encodeURIComponent(session.accessToken)}`);
  }
}
