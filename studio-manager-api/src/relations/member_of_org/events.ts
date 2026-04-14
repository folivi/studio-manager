import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ─────────────────────────────────────────────────────
// Post-scaffold patch: the generator emitted numeric TODO IDs but
// `publishEvent` takes string stream/topic names; switched to strings.
export const MEMBER_OF_ORG_STREAM = 'memberships';
export const MEMBER_OF_ORG_TOPIC = 'events';

// ─── Event types ─────────────────────────────────────────────────────────────

export type MemberOfOrgEventType =
  | 'member_of_org.created'
  | 'member_of_org.updated'
  | 'member_of_org.deleted';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishMemberOfOrgEvent(
  type: MemberOfOrgEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(MEMBER_OF_ORG_STREAM, MEMBER_OF_ORG_TOPIC, type, payload);
}
