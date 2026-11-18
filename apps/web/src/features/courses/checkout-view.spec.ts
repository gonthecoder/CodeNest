import { describe, expect, it } from 'vitest';
import { checkoutView, type CheckoutStatus } from './checkout-view';

const status = (overrides: Partial<CheckoutStatus> = {}): CheckoutStatus => ({
  status: 'pending',
  enrolled: false,
  courseId: 'c1',
  checkoutUrl: 'https://sepay.test/pay',
  ...overrides,
});
const view = (input: Partial<Parameters<typeof checkoutView>[0]> = {}) =>
  checkoutView({
    sessionId: 'CN-1',
    outcome: null,
    isFetching: false,
    cancelling: false,
    ...input,
  });

describe('checkoutView', () => {
  it('reports a missing checkout reference', () => {
    expect(view({ sessionId: null })).toMatchObject({
      title: 'Verifying payment',
      message: 'The checkout reference is missing.',
      courseLink: { to: '/learning', label: 'Open my learning' },
    });
  });

  it('shows a confirmed payment with a link into the course', () => {
    const result = view({ status: status({ status: 'paid', enrolled: true }) });
    expect(result).toMatchObject({
      paid: true,
      title: 'Payment confirmed',
      message: 'Your course is ready.',
      checkoutUrl: undefined,
      courseLink: {
        to: '/courses/c1/learn',
        label: 'Start course',
        primary: true,
      },
      canCheckAgain: false,
      canCancel: false,
    });
  });

  it('keeps verifying a paid order until the enrolment exists', () => {
    expect(
      view({ status: status({ status: 'paid', enrolled: false }) }),
    ).toMatchObject({
      paid: false,
      title: 'Verifying payment',
      canCheckAgain: true,
    });
  });

  it('shows a cancelled order', () => {
    expect(view({ status: status({ status: 'cancelled' }) })).toMatchObject({
      title: 'Order cancelled',
      message: expect.stringContaining('SePay confirmed cancellation'),
      courseLink: { to: '/courses/c1', label: 'Back to course', primary: true },
      canCheckAgain: false,
      canCancel: false,
    });
  });

  it('offers to resume a pending order, with the course link as secondary', () => {
    expect(view({ status: status() })).toMatchObject({
      title: 'Continue your payment',
      checkoutUrl: 'https://sepay.test/pay',
      message: expect.stringContaining('Continue with this order'),
      courseLink: { primary: false },
      canCheckAgain: true,
      canCancel: true,
    });
  });

  it('hides the resume link after SePay redirected back with success', () => {
    expect(view({ status: status(), outcome: 'success' })).toMatchObject({
      title: 'Verifying payment',
      checkoutUrl: undefined,
      message: 'CodeNest will open the course once SePay confirms payment.',
    });
  });

  it('asks to check again when a pending order has no checkout link yet', () => {
    expect(view({ status: status({ checkoutUrl: undefined }) })).toMatchObject({
      title: 'Verifying payment',
      message: expect.stringContaining('Check again for the checkout link'),
    });
  });

  it('waits while a cancellation is in flight', () => {
    expect(view({ status: status(), cancelling: true })).toMatchObject({
      checkoutUrl: undefined,
      message: 'Waiting for SePay to confirm cancellation…',
    });
  });

  it('explains an unconfirmed cancellation', () => {
    expect(view({ status: status(), cancelResult: status() })).toMatchObject({
      checkoutUrl: undefined,
      message: expect.stringContaining('SePay is still verifying this order'),
    });
  });

  it('shows progress while the first status request is loading', () => {
    expect(view({ isFetching: true })).toMatchObject({
      message: 'Checking this payment…',
    });
  });
});
