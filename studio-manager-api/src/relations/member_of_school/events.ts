import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ─────────────────────────────────────────────────────
// Post-scaffold patch: the generator emitted numeric TODO IDs but
// `publishEvent` takes string stream/topic names; switched to strings.
export const MEMBER_OF_SCHOOL_STREAM = 'memberships';
export const MEMBER_OF_SCHOOL_TOPIC = 'events';

// ─── Event types ─────────────────────────────────────────────────────────────

export type MemberOfSchoolEventType =
  | 'member_of_school.created'
  | 'member_of_school.updated'
  | 'member_of_school.deleted';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishMemberOfSchoolEvent(
  type: MemberOfSchoolEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(MEMBER_OF_SCHOOL_STREAM, MEMBER_OF_SCHOOL_TOPIC, type, payload);
}
