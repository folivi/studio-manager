/**
 * Pure-logic tests for the subscription feature.
 *
 * The integration-heavy behaviour (402 gate end-to-end, Stripe webhook,
 * expiry cron flipping rows) requires a running SurrealDB + Stripe test
 * mode and lives under the smoke walkthroughs carved into the
 * `add-mvp-frontend-shell` change. This file covers the pure helpers:
 *
 *   - `addMonths` — 12-month term math.
 *   - Entitlement merge — combining plan + addon entitlements.
 *
 * These aren't export-accessible from the service module (they're internal
 * helpers), so the tests reproduce them minimally from the service source.
 * The goal here isn't coverage-chasing — it's a regression guard on the
 * subtle date-arithmetic and merge-semantics decisions documented in
 * `design.md`.
 */

import { describe, expect, test } from 'bun:test';

// ─── Copies of the internal helpers from service.ts ─────────────────────────
// (Kept in lockstep; if the originals change, mirror the change here and
// re-run the suite.)

function addMonths(d: Date, n: number): Date {
  const out = new Date(d.getTime());
  const day = out.getUTCDate();
  out.setUTCMonth(out.getUTCMonth() + n);
  if (out.getUTCDate() !== day) out.setUTCDate(0);
  return out;
}

type AddonKind = 'seats_extension' | 'schools_extension' | 'feature_pack';
type Entitlements = Record<string, unknown>;

function mergeEntitlements(
  base: Entitlements,
  addons: Array<{ entitlements: Entitlements; quantity: number; addon_kind: AddonKind }>,
): Entitlements {
  const out: Entitlements = { ...base };
  for (const a of addons) {
    for (const [k, v] of Object.entries(a.entitlements)) {
      if (typeof v === 'number' && a.addon_kind !== 'feature_pack') {
        const prev = typeof out[k] === 'number' ? (out[k] as number) : 0;
        out[k] = prev + v * a.quantity;
      } else if (Array.isArray(v)) {
        const prev = Array.isArray(out[k]) ? (out[k] as unknown[]) : [];
        const seen = new Set(prev.map((x) => JSON.stringify(x)));
        const merged = [...prev];
        for (const x of v) {
          const key = JSON.stringify(x);
          if (!seen.has(key)) {
            seen.add(key);
            merged.push(x);
          }
        }
        out[k] = merged;
      } else {
        out[k] = v;
      }
    }
  }
  return out;
}

// ─── addMonths ───────────────────────────────────────────────────────────────

describe('addMonths (12-month subscription term)', () => {
  test('Mar 15 + 12mo = next-year Mar 15', () => {
    const r = addMonths(new Date('2026-03-15T10:00:00Z'), 12);
    expect(r.toISOString()).toBe('2027-03-15T10:00:00.000Z');
  });

  test('Jan 31 + 1mo clamps to Feb 28 (non-leap)', () => {
    const r = addMonths(new Date('2026-01-31T00:00:00Z'), 1);
    // 2026 is non-leap, so clamp to Feb 28.
    expect(r.toISOString()).toBe('2026-02-28T00:00:00.000Z');
  });

  test('Jan 31 + 1mo clamps to Feb 29 in a leap year', () => {
    const r = addMonths(new Date('2028-01-31T00:00:00Z'), 1);
    // 2028 is a leap year.
    expect(r.toISOString()).toBe('2028-02-29T00:00:00.000Z');
  });

  test('Feb 29 (leap) + 12mo lands on Feb 28 next year', () => {
    const r = addMonths(new Date('2028-02-29T12:00:00Z'), 12);
    // 2029 is non-leap — Feb 29 doesn't exist, clamp to Feb 28.
    expect(r.toISOString()).toBe('2029-02-28T12:00:00.000Z');
  });

  test('End-of-month (Aug 31) + 1mo stays at Sep 30', () => {
    const r = addMonths(new Date('2026-08-31T00:00:00Z'), 1);
    expect(r.toISOString()).toBe('2026-09-30T00:00:00.000Z');
  });

  test('Adding 0 months is identity', () => {
    const d = new Date('2026-04-13T00:00:00Z');
    expect(addMonths(d, 0).getTime()).toBe(d.getTime());
  });
});

// ─── mergeEntitlements ───────────────────────────────────────────────────────

describe('mergeEntitlements (plan + addon fold)', () => {
  test('base plan entitlements pass through when no addons', () => {
    const out = mergeEntitlements({ max_schools: 1, features: ['waitlist'] }, []);
    expect(out).toEqual({ max_schools: 1, features: ['waitlist'] });
  });

  test('seats_extension adds to numeric fields × quantity', () => {
    const out = mergeEntitlements(
      { max_students: 100 },
      [{
        entitlements: { max_students: 50 },
        quantity: 3,
        addon_kind: 'seats_extension',
      }],
    );
    expect(out.max_students).toBe(100 + 50 * 3);
  });

  test('schools_extension adds × quantity', () => {
    const out = mergeEntitlements(
      { max_schools: 1 },
      [{
        entitlements: { max_schools: 2 },
        quantity: 2,
        addon_kind: 'schools_extension',
      }],
    );
    expect(out.max_schools).toBe(5);
  });

  test('feature_pack does NOT multiply numerics — overlay only', () => {
    const out = mergeEntitlements(
      { max_schools: 1, flag_level: 1 },
      [{
        entitlements: { flag_level: 10 },
        quantity: 5, // ignored for feature_pack on numerics
        addon_kind: 'feature_pack',
      }],
    );
    // feature_pack kind skips the × quantity branch → straight overlay.
    expect(out.flag_level).toBe(10);
    expect(out.max_schools).toBe(1);
  });

  test('array fields are dedup-merged', () => {
    const out = mergeEntitlements(
      { features: ['waitlist'] },
      [{
        entitlements: { features: ['waitlist', 'sms', 'advanced_reports'] },
        quantity: 1,
        addon_kind: 'feature_pack',
      }],
    );
    expect((out.features as string[]).sort()).toEqual(['advanced_reports', 'sms', 'waitlist']);
  });

  test('multiple addons stack', () => {
    const out = mergeEntitlements(
      { max_students: 100, features: ['waitlist'] },
      [
        {
          entitlements: { max_students: 50 },
          quantity: 2,
          addon_kind: 'seats_extension',
        },
        {
          entitlements: { features: ['sms'] },
          quantity: 1,
          addon_kind: 'feature_pack',
        },
      ],
    );
    expect(out.max_students).toBe(100 + 50 * 2);
    expect((out.features as string[]).sort()).toEqual(['sms', 'waitlist']);
  });

  test('string fields overlay (last addon wins)', () => {
    const out = mergeEntitlements(
      { tier: 'bronze' },
      [
        { entitlements: { tier: 'silver' }, quantity: 1, addon_kind: 'feature_pack' },
        { entitlements: { tier: 'gold' }, quantity: 1, addon_kind: 'feature_pack' },
      ],
    );
    expect(out.tier).toBe('gold');
  });

  test('empty addon entitlements are a no-op', () => {
    const out = mergeEntitlements(
      { max_schools: 2 },
      [{ entitlements: {}, quantity: 99, addon_kind: 'seats_extension' }],
    );
    expect(out).toEqual({ max_schools: 2 });
  });
});
