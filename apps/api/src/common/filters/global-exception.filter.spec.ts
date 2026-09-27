import { ArgumentsHost } from '@nestjs/common';
import { CourseNotFoundException } from '../exceptions';
import { GlobalExceptionFilter } from './global-exception.filter';

describe('GlobalExceptionFilter', () => {
  it('returns the consistent public error envelope', () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const setHeader = jest.fn();
    const request = {
      method: 'GET',
      originalUrl: '/courses/course-1',
      url: '/courses/course-1',
      headers: { 'x-request-id': 'request-1' },
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ status, setHeader }),
      }),
    } as unknown as ArgumentsHost;

    new GlobalExceptionFilter().catch(
      new CourseNotFoundException('course-1'),
      host,
    );

    expect(status).toHaveBeenCalledWith(404);
    expect(setHeader).toHaveBeenCalledWith('x-request-id', 'request-1');
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 404,
        code: 'COURSE_NOT_FOUND',
        message: 'Course not found.',
        path: '/courses/course-1',
        requestId: 'request-1',
        timestamp: expect.any(String),
      }),
    );
  });

  it('does not expose unexpected error details', () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'GET',
          url: '/private',
          headers: {},
        }),
        getResponse: () => ({ status, setHeader: jest.fn() }),
      }),
    } as unknown as ArgumentsHost;
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    new GlobalExceptionFilter().catch(
      new Error('mongodb://user:secret@host/query'),
      host,
    );

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      }),
    );
    consoleError.mockRestore();
  });
});
