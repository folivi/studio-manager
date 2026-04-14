import { publishEvent } from '../../config/messaging';

export const MEMBERSHIPS_STREAM = 'memberships';
export const MEMBERSHIPS_TOPIC = 'events';

export type MembershipEventType =
  | 'memberships.issued'
  | 'memberships.cancelled'
  | 'memberships.expired'
  | 'memberships.expiring' // emitted by cron 7 days before ends_at
  | 'memberships.updated'
  | 'memberships.deleted';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishMembershipEvent(
  type: MembershipEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(MEMBERSHIPS_STREAM, MEMBERSHIPS_TOPIC, type, payload);
}
