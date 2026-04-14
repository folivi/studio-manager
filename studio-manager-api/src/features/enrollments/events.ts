import { publishEvent } from '../../config/messaging';

export const ENROLLMENTS_STREAM = 'enrollments';
export const ENROLLMENTS_TOPIC = 'events';

export type EnrollmentEventType =
  | 'enrollments.confirmed'
  | 'enrollments.waitlisted'
  | 'enrollments.cancelled'
  | 'enrollments.waitlist_promoted'
  | 'enrollments.updated'
  | 'enrollments.deleted';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishEnrollmentEvent(
  type: EnrollmentEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(ENROLLMENTS_STREAM, ENROLLMENTS_TOPIC, type, payload);
}
