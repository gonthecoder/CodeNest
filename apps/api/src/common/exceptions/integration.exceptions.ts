import { HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception';

export class GeminiUnavailableException extends AppException {
  constructor(cause?: unknown) {
    super({
      code: 'GEMINI_UNAVAILABLE',
      message:
        'Gemini could not create questions. Use an approved question from the seed bank instead.',
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      cause,
    });
  }
}

export class GeminiInvalidResponseException extends AppException {
  constructor(cause?: unknown) {
    super({
      code: 'GEMINI_INVALID_RESPONSE',
      message: 'Gemini returned an invalid question set. Nothing was saved.',
      statusCode: HttpStatus.BAD_GATEWAY,
      cause,
    });
  }
}
