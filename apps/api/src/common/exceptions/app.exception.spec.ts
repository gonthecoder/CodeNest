import { HttpStatus } from '@nestjs/common';
import {
  CourseNotFoundException,
  EmailAlreadyExistsException,
  StorageUnavailableException,
  StripeSignatureVerificationException,
} from '.';

describe('domain-specific exceptions', () => {
  it.each([
    [new CourseNotFoundException('course-1'), 'COURSE_NOT_FOUND', 404],
    [new EmailAlreadyExistsException(), 'EMAIL_ALREADY_EXISTS', 409],
    [new StorageUnavailableException(), 'STORAGE_UNAVAILABLE', 503],
    [
      new StripeSignatureVerificationException(),
      'STRIPE_SIGNATURE_INVALID',
      400,
    ],
  ])('%s exposes a stable code and status', (exception, code, status) => {
    expect(exception.code).toBe(code);
    expect(exception.getStatus()).toBe(status);
    expect(exception.message).toBeTruthy();
  });

  it('preserves an infrastructure cause without adding it to the response', () => {
    const cause = new Error('socket details');
    const exception = new StorageUnavailableException(cause);

    expect(exception.cause).toBe(cause);
    expect(exception.getResponse()).toEqual({
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      code: 'STORAGE_UNAVAILABLE',
      message: 'Object storage is temporarily unavailable.',
    });
  });
});
