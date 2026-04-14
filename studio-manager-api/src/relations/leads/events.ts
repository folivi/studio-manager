import { publishEvent } from '../../config/messaging';

// Post-scaffold patch: generator emitted numeric TODO IDs; `publishEvent`
// wants string stream/topic names.
export const LEADS_STREAM = 'teaching';
export const LEADS_TOPIC = 'events';

export type LeadsEventType =
  | 'leads.created'
  | 'leads.updated'
  | 'leads.deleted';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishLeadsEvent(
  type: LeadsEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(LEADS_STREAM, LEADS_TOPIC, type, payload);
}
