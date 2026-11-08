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
      status: 'published',
    });
    const id = new Types.ObjectId();
    const payment = await payments.create({
      _id: id,
      userId,
      courseId: course._id,
      tutorId: course.tutorId,
      sessionId: `CN-${id}`,
      expectedAmount: 100000,
      currency: 'VND',
      platformFeePercent: 10,
      platformFeeVnd: 10000,
      tutorRevenueVnd: 90000,
      status: 'pending',
    });
    const service = app.get(CoursePaymentService);
    const ipnSecret = 'sepay-fixture-ipn-secret';
    process.env.SEPAY_IPN_SECRET_KEY = ipnSecret;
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
    assert.deepEqual(await fulfil(), { received: true });
    const paid = await payments.findById(payment._id).lean();
    assert.equal(paid?.status, 'paid');
    assert.equal(paid?.eventId, 'sepay:transfer-fixture');
    assert.equal(paid?.platformFeeVnd, 10000);
    assert.equal(paid?.tutorRevenueVnd, 90000);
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
      'PASS: replay preserves one enrolment and one persisted notification per recipient.',
    );
  } finally {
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
