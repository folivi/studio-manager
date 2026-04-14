import { publishEvent } from '../../config/messaging';

export const INVOICE_LINES_STREAM = 'invoice_lines';
export const INVOICE_LINES_TOPIC = 'events';

// Lines are managed exclusively by the invoices service; no domain events
// fire from this feature in MVP. This file exists to preserve the elykit
// scaffold shape so `add-event` / future tooling work consistently.
export type InvoiceLineEventType = 'invoice_lines.created';

export function publishInvoiceLineEvent(
  type: InvoiceLineEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(INVOICE_LINES_STREAM, INVOICE_LINES_TOPIC, type, payload);
}
