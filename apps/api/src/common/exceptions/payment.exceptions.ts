import { HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception';

export class PaymentNotFoundException extends AppException {
  constructor(sessionId?: string) {
    super({
      code: 'PAYMENT_NOT_FOUND',
      message: 'Payment not found.',
      statusCode: HttpStatus.NOT_FOUND,
      ...(sessionId ? { details: { sessionId } } : {}),
    });
  }
}

export class PaymentNotCompletedException extends AppException {
  constructor() {
    super({
      code: 'PAYMENT_NOT_COMPLETED',
      message: 'Stripe has not confirmed this payment as paid.',
      statusCode: HttpStatus.BAD_REQUEST,
    });
  }
}

export class PaymentAmountMismatchException extends AppException {
  constructor(expectedAmount: number, receivedAmount: number | null) {
    super({
      code: 'PAYMENT_AMOUNT_MISMATCH',
      message: 'The checkout amount does not match the pending payment.',
      statusCode: HttpStatus.BAD_REQUEST,
      details: { expectedAmount, receivedAmount },
    });
  }
}

export class PaymentCurrencyMismatchException extends AppException {
  constructor(expectedCurrency: string, receivedCurrency?: string) {
    super({
      code: 'PAYMENT_CURRENCY_MISMATCH',
      message: 'The checkout currency does not match the pending payment.',
      statusCode: HttpStatus.BAD_REQUEST,
      details: { expectedCurrency, receivedCurrency: receivedCurrency ?? null },
    });
  }
}

export class PaymentMetadataMismatchException extends AppException {
  constructor() {
    super({
      code: 'PAYMENT_METADATA_MISMATCH',
      message: 'The checkout metadata does not match the pending payment.',
      statusCode: HttpStatus.BAD_REQUEST,
    });
  }
}

export class StripeSignatureVerificationException extends AppException {
  constructor(cause?: unknown) {
    super({
      code: 'STRIPE_SIGNATURE_INVALID',
      message: 'Stripe signature verification failed.',
      statusCode: HttpStatus.BAD_REQUEST,
      cause,
    });
  }
}

export class StripeUnavailableException extends AppException {
  constructor(cause?: unknown) {
    super({
      code: 'STRIPE_UNAVAILABLE',
      message: 'Stripe is temporarily unavailable.',
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      cause,
    });
  }
}
