import { publishEvent } from '../../config/messaging';

export const PRICING_PLANS_STREAM = 'pricing_plans';
export const PRICING_PLANS_TOPIC = 'events';

export type PricingPlanEventType =
  | 'pricing_plans.created'
  | 'pricing_plans.updated'
  | 'pricing_plans.deactivated'
  | 'pricing_plans.deleted';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishPricingPlanEvent(
  type: PricingPlanEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(PRICING_PLANS_STREAM, PRICING_PLANS_TOPIC, type, payload);
}
