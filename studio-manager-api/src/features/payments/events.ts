import { publishEvent } from '../../config/messaging';

export const PAYMENTS_STREAM = 'payments';
export const PAYMENTS_TOPIC = 'events';

export type PaymentEventType =
  | 'payments.recorded'
  | 'payments.refunded'
  | 'payments.updated'
  | 'payments.deleted';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishPaymentEvent(
  type: PaymentEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(PAYMENTS_STREAM, PAYMENTS_TOPIC, type, payload);
}
