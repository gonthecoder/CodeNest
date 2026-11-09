import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Model, Types, createConnection } from 'mongoose';
import { strict as assert } from 'node:assert';
import { AppModule } from '../app.module';
import { NotificationsGateway } from '../notifications/notifications.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { Notification } from '../notifications/schemas/notification.schema';
import { Course } from './schemas/course.schema';
import { Enrolment } from './schemas/enrolment.schema';
import { Payment } from './schemas/payment.schema';
import { CoursePaymentService } from './services/course-payment.service';
import { confirmedSandboxPayment } from './utils/sandbox-payment-revenue';
import { courseCheckoutKey } from './utils/sepay-checkout';

// Standalone integration check: requires an explicitly selected disposable replica set.
// It is outside Jest's unit-test naming pattern and never silently skips.
async function main() {
  const uri = process.env.REFACTOR_TEST_MONGODB_URI;
  assert(
    uri,
    'REFACTOR_TEST_MONGODB_URI is required for the transaction check.',
  );
  const target = new URL(uri);
  assert(
    ['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname),
    'The integration database must be on loopback.',
  );
  assert(
    target.pathname.startsWith('/codenest_refactor_test_'),
    'The selected database must be explicitly disposable.',
  );
  const databaseName = `codenest_refactor_transaction_${process.pid}_${Date.now()}`;
  target.pathname = `/${databaseName}`;
  const connection = await createConnection(target.toString(), {
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 10000,
  }).asPromise();
  const originalFetch = globalThis.fetch;
  let app: TestingModule | undefined;
  try {
    assert(connection.db);
    assert(
      (await connection.db.admin().command({ hello: 1 })).setName,
      'A replica set is required; standalone MongoDB is insufficient.',
    );
    let deliveries = 0;
    app = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getConnectionToken())
      .useValue(connection)
      .overrideProvider(NotificationsGateway)
      .useValue({ emitToUser: () => deliveries++ })
      .compile();
    await app.init();
    const payments = app.get<Model<Payment>>(getModelToken(Payment.name));
    const enrolments = app.get<Model<Enrolment>>(getModelToken(Enrolment.name));
    const courses = app.get<Model<Course>>(getModelToken(Course.name));
    const notices = app.get<Model<Notification>>(
      getModelToken(Notification.name),
    );
    const notifications = app.get(NotificationsService);
    const createNotification =
      notifications.createNotification.bind(notifications);
    notifications.createNotification = async (input) => {
      // Read without a session to prove the writes committed before delivery.
      assert.equal(await payments.countDocuments({ status: 'paid' }), 1);
      assert.equal(await enrolments.countDocuments({ source: 'paid' }), 1);
      return createNotification(input);
    };
    await payments.createCollection();
    await payments.createIndexes();
    await courses.createCollection();
    await notices.createCollection();
    await notices.createIndexes();
    // A server-side insert rejection proves rollback rather than a mock transaction.
    await connection.db.createCollection(enrolments.collection.name, {
      validator: {
        $jsonSchema: { required: ['deliberateIntegrationFailure'] },
      },
    });
    await enrolments.createIndexes();
    const userId = new Types.ObjectId();
    const course = await courses.create({
      tutorId: new Types.ObjectId(),
      title: 'Transaction fixture',
      summary: 'Disposable integration fixture',
      description: 'No user data or external providers are involved.',
      tagIds: [],
      difficulty: 'beginner',
      priceVnd: 100000,
      currency: 'VND',
      status: 'published',
    });
    const service = app.get(CoursePaymentService);
    const ipnSecret = 'sepay-fixture-ipn-secret';
    Object.assign(process.env, {
      SEPAY_MERCHANT_ID: 'sandbox-fixture-merchant',
      SEPAY_SECRET_KEY: 'spsk_test_checkout_fixture',
      SEPAY_IPN_SECRET_KEY: ipnSecret,
      SEPAY_CALLBACK_ORIGIN: 'https://callback.example.test',
    });
    let initCount = 0;
    let failInit = false;
    let confirmedCancel = false;
    globalThis.fetch = async (input, options) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/checkout/init')) {
        initCount++;
        if (failInit) throw new Error('Deliberate init timeout');
        const form = options?.body as URLSearchParams;
        return new Response(null, {
          status: 302,
          headers: {
            location: `https://pay-sandbox.sepay.vn/v1/checkout?order_invoice_number=${form.get('order_invoice_number')}`,
          },
        });
      }
      if (url.pathname.endsWith('/cancel') && confirmedCancel)
        return new Response(null, { status: 200 });
      throw new Error('Deliberate cancellation timeout');
    };
    const learner = {
      id: String(userId),
      role: 'student' as const,
      email: 'learner@example.test',
    };
    const checkout = (buyer = learner) =>
      service.checkout(String(course._id), buyer);
    const [first, second] = await Promise.all([checkout(), checkout()]);
    assert(first.sessionId);
    assert.equal(first.sessionId, second.sessionId);
    assert.equal(initCount, 1);
    assert.equal(await payments.countDocuments(), 1);
    const payment = await payments
      .findOne({ sessionId: first.sessionId })
      .orFail();
    assert(payment.checkoutUrl);
    assert.equal((await checkout()).checkoutUrl, payment.checkoutUrl);
    console.log(
      'PASS: concurrent checkouts share one invoice and one SePay init.',
    );

    const payload = {
      notification_type: 'ORDER_PAID',
      order: {
        order_invoice_number: payment.sessionId,
        order_status: 'CAPTURED',
        order_amount: '100000.00',
        order_currency: 'VND',
      },
      transaction: {
        transaction_id: 'transfer-fixture',
        transaction_type: 'PAYMENT',
        transaction_status: 'APPROVED',
        transaction_amount: '100000',
        transaction_currency: 'VND',
      },
    };
    const fulfil = () => service.fulfilSePayIpn(payload, ipnSecret);
    await assert.rejects(fulfil(), (error) =>
      Boolean(
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 121,
      ),
    );
    const rolledBack = await payments.findById(payment._id).lean();
    assert(rolledBack);
    assert.equal(rolledBack.status, 'pending');
    assert.equal(rolledBack.eventId, undefined);
    assert.equal(await enrolments.countDocuments(), 0);
    assert.equal(await notices.countDocuments(), 0);
    console.log(
      'PASS: a real MongoDB enrolment insert failure rolls back the payment write and emits no notification.',
    );

    await connection.db.command({
      collMod: enrolments.collection.name,
      validator: {},
    });
    const deliveriesByRequest = await Promise.all([fulfil(), fulfil()]);
    assert.equal(
      deliveriesByRequest.filter((result) => result.duplicate).length,
      1,
    );
    const paid = await payments.findById(payment._id).lean();
    assert.equal(paid?.status, 'paid');
    assert.equal(paid?.eventId, 'sepay:transfer-fixture');
    assert.equal(paid?.platformFeeVnd, 10000);
    assert.equal(paid?.tutorRevenueVnd, 90000);
    assert.equal(paid?.checkoutKey, courseCheckoutKey(userId, course._id));
    assert.deepEqual(await checkout(), {
      message: 'You are already enrolled.',
    });
    assert.equal(
      await enrolments.countDocuments({
        userId,
        courseId: course._id,
        source: 'paid',
      }),
      1,
    );
    assert.equal(
      await notices.countDocuments({
        type: 'PAYMENT_SUCCESS',
        recipientId: userId,
      }),
      1,
    );
    assert.equal(
      await notices.countDocuments({
        type: 'COURSE_ENROLLED',
        recipientId: course.tutorId,
      }),
      1,
    );
    assert.equal(deliveries, 2);
    console.log(
      'PASS: payment and enrolment commit together before learner/tutor notifications.',
    );

    assert.deepEqual(await fulfil(), { received: true, duplicate: true });
    assert.equal(await enrolments.countDocuments(), 1);
    assert.equal(await notices.countDocuments(), 2);
    assert.equal(deliveries, 2);
    console.log(
      'PASS: simultaneous and sequential replay preserve one enrolment and one notification per recipient.',
    );

    const other = { ...learner, id: String(new Types.ObjectId()) };
    const cancel = await checkout(other);
    assert(cancel.sessionId);
    assert.equal(
      (await service.cancelCheckout(cancel.sessionId, other)).status,
      'pending',
    );
    assert.equal((await checkout(other)).sessionId, cancel.sessionId);
    confirmedCancel = true;
    assert.equal(
      (await service.cancelCheckout(cancel.sessionId, other)).status,
      'cancelled',
    );
    assert.equal(
      (await service.cancelCheckout(cancel.sessionId, other)).status,
      'cancelled',
    );
    failInit = true;
    const timedOut = await checkout(other);
    assert(timedOut.sessionId);
    assert.notEqual(timedOut.sessionId, cancel.sessionId);
    assert.equal(timedOut.checkoutUrl, undefined);
    await payments.updateOne(
      { sessionId: timedOut.sessionId },
      { $set: { checkoutInitUntil: new Date(0) } },
    );
    failInit = false;
    const recovered = await checkout(other);
    assert.equal(recovered.sessionId, timedOut.sessionId);
    assert(recovered.checkoutUrl);
    console.log(
      'PASS: cancellation releases only a confirmed order and a timeout recovers the same new invoice.',
    );

    await assert.rejects(
      service.fulfilSePayIpn(
        {
          ...payload,
          order: {
            ...payload.order,
            order_invoice_number: recovered.sessionId,
          },
        },
        ipnSecret,
      ),
      (error: unknown) =>
        Boolean(
          error &&
          typeof error === 'object' &&
          'status' in error &&
          error.status === 409,
        ),
    );
    assert.equal(
      (await payments.findOne({ sessionId: recovered.sessionId }))?.status,
      'pending',
    );
    assert.equal(await payments.countDocuments(confirmedSandboxPayment), 1);
    assert.equal(await enrolments.countDocuments(), 1);
    assert.equal(await notices.countDocuments(), 2);
    console.log(
      'PASS: a reused transaction on another invoice is reported as a conflict without adding revenue.',
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (
      connection.db &&
      connection.db.databaseName === databaseName &&
      databaseName.startsWith('codenest_refactor_transaction_')
    )
      await connection.db.dropDatabase();
    if (app) await app.close();
    await connection.close();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
