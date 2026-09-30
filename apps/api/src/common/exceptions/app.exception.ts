import { HttpException } from '@nestjs/common';

export interface AppExceptionOptions {
  code: string;
  message: string;
  statusCode: number;
  cause?: unknown;
  details?: Record<string, unknown>;
}

export class AppException extends HttpException {
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(options: AppExceptionOptions) {
    super(
      {
        statusCode: options.statusCode,
        code: options.code,
        message: options.message,
        ...(options.details ? { details: options.details } : {}),
      },
      options.statusCode,
      options.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = new.target.name;
    this.code = options.code;
    this.details = options.details;
  }
}
