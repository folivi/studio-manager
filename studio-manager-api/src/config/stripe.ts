import Stripe from 'stripe';
import { env } from './env';

/**
 * Stripe SDK singleton.
 *
 * Returns `null` when `STRIPE_SECRET_KEY` is not configured so dev/test
 * runs without Stripe credentials don't crash. Production-mode env
 * validation (see `env.ts::validateEnv`) rejects the subscription gate
 * being on while Stripe is unconfigured, so `null` here in practice means
 * "gate is off, nobody is calling billing routes".
 *
 * Callers that need Stripe MUST guard:
 *   const stripe = getStripe();
 *   if (!stripe) throw new AppError('STRIPE_NOT_CONFIGURED', 503);
 */
let _stripe: Stripe | null | undefined; // undefined = not initialised yet

export function getStripe(): Stripe | null {
  if (_stripe !== undefined) return _stripe;
  if (!env.STRIPE_SECRET_KEY) {
    _stripe = null;
    return null;
  }
  _stripe = new Stripe(env.STRIPE_SECRET_KEY, {
    // Pin a version so future SDK upgrades don't silently change behaviour.
    apiVersion: '2024-12-18.acacia' as any,
    typescript: true,
    appInfo: { name: 'studio-manager-api', version: '0.1.0' },
  });
  return _stripe;
}

/** Test-only escape hatch — lets a unit test inject a stub. */
export function __setStripeForTest(stub: Stripe | null): void {
  _stripe = stub;
}
