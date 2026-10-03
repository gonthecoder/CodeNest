import { Types } from 'mongoose';
import { CoursePaymentService } from './services/course-payment.service';
import { CourseUploadService } from './services/course-upload.service';
import { LearningService } from './services/courses.service';
import { EnrolmentService } from './services/enrolment.service';

describe('Course payment boundary contracts', () => {
  const user = {
    id: new Types.ObjectId().toString(),
    role: 'student' as const,
    email: 'learner@example.test',
  };
  const tutorId = new Types.ObjectId();
  const courseId = new Types.ObjectId();
  let environment: Record<string, string | undefined>;
  beforeEach(() => {
    environment = {
      STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
      WEB_ORIGIN: process.env.WEB_ORIGIN,
    };
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_refactor_test';
    process.env.WEB_ORIGIN = 'http://refactor-web.example.test';
  });
  afterEach(() => {
    jest.restoreAllMocks();
    for (const [key, value] of Object.entries(environment))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  });
  function fixture() {
    const payment = {
      _id: new Types.ObjectId(),
      userId: new Types.ObjectId(user.id),
      courseId,
      expectedAmount: 2500,
      currency: 'USD',
      status: 'pending',
      eventId: '',
    };
    const checkout = {
      id: 'cs_contract',
      payment_status: 'paid',
      amount_total: 2500,
      currency: 'usd' as string | undefined,
      metadata: { userId: user.id, courseId: courseId.toString() } as Record<
        string,
        string
      > | null,
    };
    const event = {
      id: 'evt_contract',
      type: 'checkout.session.completed',
      data: { object: checkout },
    };
    const course = {
      _id: courseId,
      tutorId,
      title: 'Server course title',
      priceCents: 2500,
      currency: 'USD',
    };
    const query = (value: unknown) =>
      Object.assign(Promise.resolve(value), {
        session: jest.fn().mockResolvedValue(value),
      });
    const payments = {
      findOne: jest.fn().mockImplementation(() => query(payment)),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    const enrolments = {
      exists: jest.fn().mockResolvedValue(false),
      updateOne: jest.fn().mockResolvedValue({ upsertedCount: 1 }),
    };
    const courses = {
      findOne: jest.fn().mockResolvedValue(course),
      findById: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue({ tutorId }),
      }),
    };
    const session = { id: 'transaction' };
    const events: string[] = [];
    const connection = {
      transaction: jest.fn(
        async (work: (session: unknown) => Promise<void>) => {
          events.push('begin');
          await work(session);
          events.push('commit');
        },
      ),
    };
    const notifications = {
      createNotification: jest.fn().mockImplementation(async () => {
        events.push('notification');
      }),
    };
    const service = new LearningService(
      courses as never,
      {} as never,
      {} as never,
      {} as never,
      notifications as never,
      {} as never,
      new CourseUploadService(
        courses as never,
        {} as never,
        new EnrolmentService(
          courses as never,
          enrolments as never,
          {} as never,
          notifications as never,
        ),
      ),
      new EnrolmentService(
        courses as never,
        enrolments as never,
        {} as never,
        notifications as never,
      ),
      new CoursePaymentService(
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
      ),
    );
    const create = jest.fn().mockResolvedValue({
      id: 'cs_contract',
      url: 'https://checkout.example.test/session',
    });
    const constructEvent = jest.fn().mockImplementation(() => event);
    const stripe = jest
      .spyOn(
        (service as unknown as { coursePayments: CoursePaymentService })
          .coursePayments as never,
        'stripe' as never,
      )
      .mockReturnValue({
        checkout: { sessions: { create } },
        webhooks: { constructEvent },
      } as never);
    const fulfil = () =>
      service.fulfilStripeWebhook(Buffer.from('event'), 'signature');
    return {
      payment,
      checkout,
      event,
      course,
      query,
      payments,
      enrolments,
      courses,
      session,
      connection,
      notifications,
      service,
      create,
      constructEvent,
      stripe,
      fulfil,
      events,
    };
  }

  it.each(['eur', undefined])(
    'rejects currency %s before writes',
    async (currency) => {
      const f = fixture();
      f.checkout.currency = currency;
      await expect(f.fulfil()).rejects.toMatchObject({
        code: 'PAYMENT_CURRENCY_MISMATCH',
        details: {
          expectedCurrency: 'USD',
          receivedCurrency: currency?.toUpperCase() ?? null,
        },
      });
      expect(f.payments.updateOne).not.toHaveBeenCalled();
      expect(f.enrolments.updateOne).not.toHaveBeenCalled();
      expect(f.notifications.createNotification).not.toHaveBeenCalled();
    },
  );
  it.each(['courseId', 'userId', 'missing'])(
    'rejects mismatched metadata: %s',
    async (key) => {
      const f = fixture();
      if (key === 'missing') f.checkout.metadata = null;
      else f.checkout.metadata![key] = new Types.ObjectId().toString();
      await expect(f.fulfil()).rejects.toMatchObject({
        code: 'PAYMENT_METADATA_MISMATCH',
      });
      expect(f.payments.updateOne).not.toHaveBeenCalled();
      expect(f.enrolments.updateOne).not.toHaveBeenCalled();
      expect(f.notifications.createNotification).not.toHaveBeenCalled();
    },
  );
  it('rejects a completed session without a stored payment', async () => {
    const f = fixture();
    f.payments.findOne.mockReturnValue(f.query(null));
    await expect(f.fulfil()).rejects.toMatchObject({
      code: 'PAYMENT_NOT_FOUND',
    });
    expect(f.enrolments.updateOne).not.toHaveBeenCalled();
    expect(f.notifications.createNotification).not.toHaveBeenCalled();
  });
  it.each([
    { raw: undefined, signature: 'signature' },
    { raw: Buffer.from('event'), signature: undefined },
  ])('requires raw body and signature: %j', async ({ raw, signature }) => {
    const f = fixture();
    await expect(
      f.service.fulfilStripeWebhook(raw, signature),
    ).rejects.toMatchObject({ code: 'STRIPE_SIGNATURE_INVALID' });
    expect(f.constructEvent).not.toHaveBeenCalled();
    expect(f.connection.transaction).not.toHaveBeenCalled();
  });
  it('requires the webhook secret before processing', async () => {
    const f = fixture();
    process.env.STRIPE_WEBHOOK_SECRET = '';
    await expect(f.fulfil()).rejects.toMatchObject({
      code: 'STRIPE_UNAVAILABLE',
    });
    expect(f.constructEvent).not.toHaveBeenCalled();
    expect(f.connection.transaction).not.toHaveBeenCalled();
  });
  it.each(['already paid', 'same event'])(
    'replays %s without another write/enrolment but retries the learner notification',
    async (replay) => {
      const f = fixture();
      if (replay === 'already paid') f.payment.status = 'paid';
      else f.payment.eventId = f.event.id;
      f.checkout.amount_total = 1;
      await expect(f.fulfil()).resolves.toEqual({
        received: true,
        duplicate: true,
      });
      expect(f.payments.updateOne).not.toHaveBeenCalled();
      expect(f.enrolments.updateOne).not.toHaveBeenCalled();
      expect(f.courses.findById).not.toHaveBeenCalled();
      expect(f.notifications.createNotification).toHaveBeenCalledTimes(1);
      expect(f.notifications.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'PAYMENT_SUCCESS',
          dedupeKey: 'payment-success:evt_contract',
        }),
      );
    },
  );
  it('returns duplicate without notifications when the conditional payment write loses', async () => {
    const f = fixture();
    f.payments.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(f.fulfil()).resolves.toEqual({
      received: true,
      duplicate: true,
    });
    expect(f.enrolments.updateOne).not.toHaveBeenCalled();
    expect(f.notifications.createNotification).not.toHaveBeenCalled();
  });
  it('sends learner then tutor notifications only after the transaction completes', async () => {
    const f = fixture();
    await expect(f.fulfil()).resolves.toEqual({ received: true });
    expect(f.events).toEqual([
      'begin',
      'commit',
      'notification',
      'notification',
    ]);
    expect(f.payments.updateOne).toHaveBeenCalledWith(
      { _id: f.payment._id, status: 'pending' },
      { $set: { status: 'paid', eventId: f.event.id } },
      { session: f.session },
    );
    expect(f.enrolments.updateOne).toHaveBeenCalledWith(
      { userId: f.payment.userId, courseId },
      { $setOnInsert: { userId: f.payment.userId, courseId, source: 'paid' } },
      { upsert: true, session: f.session },
    );
    expect(
      f.notifications.createNotification.mock.calls.map((call) => call[0].type),
    ).toEqual(['PAYMENT_SUCCESS', 'COURSE_ENROLLED']);
  });
  it('propagates enrolment failure without notification or a completed transaction', async () => {
    const f = fixture();
    const error = new Error('enrolment write failed');
    f.enrolments.updateOne.mockRejectedValue(error);
    await expect(f.fulfil()).rejects.toBe(error);
    expect(f.events).toEqual(['begin']);
    expect(f.notifications.createNotification).not.toHaveBeenCalled();
  });
  it('propagates learner-notification failure after commit without notifying the tutor', async () => {
    const f = fixture();
    const error = new Error('notification failed');
    f.notifications.createNotification.mockRejectedValue(error);
    await expect(f.fulfil()).rejects.toBe(error);
    expect(f.events).toEqual(['begin', 'commit']);
    expect(f.enrolments.updateOne).toHaveBeenCalledTimes(1);
    expect(f.courses.findById).not.toHaveBeenCalled();
  });
  it.each([
    { status: 'pending', modified: 1, sameEvent: false, notify: true },
    { status: 'pending', modified: 0, sameEvent: false, notify: false },
    { status: 'paid', modified: 0, sameEvent: false, notify: false },
    { status: 'failed', modified: 0, sameEvent: true, notify: true },
    { status: 'failed', modified: 0, sameEvent: false, notify: false },
  ])(
    'preserves expired event status=$status modified=$modified sameEvent=$sameEvent',
    async ({ status, modified, sameEvent, notify }) => {
      const f = fixture();
      f.event.type = 'checkout.session.expired';
      f.payment.status = status;
      f.payment.eventId = sameEvent ? f.event.id : 'other';
      f.payments.updateOne.mockResolvedValue({ modifiedCount: modified });
      await expect(f.fulfil()).resolves.toEqual({ received: true });
      expect(f.payments.updateOne).toHaveBeenCalledWith(
        { _id: f.payment._id, status: 'pending' },
        { $set: { status: 'failed', eventId: f.event.id } },
      );
      expect(f.notifications.createNotification).toHaveBeenCalledTimes(
        notify ? 1 : 0,
      );
      if (notify)
        expect(f.notifications.createNotification).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'PAYMENT_FAILED',
            dedupeKey: 'payment-failed:evt_contract',
          }),
        );
      expect(f.connection.transaction).not.toHaveBeenCalled();
      expect(f.enrolments.updateOne).not.toHaveBeenCalled();
    },
  );
  it('acknowledges expired events without a payment and unrelated event types', async () => {
    const f = fixture();
    f.event.type = 'checkout.session.expired';
    f.payments.findOne.mockReturnValue(f.query(null));
    await expect(f.fulfil()).resolves.toEqual({ received: true });
    expect(f.payments.updateOne).not.toHaveBeenCalled();
    f.payments.findOne.mockClear();
    f.event.type = 'customer.created';
    await expect(f.fulfil()).resolves.toEqual({ received: true });
    expect(f.payments.findOne).not.toHaveBeenCalled();
    expect(f.connection.transaction).not.toHaveBeenCalled();
    expect(f.notifications.createNotification).not.toHaveBeenCalled();
  });
  it('uses server amount, currency, title and metadata for checkout and pending persistence', async () => {
    const f = fixture();
    await expect(
      f.service.checkout(courseId.toString(), user),
    ).resolves.toEqual({
      checkoutUrl: 'https://checkout.example.test/session',
    });
    expect(f.create).toHaveBeenCalledWith({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: { name: 'Server course title' },
            unit_amount: 2500,
          },
          quantity: 1,
        },
      ],
      success_url:
        'http://refactor-web.example.test/checkout/success?session_id={CHECKOUT_SESSION_ID}',
      cancel_url: `http://refactor-web.example.test/courses/${courseId}`,
      metadata: { courseId: courseId.toString(), userId: user.id },
    });
    expect(f.payments.updateOne).toHaveBeenCalledWith(
      { sessionId: 'cs_contract' },
      {
        $setOnInsert: {
          userId: new Types.ObjectId(user.id),
          courseId,
          sessionId: 'cs_contract',
          expectedAmount: 2500,
          currency: 'USD',
          status: 'pending',
        },
      },
      { upsert: true },
    );
  });
  it.each(['missing', 'free', 'owner', 'enrolled'])(
    'preserves checkout rejection/short circuit: %s',
    async (state) => {
      const f = fixture();
      if (state === 'missing') f.courses.findOne.mockResolvedValue(null);
      if (state === 'free') f.course.priceCents = 0;
      if (state === 'owner') f.course.tutorId = new Types.ObjectId(user.id);
      if (state === 'enrolled') f.enrolments.exists.mockResolvedValue(true);
      const checkout = f.service.checkout(courseId.toString(), user);
      if (state === 'missing')
        await expect(checkout).rejects.toMatchObject({
          code: 'COURSE_NOT_FOUND',
        });
      else if (state === 'free')
        await expect(checkout).rejects.toThrow('This course is free.');
      else if (state === 'owner')
        await expect(checkout).rejects.toThrow(
          'Tutors already have access to their own courses.',
        );
      else
        await expect(checkout).resolves.toEqual({
          message: 'You are already enrolled.',
        });
      expect(f.create).not.toHaveBeenCalled();
      expect(f.payments.updateOne).not.toHaveBeenCalled();
      expect(f.courses.findOne).toHaveBeenCalledWith({
        _id: courseId.toString(),
        status: 'published',
      });
    },
  );
  it('returns only the requesting user payment status and actual enrolment state', async () => {
    const f = fixture();
    f.enrolments.exists.mockResolvedValue(true);
    await expect(f.service.paymentStatus('cs_contract', user)).resolves.toEqual(
      { status: 'pending', enrolled: true, courseId: courseId.toString() },
    );
    expect(f.payments.findOne).toHaveBeenCalledWith({
      sessionId: 'cs_contract',
      userId: user.id,
    });
    expect(f.enrolments.exists).toHaveBeenCalledWith({
      userId: user.id,
      courseId,
    });
    f.payments.findOne.mockReturnValue(f.query(null));
    f.enrolments.exists.mockClear();
    await expect(
      f.service.paymentStatus('cs_contract', {
        ...user,
        id: new Types.ObjectId().toString(),
      }),
    ).rejects.toMatchObject({ code: 'PAYMENT_NOT_FOUND' });
    expect(f.enrolments.exists).not.toHaveBeenCalled();
  });
});
