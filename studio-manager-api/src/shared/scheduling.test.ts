import { describe, expect, test } from 'bun:test';
import { buildSessionWindows, expandRRule } from './scheduling';

// Fixed reference points so tests are deterministic regardless of clock.
const JAN_1 = new Date('2026-01-01T00:00:00Z'); // Thursday
const FEB_1 = new Date('2026-02-01T00:00:00Z');
const APR_1 = new Date('2026-04-01T00:00:00Z');

describe('expandRRule', () => {
  test('weekly on Mon/Wed for 4 weeks (UNTIL)', () => {
    const rrule =
      'DTSTART:20260105T180000Z\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260201T000000Z';
    const occurrences = expandRRule(rrule, JAN_1, FEB_1);
    // Jan 5 (Mon), Jan 7 (Wed), Jan 12, 14, 19, 21, 26, 28 → 8 occurrences
    expect(occurrences).toHaveLength(8);
    expect(occurrences[0].toISOString()).toBe('2026-01-05T18:00:00.000Z');
    expect(occurrences[7].toISOString()).toBe('2026-01-28T18:00:00.000Z');
  });

  test('daily for 10 days (COUNT)', () => {
    const rrule = 'DTSTART:20260101T090000Z\nRRULE:FREQ=DAILY;COUNT=10';
    const occurrences = expandRRule(rrule, JAN_1, APR_1);
    expect(occurrences).toHaveLength(10);
    expect(occurrences[0].toISOString()).toBe('2026-01-01T09:00:00.000Z');
    expect(occurrences[9].toISOString()).toBe('2026-01-10T09:00:00.000Z');
  });

  test('weekly on Friday with no end (window-bounded)', () => {
    const rrule = 'DTSTART:20260102T200000Z\nRRULE:FREQ=WEEKLY;BYDAY=FR';
    // From Jan 1 to Feb 1 → Jan 2, 9, 16, 23, 30 → 5 occurrences
    const occurrences = expandRRule(rrule, JAN_1, FEB_1);
    expect(occurrences).toHaveLength(5);
    expect(occurrences[0].toISOString()).toBe('2026-01-02T20:00:00.000Z');
  });

  test('window outside of UNTIL returns empty', () => {
    const rrule =
      'DTSTART:20260101T100000Z\nRRULE:FREQ=DAILY;UNTIL=20260105T000000Z';
    const occurrences = expandRRule(rrule, FEB_1, APR_1);
    expect(occurrences).toHaveLength(0);
  });
});

describe('buildSessionWindows', () => {
  test('attaches ends_at = starts_at + duration', () => {
    const rrule = 'DTSTART:20260101T180000Z\nRRULE:FREQ=DAILY;COUNT=2';
    const windows = buildSessionWindows(rrule, 90, JAN_1, APR_1);
    expect(windows).toHaveLength(2);
    expect(windows[0].starts_at.toISOString()).toBe('2026-01-01T18:00:00.000Z');
    expect(windows[0].ends_at.toISOString()).toBe('2026-01-01T19:30:00.000Z');
    expect(windows[1].starts_at.toISOString()).toBe('2026-01-02T18:00:00.000Z');
    expect(windows[1].ends_at.toISOString()).toBe('2026-01-02T19:30:00.000Z');
  });
});
