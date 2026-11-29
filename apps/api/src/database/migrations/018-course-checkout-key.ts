import type { Connection, Types } from 'mongoose';
import {
  courseCheckoutKey,
  sepayInvoicePattern,
} from '../../courses/utils/sepay-checkout';

type ExistingCheckout = {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  sessionId: string;
  status: 'pending' | 'paid';
  checkoutKey?: string;
};

export const courseCheckoutKeyMigration = {
  version: '018-course-checkout-key',
  description: 'Reserve one current SePay checkout per learner and course.',
  async up(connection: Connection) {
    const payments = connection.collection<ExistingCheckout>('payments');
    const openOrPaid = { $in: ['pending', 'paid'] as const };
    const checkouts = await payments
      .find({
        currency: 'VND',
        sessionId: sepayInvoicePattern,
        status: openOrPaid,
      })
      .sort({ checkoutKey: -1, _id: 1 })
      .toArray();
    const canonical = new Map<string, ExistingCheckout>();
    for (const payment of checkouts) {
      const key = courseCheckoutKey(payment.userId, payment.courseId);
      const previous = canonical.get(key);
      if (
        previous &&
        (previous.status === 'pending' || payment.status === 'pending')
      )
        throw new Error(
          `Reconcile SePay invoices ${previous.sessionId} and ${payment.sessionId} before migrating.`,
        );
      if (!previous) canonical.set(key, payment);
    }

    await payments.createIndex(
      { checkoutKey: 1 },
      { unique: true, sparse: true },
    );
    const updates = [...canonical]
      .filter(([, payment]) => !payment.checkoutKey)
      .map(([checkoutKey, payment]) => ({
        updateOne: {
          filter: {
            _id: payment._id,
            status: openOrPaid,
            checkoutKey: { $exists: false },
          },
          update: { $set: { checkoutKey } },
        },
      }));
    if (!updates.length) return;
    const result = await payments.bulkWrite(updates);
    if (result.matchedCount !== updates.length)
      throw new Error(
        'SePay checkout state changed during migration. Run it again.',
      );
  },
} as const;
