import { publishEvent } from '../../config/messaging';

// Post-scaffold patch: generator emitted numeric TODO IDs; `publishEvent`
// wants string stream/topic names.
export const TEACHES_STREAM = 'teaching';
export const TEACHES_TOPIC = 'events';

export type TeachesEventType =
  | 'teaches.created'
  | 'teaches.updated'
  | 'teaches.deleted';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishTeachesEvent(
  type: TeachesEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(TEACHES_STREAM, TEACHES_TOPIC, type, payload);
}
