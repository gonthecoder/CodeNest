import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { createHmac } from 'node:crypto';
import {
  CourseNotFoundException,
  SePayUnavailableException,
} from '../common/exceptions';
import { CoursePaymentService } from './services/course-payment.service';
import { EnrolmentService } from './services/enrolment.service';

describe('SePay Sandbox course payments', () => {
  const userId = new Types.ObjectId();
  const user = {
    id: userId.toString(),
    role: 'student' as const,
    email: 'learner@example.test',
  };
  const tutorId = new Types.ObjectId();
  const courseId = new Types.ObjectId();
  const id = new Types.ObjectId();
  const sessionId = `CN-${id}`;
  const ipnKey = 'sepay-test-ipn-key';
  const merchantKey = 'spsk_test_fixture';
  const config = {
    SEPAY_MERCHANT_ID: 'merchant_fixture',
    SEPAY_SECRET_KEY: merchantKey,
    SEPAY_IPN_SECRET_KEY: ipnKey,
    SEPAY_CALLBACK_ORIGIN: 'https://callback.example.test',
    WEB_ORIGIN: 'http://web.example.test',
  };
  let environment: NodeJS.ProcessEnv;

  beforeEach(() => {
    environment = process.env;
    process.env = { ...environment, ...config };
  });
  afterEach(() => {
    process.env = environment;
  });

  function fixture() {
    const payment = {
      _id: id,
      sessionId,
      userId,
      courseId,
      tutorId,
      expectedAmount: 100000,
      currency: 'VND',
      status: 'pending',
      eventId: '',
    };
    const body = {
      notification_type: 'ORDER_PAID',
      order: {
        order_invoice_number: sessionId,
        order_status: 'CAPTURED',
        order_amount: '100000.00',
        order_currency: 'VND',
      },
      transaction: {
        transaction_id: 'test-transfer',
        transaction_type: 'PAYMENT',
        transaction_status: 'APPROVED',
        transaction_amount: '100000',
        transaction_currency: 'VND',
      },
    };
    const course = {
      _id: courseId,
      tutorId,
      priceVnd: 100000,
      platformFeePercent: 10 as number | undefined,
      currency: 'VND',
    };
    const query = (value: unknown) =>
      Object.assign(Promise.resolve(value), {
        session: jest.fn().mockResolvedValue(value),
        orFail: jest.fn().mockResolvedValue(value),
      });
    let inserted = payment;
    const payments = {
      findOne: jest.fn().mockImplementation(() => query(payment)),
      findOneAndUpdate: jest.fn(
        (
          _filter: unknown,
          update: {
            $setOnInsert?: typeof payment;
            $set?: { checkoutUrl: string };
          },
        ) => {
          if (update.$setOnInsert) inserted = update.$setOnInsert;
          return query({ ...inserted, ...update.$set });
        },
      ),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    const enrolments = {
      exists: jest.fn().mockResolvedValue(false),
      updateOne: jest.fn().mockResolvedValue({ upsertedCount: 1 }),
    };
    const courses = { findOne: jest.fn().mockResolvedValue(course) };
    const session = { id: 'transaction' };
    const events: string[] = [];
    const connection = {
      transaction: jest.fn(
        async (work: (session: unknown) => Promise<unknown>) => {
          events.push('begin');
          const result = await work(session);
          events.push('commit');
          return result;
        },
      ),
    };
    const notifications = {
      createNotification: jest.fn().mockImplementation(async () => {
        events.push('notification');
      }),
    };
    const service = new CoursePaymentService(
      courses as never,
      enrolments as never,
      payments as never,
      connection as never,
      notifications as never,
      new EnrolmentService(
        courses as never,
        enrolments as never,
        {} as never,
        notifications as never,
      ),
    );
    const fulfil = () => service.fulfilSePayIpn(body, ipnKey);
    return {
      body,
      course,
      courses,
      payment,
      payments,
      enrolments,
      session,
      connection,
      notifications,
      service,
      fulfil,
      events,
      query,
    };
  }

  function sePayRedirect() {
    return jest
      .spyOn(global, 'fetch')
      .mockImplementation(async (_url, options) => {
        const invoice = (options?.body as URLSearchParams).get(
          'order_invoice_number',
        );
        return new Response(null, {
          status: 302,
          headers: {
            location: `https://pay-sandbox.sepay.vn/v1/checkout?order_invoice_number=${invoice}`,
          },
        });
      });
  }

  afterEach(() => jest.restoreAllMocks());

  it.each([
    [undefined, 100000, 10, 10000, 90000],
    [5, 100019, 5, 5000, 95019],
  ])(
    'signs and initializes checkout on the backend using the saved split (%s)',
    async (percent, amount, appliedPercent, platformFee, tutorRevenue) => {
      const f = fixture();
      f.course.priceVnd = amount;
      f.course.platformFeePercent = percent;
      const init = sePayRedirect();

      const result = await f.service.checkout(String(courseId), user);
      const invoice = result.sessionId;
      expect(result).toEqual({
        sessionId: invoice,
        checkoutUrl: `https://pay-sandbox.sepay.vn/v1/checkout?order_invoice_number=${invoice}`,
        resumed: false,
      });
      expect(init).toHaveBeenCalledWith(
        'https://pay-sandbox.sepay.vn/v1/checkout/init',
        expect.objectContaining({ method: 'POST', redirect: 'manual' }),
      );
      const fields = init.mock.calls[0]?.[1]?.body as URLSearchParams;
      const callback = `https://callback.example.test/payments/sepay/return?session_id=${invoice}&outcome=`;
      const signed = [
        `order_amount=${amount}`,
        'merchant=merchant_fixture',
        'currency=VND',
        'operation=PURCHASE',
        `order_description=CodeNest ${invoice}`,
        `order_invoice_number=${invoice}`,
        'payment_method=BANK_TRANSFER',
        `success_url=${callback}success`,
        `error_url=${callback}error`,
        `cancel_url=${callback}cancel`,
      ];
      expect(invoice).toMatch(/^CN-[a-f0-9]{24}$/);
      expect(
        [...fields].slice(0, -1).map(([key, value]) => `${key}=${value}`),
      ).toEqual(signed);
      expect(fields.get('signature')).toBe(
        createHmac('sha256', merchantKey)
          .update(signed.join(','))
          .digest('base64'),
      );
      expect(f.payments.findOneAndUpdate).toHaveBeenNthCalledWith(
        1,
        { checkoutKey: `${userId}:${courseId}` },
        {
          $setOnInsert: expect.objectContaining({
            sessionId: invoice,
            expectedAmount: amount,
            currency: 'VND',
            userId,
            courseId,
            tutorId,
            platformFeePercent: appliedPercent,
            platformFeeVnd: platformFee,
            tutorRevenueVnd: tutorRevenue,
            status: 'pending',
          }),
        },
        { upsert: true, new: true, timestamps: false },
      );
    },
  );

  it('reopens the saved checkout without calling SePay again', async () => {
    const f = fixture();
    const init = sePayRedirect();
    const checkoutUrl = `https://pay-sandbox.sepay.vn/v1/checkout?order_invoice_number=${sessionId}`;
    f.payments.findOneAndUpdate.mockReturnValueOnce(
      f.query({ ...f.payment, checkoutUrl }),
    );
    f.course.priceVnd = 200000;
    await expect(f.service.checkout(String(courseId), user)).resolves.toEqual({
      sessionId,
      checkoutUrl,
      resumed: true,
    });
    expect(init).not.toHaveBeenCalled();
  });

  it('returns the existing invoice for a checkout with an unconfirmed provider response', async () => {
    const f = fixture();
    f.payments.findOneAndUpdate.mockReturnValueOnce(f.query(f.payment));
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Connection lost'));
    await expect(f.service.checkout(String(courseId), user)).resolves.toEqual({
      sessionId,
      checkoutUrl: undefined,
      resumed: true,
    });
    expect(f.payments.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it.each([
    'missing',
    'free',
    'owner',
    'enrolled',
    'legacy',
    'invalid fee',
    'live key',
    'missing IPN key',
  ])('never creates a checkout in the %s case', async (state) => {
    const f = fixture();
    if (state === 'missing') f.courses.findOne.mockResolvedValue(null);
    if (state === 'free') f.course.priceVnd = 0;
    if (state === 'owner') f.course.tutorId = userId;
    if (state === 'enrolled') f.enrolments.exists.mockResolvedValue(true);
    if (state === 'legacy') f.course.currency = 'USD';
    if (state === 'invalid fee') f.course.platformFeePercent = 20;
    if (state === 'live key')
      process.env.SEPAY_SECRET_KEY = 'spsk_live_fixture';
    if (state === 'missing IPN key') delete process.env.SEPAY_IPN_SECRET_KEY;
    const checkout = f.service.checkout(String(courseId), user);
    if (state === 'enrolled')
      await expect(checkout).resolves.toEqual({
        message: 'You are already enrolled.',
      });
    else await expect(checkout).rejects.toThrow();
    expect(f.payments.findOneAndUpdate).not.toHaveBeenCalled();
    expect(f.courses.findOne).toHaveBeenCalledWith({
      _id: String(courseId),
      status: 'published',
    });
  });

  it.each([
    ['missing', CourseNotFoundException, undefined],
    ['free', BadRequestException, 'This course is free.'],
    [
      'owner',
      BadRequestException,
      'Tutors already have access to their own courses.',
    ],
    ['legacy', BadRequestException, 'The course payment settings are invalid.'],
    [
      'invalid fee',
      BadRequestException,
      'The course payment settings are invalid.',
    ],
    [
      'low fee',
      BadRequestException,
      'The course payment settings are invalid.',
    ],
    ['live key', SePayUnavailableException, undefined],
    ['missing merchant', SePayUnavailableException, undefined],
  ] as const)(
    'rejects the %s case with the matching error',
    async (state, error, message) => {
      const f = fixture();
      if (state === 'missing') f.courses.findOne.mockResolvedValue(null);
      if (state === 'free') f.course.priceVnd = 0;
      if (state === 'owner') f.course.tutorId = userId;
      if (state === 'legacy') f.course.currency = 'USD';
      if (state === 'invalid fee') f.course.platformFeePercent = 20;
      if (state === 'low fee') f.course.platformFeePercent = 4;
      if (state === 'live key')
        process.env.SEPAY_SECRET_KEY = 'spsk_live_fixture';
      if (state === 'missing merchant') delete process.env.SEPAY_MERCHANT_ID;
      const checkout = f.service.checkout(String(courseId), user);
      await expect(checkout).rejects.toBeInstanceOf(error);
      if (message) await expect(checkout).rejects.toThrow(message);
      expect(f.payments.findOneAndUpdate).not.toHaveBeenCalled();
    },
  );

  it('recovers the invoice another request created for the same checkout key', async () => {
    const f = fixture();
    const existing = { ...f.payment, checkoutUrl: 'https://sepay.test/saved' };
    f.payments.findOneAndUpdate.mockReturnValueOnce(
      Object.assign(Promise.resolve(null), {
        orFail: () => ({
          catch: (handler: (error: unknown) => unknown) =>
            handler({ code: 11000, keyPattern: { checkoutKey: 1 } }),
        }),
      }) as never,
    );
    f.payments.findOne.mockImplementation(() => f.query(existing));
    const init = sePayRedirect();
    await expect(f.service.checkout(String(courseId), user)).resolves.toEqual({
      sessionId,
      checkoutUrl: 'https://sepay.test/saved',
      resumed: true,
    });
    expect(f.payments.findOne).toHaveBeenCalledWith({
      checkoutKey: `${userId}:${courseId}`,
    });
    expect(init).not.toHaveBeenCalled();
  });

  it('does not call SePay when another request holds the initialization claim', async () => {
    const f = fixture();
    f.payments.findOneAndUpdate.mockReturnValueOnce(f.query(f.payment));
    f.payments.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const init = sePayRedirect();
    await expect(f.service.checkout(String(courseId), user)).resolves.toEqual({
      sessionId,
      checkoutUrl: undefined,
      resumed: true,
    });
    expect(init).not.toHaveBeenCalled();
  });

  it('reloads the payment when saving the checkout link finds no claimed row', async () => {
    const f = fixture();
    const reloaded = {
      ...f.payment,
      checkoutUrl: 'https://sepay.test/from-reload',
    };
    f.payments.findOneAndUpdate
      .mockReturnValueOnce(f.query(f.payment))
      .mockResolvedValueOnce(null as never);
    Object.assign(f.payments, {
      findById: jest.fn(() => f.query(reloaded)),
    });
    sePayRedirect();
    await expect(f.service.checkout(String(courseId), user)).resolves.toEqual({
      sessionId,
      checkoutUrl: 'https://sepay.test/from-reload',
      resumed: true,
    });
  });

  it.each([undefined, 'wrong', 'sepay-test-ipn-kex'])(
    'rejects invalid IPN authentication (%s)',
    async (secret) => {
      const f = fixture();
      await expect(
        f.service.fulfilSePayIpn(f.body, secret),
      ).rejects.toMatchObject({
        code: 'SEPAY_IPN_UNAUTHORIZED',
      });
      expect(f.connection.transaction).not.toHaveBeenCalled();
    },
  );

  it('fails closed without a configured IPN secret', async () => {
    const f = fixture();
    delete process.env.SEPAY_IPN_SECRET_KEY;
    await expect(f.fulfil()).rejects.toMatchObject({
      code: 'SEPAY_UNAVAILABLE',
    });
    expect(f.connection.transaction).not.toHaveBeenCalled();
  });

  it.each([
    'order currency',
    'transaction currency',
    'order amount',
    'transaction amount',
    'status',
    'malformed amount',
  ])('rejects a mismatched %s before writing', async (input) => {
    const f = fixture();
    if (input === 'order currency') f.body.order.order_currency = 'USD';
    if (input === 'transaction currency')
      f.body.transaction.transaction_currency = 'USD';
    if (input === 'order amount') f.body.order.order_amount = '99999.00';
    if (input === 'transaction amount')
      f.body.transaction.transaction_amount = '99999';
    if (input === 'status') f.body.transaction.transaction_status = 'PENDING';
    if (input === 'malformed amount')
      f.body.transaction.transaction_amount = '100000.50';
    await expect(f.fulfil()).rejects.toThrow();
    expect(f.payments.updateOne).not.toHaveBeenCalled();
    expect(f.enrolments.updateOne).not.toHaveBeenCalled();
    expect(f.notifications.createNotification).not.toHaveBeenCalled();
  });

  it.each(['other event', 'foreign invoice', 'no payment'])(
    'acknowledges %s without writing',
    async (input) => {
      const f = fixture();
      if (input === 'other event')
        f.body.notification_type = 'TRANSACTION_VOID';
      if (input === 'foreign invoice')
        f.body.order.order_invoice_number = 'other-app-123';
      if (input === 'no payment')
        f.payments.findOne.mockReturnValue(f.query(null));
      await expect(f.fulfil()).resolves.toEqual({ received: true });
      expect(f.payments.updateOne).not.toHaveBeenCalled();
      expect(f.enrolments.updateOne).not.toHaveBeenCalled();
      expect(f.notifications.createNotification).not.toHaveBeenCalled();
    },
  );

  it('commits payment and enrolment together before notifying both recipients', async () => {
    const f = fixture();
    await expect(f.fulfil()).resolves.toEqual({ received: true });
    expect(f.events).toEqual([
      'begin',
      'commit',
      'notification',
      'notification',
    ]);
    expect(f.payments.updateOne).toHaveBeenCalledWith(
      { _id: id, status: 'pending' },
      { $set: { status: 'paid', eventId: 'sepay:test-transfer' } },
      { session: f.session },
    );
    expect(f.enrolments.updateOne).toHaveBeenCalledWith(
      { userId, courseId },
      { $setOnInsert: { userId, courseId, source: 'paid' } },
      { upsert: true, session: f.session },
    );
    expect(f.notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'COURSE_ENROLLED',
        title: 'A learner purchased your course',
        recipientId: String(tutorId),
        dedupeKey: `course-enrolled:${courseId}:${userId}`,
        metadata: { source: 'paid' },
      }),
    );
  });

  it('retries the same deduplicated notifications on replay without rewriting payment or enrolment', async () => {
    const f = fixture();
    await f.fulfil();
    const delivery = f.notifications.createNotification.mock.calls.slice();
    f.notifications.createNotification.mockClear();
    f.payments.updateOne.mockClear();
    f.enrolments.updateOne.mockClear();
    f.payment.status = 'paid';
    f.payment.eventId = 'sepay:test-transfer';
    await expect(f.fulfil()).resolves.toEqual({
      received: true,
      duplicate: true,
    });
    expect(f.notifications.createNotification.mock.calls).toEqual(delivery);
    expect(f.payments.updateOne).not.toHaveBeenCalled();
    expect(f.enrolments.updateOne).not.toHaveBeenCalled();
  });

  it('does not notify after losing a write', async () => {
    const f = fixture();
    f.payments.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(f.fulfil()).resolves.toEqual({ received: true });
    expect(f.enrolments.updateOne).not.toHaveBeenCalled();
    expect(f.notifications.createNotification).not.toHaveBeenCalled();
  });

  it('reports a different transaction on a paid invoice as a conflict', async () => {
    const f = fixture();
    f.payment.status = 'paid';
    f.payment.eventId = 'sepay:previous-transfer';
    await expect(f.fulfil()).rejects.toMatchObject({ status: 409 });
    expect(f.enrolments.updateOne).not.toHaveBeenCalled();
    expect(f.notifications.createNotification).not.toHaveBeenCalled();
  });

  it('propagates enrolment failure without committing or notifying', async () => {
    const f = fixture();
    const error = new Error('enrolment write failed');
    f.enrolments.updateOne.mockRejectedValue(error);
    await expect(f.fulfil()).rejects.toBe(error);
    expect(f.events).toEqual(['begin']);
  });

  it('exposes payment status only by the signed-in owner and checks enrolment', async () => {
    const f = fixture();
    f.enrolments.exists.mockResolvedValue(true);
    await expect(f.service.paymentStatus(sessionId, user)).resolves.toEqual({
      status: 'pending',
      enrolled: true,
      courseId: String(courseId),
    });
    expect(f.payments.findOne).toHaveBeenCalledWith({
      sessionId,
      userId: user.id,
    });
    expect(f.enrolments.exists).toHaveBeenCalledWith({
      userId: user.id,
      courseId,
    });
    f.payments.findOne.mockReturnValue(f.query(null));
    await expect(
      f.service.paymentStatus(sessionId, { ...user, id: String(tutorId) }),
    ).rejects.toMatchObject({
      code: 'PAYMENT_NOT_FOUND',
    });
  });

  it.each(['CANCELLED', 'CAPTURED', '404', 'timeout'])(
    'releases the checkout key only after a verified cancellation (%s)',
    async (orderStatus) => {
      const f = fixture();
      const fetch = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(new Response(null, { status: 409 }));
      if (orderStatus === 'timeout')
        fetch.mockRejectedValueOnce(new Error('timeout'));
      else if (orderStatus === '404')
        fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
      else
        fetch.mockResolvedValueOnce(
          Response.json({
            data: {
              order_invoice_number: sessionId,
              order_status: orderStatus,
            },
          }),
        );
      await f.service.cancelCheckout(sessionId, user);
      if (orderStatus === 'CANCELLED') {
        expect(f.payments.updateOne).toHaveBeenCalledWith(
          { _id: id, status: 'pending' },
          {
            $set: { status: 'cancelled' },
            $unset: { checkoutKey: 1, checkoutUrl: 1, checkoutInitUntil: 1 },
          },
        );
      } else expect(f.payments.updateOne).not.toHaveBeenCalled();
    },
  );
});
