-- 005 — Seed the `founding` comp plan and give every existing org a free
-- subscription pointing at it. This lets us flip `SUBSCRIPTION_GATE_ENABLED`
-- to `true` without locking out orgs that onboarded before the billing
-- feature shipped.
--
-- `stripe_price_id` intentionally empty on the founding plan — the
-- Stripe-price validation in the catalog service skips the check for
-- empty values. We never run Checkout against this plan.
--
-- 10-year `ends_at` approximates "indefinite". If we change our mind and
-- want founding customers to pay, a follow-up migration can shorten this
-- or flip statuses.
--
-- Idempotent: the plan `UPSERT` keys on `slug`, and the subscription insert
-- only runs for orgs that don't already have a subscription row.

-- Step 1 — ensure the plan exists.
UPDATE subscription_plans MERGE {
  slug: 'founding',
  name: 'Founding member',
  description: 'Complimentary access granted to orgs that joined before billing shipped.',
  annual_price_cents: 0,
  currency: 'EUR',
  stripe_price_id: '',
  entitlements: {
    max_schools: 999,
    max_students: 99999,
    max_staff: 999,
    features: ['waitlist', 'sms', 'advanced_reports']
  },
  sort_order: -1,
  active: false
} WHERE slug = 'founding';

-- When MERGE above didn't find a row, CREATE instead. SurrealDB has no
-- UPSERT-or-INSERT atomic for this shape, so we branch manually.
LET $existing = (SELECT id FROM subscription_plans WHERE slug = 'founding' LIMIT 1);
IF array::len($existing) = 0 THEN
  CREATE subscription_plans CONTENT {
    slug: 'founding',
    name: 'Founding member',
    description: 'Complimentary access granted to orgs that joined before billing shipped.',
    annual_price_cents: 0,
    currency: 'EUR',
    stripe_price_id: '',
    entitlements: {
      max_schools: 999,
      max_students: 99999,
      max_staff: 999,
      features: ['waitlist', 'sms', 'advanced_reports']
    },
    sort_order: -1,
    active: false
  }
END;

-- Step 2 — for every org without a subscription, insert a `founding` active
-- subscription running for 10 years.
LET $founding_plan = (SELECT id FROM subscription_plans WHERE slug = 'founding' LIMIT 1)[0].id;
FOR $org IN (
  SELECT id FROM organizations
    WHERE id NOTINSIDE (SELECT VALUE organization FROM subscriptions)
) {
  CREATE subscriptions CONTENT {
    organization: $org.id,
    plan: $founding_plan,
    status: 'active',
    starts_at: time::now(),
    ends_at: time::now() + 3650d,
    cancel_at_period_end: false,
    stripe_customer_id: 'founding:' + <string>$org.id,
    stripe_subscription_id: 'founding:' + <string>$org.id,
    last_event_at: time::now(),
    last_event_id: 'migration:005'
  }
};
