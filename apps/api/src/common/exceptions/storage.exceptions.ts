import { HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception';

export class StorageUnavailableException extends AppException {
  constructor(cause?: unknown) {
    super({
      code: 'STORAGE_UNAVAILABLE',
      message: 'Object storage is temporarily unavailable.',
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      cause,
    });
  }
}

export class UploadNotFoundException extends AppException {
  constructor(kind: 'avatar' | 'video') {
    super({
      code: 'UPLOAD_NOT_FOUND',
      message: `${kind === 'avatar' ? 'Avatar' : 'Video'} upload was not found.`,
      statusCode: HttpStatus.NOT_FOUND,
      details: { kind },
    });
  }
}

export class InvalidUploadException extends AppException {
  constructor(message: string) {
    super({
      code: 'INVALID_UPLOAD',
      message,
      statusCode: HttpStatus.BAD_REQUEST,
    });
  }
}

export class UploadVerificationException extends AppException {
  constructor() {
    super({
      code: 'UPLOAD_VERIFICATION_FAILED',
      message:
        'The uploaded object did not match its declared size or content type.',
      statusCode: HttpStatus.BAD_REQUEST,
    });
  }
}
