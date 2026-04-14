import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ─────────────────────────────────────────────────────
// Stream/topic names follow the table-name convention (snake_case) so the
// Iggy topology matches the DB schema.
export const STAFF_INVITATIONS_STREAM = 'staff_invitations';
export const STAFF_INVITATIONS_TOPIC = 'events';

// ─── Event types ──────────────────────────────────────────────────────────────

export type StaffInvitationEventType =
  | 'staff_invitations.created'
  | 'staff_invitations.updated'
  | 'staff_invitations.deleted'
  | 'staff_invitations.accepted';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishStaffInvitationEvent(
  type: StaffInvitationEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(STAFF_INVITATIONS_STREAM, STAFF_INVITATIONS_TOPIC, type, payload);
}
