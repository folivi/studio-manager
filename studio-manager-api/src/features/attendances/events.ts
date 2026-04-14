import { publishEvent } from '../../config/messaging';

export const ATTENDANCES_STREAM = 'attendances';
export const ATTENDANCES_TOPIC = 'events';

export type AttendanceEventType =
  | 'attendances.marked'
  | 'attendances.updated'
  | 'attendances.deleted';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishAttendanceEvent(
  type: AttendanceEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(ATTENDANCES_STREAM, ATTENDANCES_TOPIC, type, payload);
}
