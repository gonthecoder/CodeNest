import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import Stripe from 'stripe';
import { AuthUser } from '../../common';
import {
  CourseNotFoundException,
  PaymentAmountMismatchException,
  PaymentCurrencyMismatchException,
  PaymentMetadataMismatchException,
  PaymentNotCompletedException,
  PaymentNotFoundException,
  StripeSignatureVerificationException,
  StripeUnavailableException,
} from '../../common/exceptions';
import { NotificationsService } from '../../notifications/notifications.service';
import { NotificationType } from '../../notifications/types/notification.types';
import { Course } from '../schemas/course.schema';
import { Enrolment } from '../schemas/enrolment.schema';
import { Payment } from '../schemas/payment.schema';
import { EnrolmentService } from './enrolment.service';

@Injectable()
export class CoursePaymentService {
  private readonly logger = new Logger('LearningService');
  constructor(
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    @InjectConnection() private readonly connection: Connection,
    private readonly notifications: NotificationsService,
    private readonly courseEnrolments: EnrolmentService,
  ) {}

  private stripe() {
    if (!process.env.STRIPE_SECRET_KEY) throw new StripeUnavailableException();
    return new Stripe(process.env.STRIPE_SECRET_KEY);
  }

  async checkout(courseId: string, user: AuthUser) {
    const course = await this.courses.findOne({
      _id: courseId,
      status: 'published',
    });
    if (!course) throw new CourseNotFoundException(courseId);
    if (course.priceCents <= 0)
      throw new BadRequestException('This course is free.');
    if (course.tutorId.toString() === user.id)
      throw new BadRequestException(
        'Tutors already have access to their own courses.',
      );
    if (await this.enrolments.exists({ userId: user.id, courseId }))
      return { message: 'You are already enrolled.' };
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe().checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [
          {
            price_data: {
              currency: course.currency.toLowerCase(),
              product_data: { name: course.title },
              unit_amount: course.priceCents,
            },
            quantity: 1,
          },
        ],
        success_url: `${process.env.WEB_ORIGIN || 'http://localhost:5173'}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.WEB_ORIGIN || 'http://localhost:5173'}/courses/${courseId}`,
        metadata: { courseId, userId: user.id },
      });
    } catch (error) {
      if (error instanceof StripeUnavailableException) throw error;
      throw new StripeUnavailableException(error);
    }
    await this.payments.updateOne(
      { sessionId: session.id },
      {
        $setOnInsert: {
          userId: new Types.ObjectId(user.id),
          courseId: course._id,
          sessionId: session.id,
          expectedAmount: course.priceCents,
          currency: course.currency,
          status: 'pending',
        },
      },
      { upsert: true },
    );
    return { checkoutUrl: session.url };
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
    };
  }

  async fulfilStripeWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ) {
    if (!process.env.STRIPE_WEBHOOK_SECRET)
      throw new StripeUnavailableException();
    if (!rawBody || !signature)
      throw new StripeSignatureVerificationException();
    let event: Stripe.Event;
    try {
      event = this.stripe().webhooks.constructEvent(
        rawBody,
        signature,
        process.env.STRIPE_WEBHOOK_SECRET,
      );
    } catch (error) {
      throw new StripeSignatureVerificationException(error);
    }
    if (event.type === 'checkout.session.expired') {
      const checkout = event.data.object as Stripe.Checkout.Session;
      const payment = await this.payments.findOne({ sessionId: checkout.id });
      if (!payment) return { received: true };
      const updated = await this.payments.updateOne(
        { _id: payment._id, status: 'pending' },
        { $set: { status: 'failed', eventId: event.id } },
      );
      if (
        updated.modifiedCount === 1 ||
        (payment.status === 'failed' && payment.eventId === event.id)
      )
        await this.notifications.createNotification({
          recipientId: payment.userId.toString(),
          type: NotificationType.PAYMENT_FAILED,
          title: 'Your course checkout expired',
          entityType: 'course',
          entityId: payment.courseId.toString(),
          metadata: { sessionId: checkout.id },
          dedupeKey: `payment-failed:${event.id}`,
          allowSelf: true,
        });
      return { received: true };
    }
    if (event.type !== 'checkout.session.completed') return { received: true };
    const checkout = event.data.object as Stripe.Checkout.Session;
    let duplicate = false;
    let fulfilled:
      | {
          userId: string;
          courseId: string;
          sessionId: string;
          enrolmentCreated: boolean;
        }
      | undefined;
    await this.connection.transaction(async (session) => {
      const payment = await this.payments
        .findOne({ sessionId: checkout.id })
        .session(session);
      if (!payment) throw new PaymentNotFoundException(checkout.id);
      if (payment.status === 'paid' || payment.eventId === event.id) {
        duplicate = true;
        fulfilled = {
          userId: payment.userId.toString(),
          courseId: payment.courseId.toString(),
          sessionId: checkout.id,
          enrolmentCreated: false,
        };
        return;
      }
      if (checkout.payment_status !== 'paid')
        throw new PaymentNotCompletedException();
      if (checkout.amount_total !== payment.expectedAmount)
        throw new PaymentAmountMismatchException(
          payment.expectedAmount,
          checkout.amount_total,
        );
      if (checkout.currency?.toUpperCase() !== payment.currency)
        throw new PaymentCurrencyMismatchException(
          payment.currency,
          checkout.currency?.toUpperCase(),
        );
      if (
        checkout.metadata?.courseId !== payment.courseId.toString() ||
        checkout.metadata?.userId !== payment.userId.toString()
      )
        throw new PaymentMetadataMismatchException();
      const updated = await this.payments.updateOne(
        { _id: payment._id, status: 'pending' },
        { $set: { status: 'paid', eventId: event.id } },
        { session },
      );
      if (updated.modifiedCount !== 1) {
        duplicate = true;
        return;
      }
      const enrolment = await this.enrolments.updateOne(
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
      fulfilled = {
        userId: payment.userId.toString(),
        courseId: payment.courseId.toString(),
        sessionId: checkout.id,
        enrolmentCreated: enrolment.upsertedCount === 1,
      };
    });
    this.logger.log(
      `payment.webhook.fulfilled eventId=${event.id} sessionId=${checkout.id} duplicate=${duplicate}`,
    );
    if (fulfilled) {
      await this.notifications.createNotification({
        recipientId: fulfilled.userId,
        type: NotificationType.PAYMENT_SUCCESS,
        title: 'Payment confirmed — your course is ready',
        entityType: 'course',
        entityId: fulfilled.courseId,
        metadata: { sessionId: fulfilled.sessionId },
        dedupeKey: `payment-success:${event.id}`,
        allowSelf: true,
      });
      if (fulfilled.enrolmentCreated) {
        const course = await this.courses
          .findById(fulfilled.courseId)
          .select('tutorId')
          .lean<{ tutorId: Types.ObjectId } | null>();
        if (course)
          await this.courseEnrolments.notifyTutorOfEnrolment(
            fulfilled.courseId,
            course.tutorId.toString(),
            fulfilled.userId,
            'paid',
          );
      }
    }
    return duplicate ? { received: true, duplicate: true } : { received: true };
  }
}
