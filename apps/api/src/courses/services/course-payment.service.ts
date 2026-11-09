import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types, mongo } from 'mongoose';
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

const checkoutOutcome = z.enum(['success', 'cancel', 'error']);
const isDuplicateIndex = (error: unknown, field: 'checkoutKey' | 'eventId') =>
  error instanceof mongo.MongoServerError &&
  error.code === 11000 &&
  error.keyPattern?.[field] === 1;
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

    const merchant = process.env.SEPAY_MERCHANT_ID?.trim();
    const secret = process.env.SEPAY_SECRET_KEY?.trim();
    const callbackOrigin = sepayCallbackOrigin();
    if (!merchant || !secret || !callbackOrigin || !sepayConfigured())
      throw new SePayUnavailableException();

    const id = new Types.ObjectId();
    const userId = new Types.ObjectId(user.id);
    const selector = { checkoutKey: courseCheckoutKey(userId, course._id) };
    const now = new Date();
    const platformFeeVnd = Number(
      (BigInt(expectedAmount) * BigInt(platformFeePercent)) / 100n,
    );
    let payment = await this.payments
      .findOneAndUpdate(
        selector,
        {
          $setOnInsert: {
            _id: id,
            sessionId: `CN-${id}`,
            userId,
            courseId: course._id,
            tutorId: course.tutorId,
            currency: 'VND',
            expectedAmount,
            platformFeePercent,
            platformFeeVnd,
            tutorRevenueVnd: expectedAmount - platformFeeVnd,
            status: 'pending',
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true, new: true, timestamps: false },
      )
      .orFail()
      .catch((error: unknown) => {
        if (!isDuplicateIndex(error, 'checkoutKey')) throw error;
        return this.payments
          .findOne(selector)
          .orFail(new ConflictException('The checkout changed. Try again.'));
      });

    const resumed = !payment._id.equals(id);
    if (payment.status === 'pending' && !payment.checkoutUrl) {
      const claimTime = new Date();
      // The claim outlives the HTTP timeout and lets another request recover after a crash.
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
      if (claim.modifiedCount === 1) {
        const checkoutUrl = await initSePayCheckout(
          payment,
          merchant,
          secret,
          callbackOrigin,
        );
        if (checkoutUrl) {
          payment =
            (await this.payments.findOneAndUpdate(
              { ...pending, checkoutInitUntil: initUntil },
              {
                $set: { checkoutUrl },
                $unset: { checkoutInitUntil: 1 },
              },
              { new: true },
            )) ?? (await this.payments.findById(payment._id).orFail());
        } else {
          this.logger.warn(
            `payment.sepay.init_unconfirmed sessionId=${payment.sessionId}`,
          );
        }
      }
    }
    return {
      sessionId: payment.sessionId,
      checkoutUrl:
        payment.status === 'pending' ? payment.checkoutUrl : undefined,
      resumed,
    };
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
      if (!isDuplicateIndex(error, 'eventId')) throw error;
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
