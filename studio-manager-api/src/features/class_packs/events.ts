import { publishEvent } from '../../config/messaging';

export const CLASS_PACKS_STREAM = 'class_packs';
export const CLASS_PACKS_TOPIC = 'events';

export type ClassPackEventType =
  | 'class_packs.issued'
  | 'class_packs.cancelled'
  | 'class_packs.expired'
  | 'class_packs.exhausted'
  | 'class_packs.updated'
  | 'class_packs.deleted';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishClassPackEvent(
  type: ClassPackEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(CLASS_PACKS_STREAM, CLASS_PACKS_TOPIC, type, payload);
}
