import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { AppException } from '../exceptions';

type ErrorPayload = {
  statusCode: number;
  code: string;
  message: string | string[];
  details?: unknown;
};

const statusCodes: Partial<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'UNPROCESSABLE_ENTITY',
  [HttpStatus.TOO_MANY_REQUESTS]: 'TOO_MANY_REQUESTS',
  [HttpStatus.BAD_GATEWAY]: 'BAD_GATEWAY',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { user?: { id?: string } }>();
    const response = http.getResponse<Response>();
    const payload = this.payload(exception);
    const requestId = this.requestId(request);

    response.setHeader('x-request-id', requestId);
    if (payload.statusCode >= HttpStatus.INTERNAL_SERVER_ERROR)
      this.logServerError(exception, request, requestId, payload.code);

    response.status(payload.statusCode).json({
      ...payload,
      timestamp: new Date().toISOString(),
      path: request.originalUrl || request.url,
      requestId,
    });
  }

  private payload(exception: unknown): ErrorPayload {
    if (exception instanceof AppException) {
      return {
        statusCode: exception.getStatus(),
        code: exception.code,
        message: exception.message,
        ...(exception.details ? { details: exception.details } : {}),
      };
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const body = exception.getResponse();
      const structured =
        typeof body === 'object' && body !== null
          ? (body as Record<string, unknown>)
          : undefined;
      const rawMessage = structured?.message ?? body;
      const message =
        statusCode >= HttpStatus.INTERNAL_SERVER_ERROR
          ? statusCode === HttpStatus.SERVICE_UNAVAILABLE
            ? 'Service temporarily unavailable.'
            : 'Internal server error.'
          : this.publicMessage(rawMessage, exception.message);
      return {
        statusCode,
        code:
          typeof structured?.code === 'string'
            ? structured.code
            : Array.isArray(rawMessage) && statusCode === HttpStatus.BAD_REQUEST
              ? 'VALIDATION_ERROR'
              : statusCodes[statusCode] || `HTTP_${statusCode}`,
        message,
      };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error.',
    };
  }

  private publicMessage(value: unknown, fallback: string): string | string[] {
    if (typeof value === 'string') return value;
    if (
      Array.isArray(value) &&
      value.every((item): item is string => typeof item === 'string')
    )
      return value;
    return fallback || 'Something went wrong.';
  }

  private requestId(request: Request) {
    const incoming = request.headers['x-request-id'];
    return typeof incoming === 'string' && incoming.trim()
      ? incoming.slice(0, 128)
      : randomUUID();
  }

  private logServerError(
    exception: unknown,
    request: Request & { user?: { id?: string } },
    requestId: string,
    code: string,
  ) {
    const error = exception instanceof Error ? exception : undefined;
    const cause = error?.cause instanceof Error ? error.cause : undefined;
    const context = [
      `request.failed method=${request.method}`,
      `path=${request.originalUrl || request.url}`,
      `requestId=${requestId}`,
      `code=${code}`,
      `exception=${error?.name || 'UnknownError'}`,
      request.user?.id ? `userId=${request.user.id}` : undefined,
      cause ? `cause=${cause.name}` : undefined,
    ]
      .filter(Boolean)
      .join(' ');
    this.logger.error(context);
  }
}
