import { HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception';

export class AccessTokenRequiredException extends AppException {
  constructor() {
    super({
      code: 'ACCESS_TOKEN_REQUIRED',
      message: 'A valid access token is required.',
      statusCode: HttpStatus.UNAUTHORIZED,
    });
  }
}

export class InvalidAccessTokenException extends AppException {
  constructor(cause?: unknown) {
    super({
      code: 'ACCESS_TOKEN_INVALID',
      message: 'Your access token is invalid. Please sign in again.',
      statusCode: HttpStatus.UNAUTHORIZED,
      cause,
    });
  }
}

export class SessionExpiredException extends AppException {
  constructor(cause?: unknown) {
    super({
      code: 'SESSION_EXPIRED',
      message: 'Your session has expired. Please sign in again.',
      statusCode: HttpStatus.UNAUTHORIZED,
      cause,
    });
  }
}

export class AccountUnavailableException extends AppException {
  constructor() {
    super({
      code: 'ACCOUNT_UNAVAILABLE',
      message: 'This account is unavailable.',
      statusCode: HttpStatus.UNAUTHORIZED,
    });
  }
}

export class EmailAlreadyExistsException extends AppException {
  constructor() {
    super({
      code: 'EMAIL_ALREADY_EXISTS',
      message: 'An account already exists for this email.',
      statusCode: HttpStatus.CONFLICT,
    });
  }
}

export class InvalidEmailVerificationTokenException extends AppException {
  constructor(cause?: unknown) {
    super({
      code: 'EMAIL_VERIFICATION_TOKEN_INVALID',
      message: 'This verification link is invalid or expired.',
      statusCode: HttpStatus.UNAUTHORIZED,
      cause,
    });
  }
}

export class InvalidCredentialsException extends AppException {
  constructor() {
    super({
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
      statusCode: HttpStatus.UNAUTHORIZED,
    });
  }
}

export class EmailVerificationRequiredException extends AppException {
  constructor() {
    super({
      code: 'EMAIL_VERIFICATION_REQUIRED',
      message: 'Verify your email before signing in.',
      statusCode: HttpStatus.UNAUTHORIZED,
    });
  }
}

export class InvalidRefreshSessionException extends AppException {
  constructor() {
    super({
      code: 'REFRESH_SESSION_INVALID',
      message: 'Refresh session is invalid or expired.',
      statusCode: HttpStatus.UNAUTHORIZED,
    });
  }
}

export class InvalidPasswordResetTokenException extends AppException {
  constructor(cause?: unknown) {
    super({
      code: 'PASSWORD_RESET_TOKEN_INVALID',
      message: 'This password reset link is invalid or expired.',
      statusCode: HttpStatus.UNAUTHORIZED,
      cause,
    });
  }
}

export class EmailVerificationUnavailableException extends AppException {
  constructor(cause?: unknown) {
    super({
      code: 'EMAIL_VERIFICATION_UNAVAILABLE',
      message: 'Email verification is temporarily unavailable.',
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      cause,
    });
  }
}

export class MemberProfileNotFoundException extends AppException {
  constructor(userId?: string) {
    super({
      code: 'MEMBER_PROFILE_NOT_FOUND',
      message: 'Member profile not found.',
      statusCode: HttpStatus.NOT_FOUND,
      ...(userId ? { details: { userId } } : {}),
    });
  }
}

export class TutorProfileNotFoundException extends AppException {
  constructor(userId?: string) {
    super({
      code: 'TUTOR_PROFILE_NOT_FOUND',
      message: 'Tutor profile not found.',
      statusCode: HttpStatus.NOT_FOUND,
      ...(userId ? { details: { userId } } : {}),
    });
  }
}
