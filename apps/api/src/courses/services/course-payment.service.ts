import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, HydratedDocument, Model, Types } from 'mongoose';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { AuthUser } from '../../common';
import {
  CourseNotFoundException,
  PaymentAmountMismatchException,
  PaymentCurrencyMismatchException,
  PaymentNotCompletedException,
  PaymentNotFoundException,
  SePayIpnAuthenticationException,
  SePayUnavailableException,
} from '../../common/exceptions';
import { sepayCallbackOrigin, sepayConfigured } from '../../config';
import { NotificationsService } from '../../notifications/notifications.service';
import { NotificationType } from '../../notifications/types/notification.types';
import { Course } from '../schemas/course.schema';
import { Enrolment } from '../schemas/enrolment.schema';
import { Payment } from '../schemas/payment.schema';
import {
  cancelSePayCheckout,
  courseCheckoutKey,
  initSePayCheckout,
  sepayInvoicePattern,
} from '../utils/sepay-checkout';
import { EnrolmentService } from './enrolment.service';
import { isDuplicateKeyError } from '../../common/utils/mongo-errors';

const checkoutOutcome = z.enum(['success', 'cancel', 'error']);
const vndAmount = z.union([
  z.number().int().positive().safe(),
  z
    .string()
    .regex(/^\d+(?:\.0+)?$/)
    .transform(Number)
    .pipe(z.number().int().positive().safe()),
]);
const ipnEvent = z.object({ notification_type: z.string().min(1) });
const ipnInvoice = z.object({
  order: z.object({ order_invoice_number: z.string().min(1) }),
});
const paidIpn = z.object({
  order: z.object({
    order_status: z.string(),
    order_currency: z.string(),
    order_amount: vndAmount,
  }),
  transaction: z.object({
    transaction_id: z.string().trim().min(1).max(128),
    transaction_type: z.string(),
    transaction_status: z.string(),
    transaction_currency: z.string(),
    transaction_amount: vndAmount,
  }),
});

type CourseDocument = HydratedDocument<Course>;
type PaymentDocument = HydratedDocument<Payment>;
type PaymentSplit = ReturnType<typeof paymentSplit>;
type SePayCredentials = ReturnType<typeof sepayCredentials>;

/** Validates the stored price and fee, then splits the amount with integer VND arithmetic. */
function paymentSplit(
  course: Pick<Course, 'currency' | 'priceVnd' | 'platformFeePercent'>,
) {
  const expectedAmount = course.priceVnd;
  const platformFeePercent = course.platformFeePercent ?? 10;
  if (
    course.currency !== 'VND' ||
    typeof expectedAmount !== 'number' ||
    !Number.isSafeInteger(expectedAmount) ||
    expectedAmount < 0 ||
    !Number.isInteger(platformFeePercent) ||
    platformFeePercent < 5 ||
    platformFeePercent > 10
  )
    throw new BadRequestException('The course payment settings are invalid.');
  const platformFeeVnd = Number(
    (BigInt(expectedAmount) * BigInt(platformFeePercent)) / 100n,
  );
  return {
    expectedAmount,
    platformFeePercent,
    platformFeeVnd,
    tutorRevenueVnd: expectedAmount - platformFeeVnd,
  };
}

function sepayCredentials() {
  const merchant = process.env.SEPAY_MERCHANT_ID?.trim();
  const secret = process.env.SEPAY_SECRET_KEY?.trim();
  const callbackOrigin = sepayCallbackOrigin();
  if (!merchant || !secret || !callbackOrigin || !sepayConfigured())
    throw new SePayUnavailableException();
  return { merchant, secret, callbackOrigin };
}

@Injectable()
export class CoursePaymentService {
  private readonly logger = new Logger(CoursePaymentService.name);

  constructor(
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    @InjectConnection() private readonly connection: Connection,
    private readonly notifications: NotificationsService,
    private readonly courseEnrolments: EnrolmentService,
  ) {}

  async checkout(courseId: string, user: AuthUser) {
    const course = await this.courses.findOne({
      _id: courseId,
      status: 'published',
    });
    if (!course) throw new CourseNotFoundException(courseId);
    if (course.priceVnd === 0)
      throw new BadRequestException('This course is free.');
    if (course.tutorId.toString() === user.id)
      throw new BadRequestException(
        'Tutors already have access to their own courses.',
      );
    if (await this.enrolments.exists({ userId: user.id, courseId }))
      return { message: 'You are already enrolled.' };
    const split = paymentSplit(course);
    const credentials = sepayCredentials();
    const { payment, resumed } = await this.findOrCreatePayment(
      course,
      user.id,
      split,
    );
    const current = await this.ensureCheckoutUrl(payment, credentials);
    return {
      sessionId: current.sessionId,
      checkoutUrl:
        current.status === 'pending' ? current.checkoutUrl : undefined,
      resumed,
    };
  }

  /** One pending invoice per learner and course: reuse it, or create it if none exists. */
  private async findOrCreatePayment(
    course: CourseDocument,
    userId: string,
    split: PaymentSplit,
  ) {
    const id = new Types.ObjectId();
    const owner = new Types.ObjectId(userId);
    const selector = { checkoutKey: courseCheckoutKey(owner, course._id) };
    const now = new Date();
    const payment = await this.payments
      .findOneAndUpdate(
        selector,
        {
          $setOnInsert: {
            _id: id,
            sessionId: `CN-${id}`,
            userId: owner,
            courseId: course._id,
            tutorId: course.tutorId,
            currency: 'VND',
            ...split,
            status: 'pending',
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true, new: true, timestamps: false },
      )
      .orFail()
      .catch((error: unknown) => {
        if (!isDuplicateKeyError(error, 'checkoutKey')) throw error;
        return this.payments
          .findOne(selector)
          .orFail(new ConflictException('The checkout changed. Try again.'));
      });
    return { payment, resumed: !payment._id.equals(id) };
  }

  /**
   * Asks SePay for the checkout link once per invoice. A short claim lets only one request
   * initialize it; it outlives the HTTP timeout so another request can recover after a crash.
   */
  private async ensureCheckoutUrl(
    payment: PaymentDocument,
    { merchant, secret, callbackOrigin }: SePayCredentials,
  ) {
    if (payment.status !== 'pending' || payment.checkoutUrl) return payment;
    const claimTime = new Date();
    const initUntil = new Date(claimTime.getTime() + 15_000);
    const pending = { _id: payment._id, status: 'pending' };
    const claim = await this.payments.updateOne(
      {
        ...pending,
        checkoutUrl: { $exists: false },
        $or: [
          { checkoutInitUntil: { $exists: false } },
          { checkoutInitUntil: { $lte: claimTime } },
        ],
      },
      { $set: { checkoutInitUntil: initUntil } },
    );
    if (claim.modifiedCount !== 1) return payment;
    const checkoutUrl = await initSePayCheckout(
      payment,
      merchant,
      secret,
      callbackOrigin,
    );
    if (!checkoutUrl) {
      this.logger.warn(
        `payment.sepay.init_unconfirmed sessionId=${payment.sessionId}`,
      );
      return payment;
    }
    return (
      (await this.payments.findOneAndUpdate(
        { ...pending, checkoutInitUntil: initUntil },
        { $set: { checkoutUrl }, $unset: { checkoutInitUntil: 1 } },
        { new: true },
      )) ?? (await this.payments.findById(payment._id).orFail())
    );
  }

  checkoutReturnUrl(sessionId: unknown, outcome: unknown) {
    const parsedOutcome = checkoutOutcome.safeParse(outcome);
    if (
      typeof sessionId !== 'string' ||
      !sepayInvoicePattern.test(sessionId) ||
      !parsedOutcome.success
    )
      throw new BadRequestException('Invalid SePay return parameters.');
    const target = new URL(
      '/checkout/success',
      process.env.WEB_ORIGIN || 'http://localhost:5173',
    );
    target.search = new URLSearchParams({
      session_id: sessionId,
      outcome: parsedOutcome.data,
    }).toString();
    return target.toString();
  }

  async paymentStatus(sessionId: string, user: AuthUser) {
    const payment = await this.payments.findOne({ sessionId, userId: user.id });
    if (!payment) throw new PaymentNotFoundException(sessionId);
    const enrolled = Boolean(
      await this.enrolments.exists({
        userId: user.id,
        courseId: payment.courseId,
      }),
    );
    return {
      status: payment.status,
      enrolled,
      courseId: payment.courseId.toString(),
      checkoutUrl:
        payment.status === 'pending' ? payment.checkoutUrl : undefined,
    };
  }

  async cancelCheckout(sessionId: string, user: AuthUser) {
    const payment = await this.payments.findOne({
      sessionId,
      userId: user.id,
      currency: 'VND',
    });
    if (!payment || !sepayInvoicePattern.test(sessionId))
      throw new PaymentNotFoundException(sessionId);
    if (payment.status === 'pending') {
      const merchant = process.env.SEPAY_MERCHANT_ID?.trim();
      const secret = process.env.SEPAY_SECRET_KEY?.trim();
      if (!merchant || !secret || !sepayConfigured())
        throw new SePayUnavailableException();
      if (await cancelSePayCheckout(sessionId, merchant, secret)) {
        await this.payments.updateOne(
          { _id: payment._id, status: 'pending' },
          {
            $set: { status: 'cancelled' },
            $unset: { checkoutKey: 1, checkoutUrl: 1, checkoutInitUntil: 1 },
          },
        );
      } else {
        this.logger.warn(
          `payment.sepay.cancel_unconfirmed sessionId=${sessionId}`,
        );
      }
    }
    return this.paymentStatus(sessionId, user);
  }

  async fulfilSePayIpn(body: unknown, secretHeader: string | undefined) {
    const ipnSecret = process.env.SEPAY_IPN_SECRET_KEY?.trim();
    if (!ipnSecret) throw new SePayUnavailableException();
    const supplied = Buffer.from(secretHeader ?? '');
    const expected = Buffer.from(ipnSecret);
    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    )
      throw new SePayIpnAuthenticationException();

    const event = ipnEvent.safeParse(body);
    if (!event.success)
      throw new BadRequestException('Invalid SePay notification.');
    if (event.data.notification_type !== 'ORDER_PAID')
      return { received: true };
    const invoice = ipnInvoice.safeParse(body);
    if (!invoice.success)
      throw new BadRequestException('Invalid SePay invoice.');
    const sessionId = invoice.data.order.order_invoice_number;
    if (!sepayInvoicePattern.test(sessionId)) return { received: true };
    const paid = paidIpn.safeParse(body);
    if (!paid.success)
      throw new BadRequestException('Invalid SePay payment details.');
    const { order, transaction } = paid.data;
    if (
      order.order_status !== 'CAPTURED' ||
      transaction.transaction_type !== 'PAYMENT' ||
      transaction.transaction_status !== 'APPROVED'
    )
      throw new PaymentNotCompletedException();
    const eventId = `sepay:${transaction.transaction_id}`;

    const fulfil = this.connection.transaction(async (session) => {
      const payment = await this.payments
        .findOne({ sessionId, currency: 'VND' })
        .session(session);
      if (!payment?.tutorId) return null;
      const tutorId = payment.tutorId.toString();
      for (const currency of [
        order.order_currency,
        transaction.transaction_currency,
      ])
        if (currency !== payment.currency)
          throw new PaymentCurrencyMismatchException(
            payment.currency,
            currency,
          );
      for (const amount of [order.order_amount, transaction.transaction_amount])
        if (amount !== payment.expectedAmount)
          throw new PaymentAmountMismatchException(
            payment.expectedAmount,
            amount,
          );
      if (payment.status === 'paid' && payment.eventId === eventId)
        return { payment, tutorId, duplicate: true };
      if (payment.status !== 'pending') {
        const assigned = await this.payments
          .findOne({ eventId })
          .session(session);
        throw this.paymentConflict(sessionId, assigned?.sessionId);
      }

      const updated = await this.payments.updateOne(
        { _id: payment._id, status: 'pending' },
        { $set: { status: 'paid', eventId } },
        { session },
      );
      if (updated.modifiedCount !== 1) return null;
      await this.enrolments.updateOne(
        { userId: payment.userId, courseId: payment.courseId },
        {
          $setOnInsert: {
            userId: payment.userId,
            courseId: payment.courseId,
            source: 'paid',
          },
        },
        { upsert: true, session },
      );
      return { payment, tutorId, duplicate: false };
    });
    const fulfilled = await fulfil.catch(async (error: unknown) => {
      if (!isDuplicateKeyError(error, 'eventId')) throw error;
      const assigned = await this.payments.findOne({ eventId });
      if (!assigned || assigned.sessionId === sessionId) throw error;
      throw this.paymentConflict(sessionId, assigned.sessionId);
    });
    if (!fulfilled) return { received: true };

    const { payment, tutorId, duplicate } = fulfilled;
    this.logger.log(
      `payment.sepay.fulfilled sessionId=${sessionId} duplicate=${duplicate}`,
    );
    await Promise.all([
      this.notifications.createNotification({
        recipientId: payment.userId.toString(),
        type: NotificationType.PAYMENT_SUCCESS,
        title: 'Payment confirmed — your course is ready',
        entityType: 'course',
        entityId: payment.courseId.toString(),
        metadata: { sessionId },
        dedupeKey: `payment-success:${sessionId}`,
        allowSelf: true,
      }),
      this.courseEnrolments.notifyTutorOfEnrolment(
        payment.courseId.toString(),
        tutorId,
        payment.userId.toString(),
        'paid',
      ),
    ]);
    return duplicate ? { received: true, duplicate: true } : { received: true };
  }

  private paymentConflict(sessionId: string, assignedSessionId?: string) {
    this.logger.warn(
      `payment.sepay.conflict sessionId=${sessionId} assignedSessionId=${assignedSessionId ?? 'none'}`,
    );
    return new ConflictException(
      'The SePay transaction conflicts with this invoice.',
    );
  }
}
