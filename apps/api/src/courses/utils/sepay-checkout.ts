import { createHmac } from 'node:crypto';
import type { Types } from 'mongoose';
import { z } from 'zod';
import type { Payment } from '../schemas/payment.schema';

const checkoutOrigin = 'https://pay-sandbox.sepay.vn';
const ordersApi = 'https://pgapi-sandbox.sepay.vn/v1/order';
const timeoutMs = 8_000;

export const sepayInvoicePattern = /^CN-[a-f0-9]{24}$/;
export const courseCheckoutKey = (
  userId: Types.ObjectId,
  courseId: Types.ObjectId,
) => `${userId}:${courseId}`;

export async function initSePayCheckout(
  { sessionId, expectedAmount }: Pick<Payment, 'sessionId' | 'expectedAmount'>,
  merchant: string,
  secret: string,
  callbackOrigin: string,
) {
  const returnUrl = (outcome: string) =>
    `${callbackOrigin}/payments/sepay/return?${new URLSearchParams({ session_id: sessionId, outcome })}`;
  // SePay verifies the HMAC using this exact field order.
  const fields = {
    order_amount: String(expectedAmount),
    merchant,
    currency: 'VND',
    operation: 'PURCHASE',
    order_description: `CodeNest ${sessionId}`,
    order_invoice_number: sessionId,
    payment_method: 'BANK_TRANSFER',
    success_url: returnUrl('success'),
    error_url: returnUrl('error'),
    cancel_url: returnUrl('cancel'),
  };
  const signature = createHmac('sha256', secret)
    .update(
      Object.entries(fields)
        .map(([key, value]) => `${key}=${value}`)
        .join(','),
    )
    .digest('base64');
  try {
    const response = await fetch(`${checkoutOrigin}/v1/checkout/init`, {
      method: 'POST',
      body: new URLSearchParams({ ...fields, signature }),
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const location = response.headers.get('location');
    if (response.status !== 302 || !location) return;
    const url = new URL(location, checkoutOrigin);
    if (
      url.origin === checkoutOrigin &&
      !url.username &&
      !url.password &&
      url.pathname === '/v1/checkout' &&
      url.searchParams.get('order_invoice_number') === sessionId
    )
      return url.href;
  } catch {
    // The next attempt can recover the same invoice after an ambiguous result.
    return;
  }
}

const orderDetails = z.object({
  data: z.object({
    order_invoice_number: z.string(),
    order_status: z.string(),
  }),
});

export async function cancelSePayCheckout(
  sessionId: string,
  merchant: string,
  secret: string,
) {
  const authorization = `Basic ${Buffer.from(`${merchant}:${secret}`).toString('base64')}`;
  const cancelled = await fetch(`${ordersApi}/cancel`, {
    method: 'POST',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({ order_invoice_number: sessionId }),
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  }).catch(() => null);
  if (cancelled?.status === 200) return true;

  try {
    // A repeated or timed-out cancellation may already have succeeded.
    const details = await fetch(
      `${ordersApi}/detail/${encodeURIComponent(sessionId)}`,
      {
        headers: { authorization },
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!details.ok) return false;
    const parsed = orderDetails.safeParse(await details.json());
    return (
      parsed.success &&
      parsed.data.data.order_invoice_number === sessionId &&
      ['CANCELLED', 'CANCELED'].includes(parsed.data.data.order_status)
    );
  } catch {
    return false;
  }
}
