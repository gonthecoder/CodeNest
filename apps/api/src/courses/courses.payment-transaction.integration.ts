import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Model, Types, createConnection } from 'mongoose';
import { strict as assert } from 'node:assert';
import Stripe from 'stripe';
import { AppModule } from '../app.module';
import { NotificationsService } from '../notifications/notifications.service';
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
    const delivered: string[] = [];
    const notifications = {
      async createNotification(input: { type: string }) {
        // Read without the transaction session: notifications must see committed writes.
        assert.equal(await payments.countDocuments({ status: 'paid' }), 1);
        assert.equal(await enrolments.countDocuments({ source: 'paid' }), 1);
        delivered.push(input.type);
      },
    };
    app = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getConnectionToken())
      .useValue(connection)
      .overrideProvider(NotificationsService)
      .useValue(notifications)
      .compile();
    await app.init();
    const payments = app.get<Model<Payment>>(getModelToken(Payment.name));
    const enrolments = app.get<Model<Enrolment>>(getModelToken(Enrolment.name));
    const courses = app.get<Model<Course>>(getModelToken(Course.name));
    await payments.createCollection();
    await courses.createCollection();
    // A server-side insert rejection proves rollback rather than a mock transaction.
    await connection.db.createCollection(enrolments.collection.name, {
      validator: {
        $jsonSchema: { required: ['deliberateIntegrationFailure'] },
      },
    });
    const userId = new Types.ObjectId();
    const course = await courses.create({
      tutorId: new Types.ObjectId(),
      title: 'Transaction fixture',
      summary: 'Disposable integration fixture',
      description: 'No user data or external providers are involved.',
      tagIds: [],
      difficulty: 'beginner',
      priceCents: 2500,
      status: 'published',
    });
    const payment = await payments.create({
      userId,
      courseId: course._id,
      sessionId: 'cs_transaction_fixture',
      expectedAmount: 2500,
      currency: 'USD',
      status: 'pending',
    });
    const service = app.get(CoursePaymentService);
    process.env.STRIPE_SECRET_KEY = 'sk_test_refactor_offline_fixture';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_refactor_offline_fixture';
    const payload = JSON.stringify({
      id: 'evt_transaction_fixture',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: payment.sessionId,
          payment_status: 'paid',
          amount_total: payment.expectedAmount,
          currency: 'usd',
          metadata: {
            courseId: course._id.toString(),
            userId: userId.toString(),
          },
        },
      },
    });
    const fulfil = () =>
      service.fulfilStripeWebhook(
        Buffer.from(payload),
        Stripe.webhooks.generateTestHeaderString({
          payload,
          secret: process.env.STRIPE_WEBHOOK_SECRET!,
        }),
      );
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
    assert.deepEqual(delivered, []);
    console.log(
      'PASS: a real MongoDB enrolment insert failure rolls back the payment write and emits no notification.',
    );

    await connection.db.command({
      collMod: enrolments.collection.name,
      validator: {},
    });
    assert.deepEqual(await fulfil(), { received: true });
    assert.equal((await payments.findById(payment._id).lean())?.status, 'paid');
    assert.equal(
      (await payments.findById(payment._id).lean())?.eventId,
      'evt_transaction_fixture',
    );
    assert.equal(
      await enrolments.countDocuments({
        userId,
        courseId: course._id,
        source: 'paid',
      }),
      1,
    );
    assert.deepEqual(delivered, ['PAYMENT_SUCCESS', 'COURSE_ENROLLED']);
    console.log(
      'PASS: payment and enrolment commit together before learner/tutor notifications.',
    );

    assert.deepEqual(await fulfil(), { received: true, duplicate: true });
    assert.equal(await enrolments.countDocuments(), 1);
    assert.deepEqual(delivered, [
      'PAYMENT_SUCCESS',
      'COURSE_ENROLLED',
      'PAYMENT_SUCCESS',
    ]);
    console.log(
      'PASS: replay preserves one enrolment and retries only the deduplicated learner-notification request.',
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
