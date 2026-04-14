import { publishEvent } from '../../config/messaging';

export const INVOICES_STREAM = 'invoices';
export const INVOICES_TOPIC = 'events';

export type InvoiceEventType =
  | 'invoices.issued'
  | 'invoices.partially_paid'
  | 'invoices.paid'
  | 'invoices.refunded'
  | 'invoices.updated'
  | 'invoices.deleted';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishInvoiceEvent(
  type: InvoiceEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(INVOICES_STREAM, INVOICES_TOPIC, type, payload);
}
