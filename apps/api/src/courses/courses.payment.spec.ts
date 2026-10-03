import { Types } from 'mongoose';
import {
  PaymentAmountMismatchException,
  PaymentNotCompletedException,
  StripeSignatureVerificationException,
} from '../common/exceptions';
import { CoursePaymentService } from './services/course-payment.service';
import { CourseUploadService } from './services/course-upload.service';
import { LearningService } from './services/courses.service';
import { EnrolmentService } from './services/enrolment.service';

const checkoutEvent = (payment: {
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  expectedAmount: number;
  currency: string;
}) => ({
  id: 'evt_1',
  type: 'checkout.session.completed',
  data: {
    object: {
      id: 'cs_1',
      payment_status: 'paid',
      amount_total: payment.expectedAmount,
      currency: payment.currency.toLowerCase(),
      metadata: {
        userId: payment.userId.toString(),
        courseId: payment.courseId.toString(),
      },
    },
  },
});

describe('Stripe webhook fulfilment', () => {
  const tutorId = new Types.ObjectId();
  const payment = {
    _id: new Types.ObjectId(),
    userId: new Types.ObjectId(),
    courseId: new Types.ObjectId(),
    expectedAmount: 2500,
    currency: 'USD',
    status: 'pending',
  };
  const payments = {
    findOne: jest.fn(),
    updateOne: jest.fn(),
  };
  const enrolments = { updateOne: jest.fn() };
  const courses = { findById: jest.fn() };
  const session = { id: 'mongo-session' };
  const connection = {
    transaction: jest.fn(async (work: (value: unknown) => Promise<void>) =>
      work(session),
    ),
  };
  const notifications = { createNotification: jest.fn() };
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

  beforeEach(() => {
    jest.clearAllMocks();
    payments.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue({ ...payment }),
    });
    payments.updateOne.mockResolvedValue({ modifiedCount: 1 });
    enrolments.updateOne.mockResolvedValue({ upsertedCount: 1 });
    courses.findById.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue({ tutorId }),
    });
    notifications.createNotification.mockResolvedValue(undefined);
    jest
      .spyOn(
        (service as unknown as { coursePayments: CoursePaymentService })
          .coursePayments as never,
        'stripe' as never,
      )
      .mockReturnValue({
        webhooks: { constructEvent: () => checkoutEvent(payment) },
      } as never);
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  });

  afterEach(() => jest.restoreAllMocks());

  it('updates payment and enrolment in the same Mongo transaction', async () => {
    await expect(
      service.fulfilStripeWebhook(Buffer.from('event'), 'signature'),
    ).resolves.toEqual({ received: true });

    expect(payments.updateOne).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { session },
    );
    expect(enrolments.updateOne).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { upsert: true, session },
    );
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: payment.userId.toString(),
        entityId: payment.courseId.toString(),
      }),
    );
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: tutorId.toString(),
        actorId: payment.userId.toString(),
        type: 'COURSE_ENROLLED',
        entityId: payment.courseId.toString(),
        metadata: { source: 'paid' },
      }),
    );
  });

  it('does not notify the tutor when the enrolment already exists', async () => {
    enrolments.updateOne.mockResolvedValue({ upsertedCount: 0 });

    await service.fulfilStripeWebhook(Buffer.from('event'), 'signature');

    expect(courses.findById).not.toHaveBeenCalled();
    expect(notifications.createNotification).toHaveBeenCalledTimes(1);
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'PAYMENT_SUCCESS' }),
    );
  });

  it('rejects checkout data that does not match the stored amount', async () => {
    jest
      .spyOn(
        (service as unknown as { coursePayments: CoursePaymentService })
          .coursePayments as never,
        'stripe' as never,
      )
      .mockReturnValue({
        webhooks: {
          constructEvent: () => ({
            ...checkoutEvent(payment),
            data: {
              object: {
                ...checkoutEvent(payment).data.object,
                amount_total: 1,
              },
            },
          }),
        },
      } as never);
    await expect(
      service.fulfilStripeWebhook(Buffer.from('event'), 'signature'),
    ).rejects.toBeInstanceOf(PaymentAmountMismatchException);
    expect(enrolments.updateOne).not.toHaveBeenCalled();
  });

  it('does not enrol a customer until Stripe reports the payment as paid', async () => {
    jest
      .spyOn(
        (service as unknown as { coursePayments: CoursePaymentService })
          .coursePayments as never,
        'stripe' as never,
      )
      .mockReturnValue({
        webhooks: {
          constructEvent: () => ({
            ...checkoutEvent(payment),
            data: {
              object: {
                ...checkoutEvent(payment).data.object,
                payment_status: 'unpaid',
              },
            },
          }),
        },
      } as never);

    await expect(
      service.fulfilStripeWebhook(Buffer.from('event'), 'signature'),
    ).rejects.toBeInstanceOf(PaymentNotCompletedException);
    expect(enrolments.updateOne).not.toHaveBeenCalled();
  });

  it('preserves the Stripe SDK error when signature verification fails', async () => {
    const cause = new Error('signature mismatch');
    jest
      .spyOn(
        (service as unknown as { coursePayments: CoursePaymentService })
          .coursePayments as never,
        'stripe' as never,
      )
      .mockReturnValue({
        webhooks: {
          constructEvent: () => {
            throw cause;
          },
        },
      } as never);

    const result = service.fulfilStripeWebhook(
      Buffer.from('event'),
      'invalid-signature',
    );

    await expect(result).rejects.toBeInstanceOf(
      StripeSignatureVerificationException,
    );
    await expect(result).rejects.toMatchObject({ cause });
  });
});
