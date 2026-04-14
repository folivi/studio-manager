import { publishEvent } from '../../config/messaging';

export const CREDIT_TRANSACTIONS_STREAM = 'credit_transactions';
export const CREDIT_TRANSACTIONS_TOPIC = 'events';

export type CreditTransactionEventType =
  | 'credit_transactions.recorded';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishCreditTransactionEvent(
  type: CreditTransactionEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(CREDIT_TRANSACTIONS_STREAM, CREDIT_TRANSACTIONS_TOPIC, type, payload);
}
