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
      message: 'SePay has not confirmed this payment as paid.',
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

export class SePayIpnAuthenticationException extends AppException {
  constructor() {
    super({
      code: 'SEPAY_IPN_UNAUTHORIZED',
      message: 'SePay IPN authentication failed.',
      statusCode: HttpStatus.UNAUTHORIZED,
    });
  }
}

export class SePayUnavailableException extends AppException {
  constructor() {
    super({
      code: 'SEPAY_UNAVAILABLE',
      message: 'SePay Sandbox is not configured.',
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
    });
  }
}
