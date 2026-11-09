import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import type { AddressInfo } from 'node:net';
import { JwtAuthGuard } from '../common';
import { PaymentController } from './controllers/payment.controller';
import { CoursePaymentService } from './services/course-payment.service';

describe('SePay checkout HTTP boundary', () => {
  let app: INestApplication;
  let base: string;
  const service = new CoursePaymentService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const oldKey = process.env.SEPAY_IPN_SECRET_KEY;
  const oldOrigin = process.env.WEB_ORIGIN;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PaymentController],
      providers: [{ provide: CoursePaymentService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => false })
      .compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    process.env.SEPAY_IPN_SECRET_KEY = 'local-ipn-key';
    process.env.WEB_ORIGIN = 'http://localhost:5173';
  });
  afterAll(async () => {
    if (oldKey === undefined) delete process.env.SEPAY_IPN_SECRET_KEY;
    else process.env.SEPAY_IPN_SECRET_KEY = oldKey;
    if (oldOrigin === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = oldOrigin;
    await app.close();
  });

  it('acknowledges authenticated IPN at the provider route with HTTP 200', async () => {
    const send = (key: string) =>
      fetch(`${base}/payments/sepay/ipn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Secret-Key': key },
        body: JSON.stringify({ notification_type: 'TRANSACTION_VOID' }),
      });
    expect((await send('wrong-ipn-key')).status).toBe(401);
    const result = await send('local-ipn-key');
    expect(result.status).toBe(200);
    await expect(result.json()).resolves.toEqual({ received: true });
  });

  it.each(['success', 'cancel', 'error'])(
    'redirects %s to the configured frontend only',
    async (outcome) => {
      const sessionId = `CN-${new Types.ObjectId()}`;
      const response = await fetch(
        `${base}/payments/sepay/return?session_id=${sessionId}&outcome=${outcome}&redirect=https://example.test`,
        { redirect: 'manual' },
      );
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe(
        `http://localhost:5173/checkout/success?session_id=${sessionId}&outcome=${outcome}`,
      );
    },
  );

  it('rejects invalid return parameters and protects payment status', async () => {
    expect(
      (await fetch(`${base}/payments/sepay/return?outcome=cancel`)).status,
    ).toBe(400);
    expect(
      (await fetch(`${base}/payments/checkout/CN-test/status`)).status,
    ).toBe(403);
    expect(
      (
        await fetch(`${base}/payments/checkout/CN-test/cancel`, {
          method: 'POST',
        })
      ).status,
    ).toBe(403);
  });
});
