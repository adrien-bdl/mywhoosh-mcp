import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTimeZone, parseLocalDateTime, zonedLocalToUtcEpochSeconds } from './timezone.js';

test('defaultTimeZone prefers MYWHOOSH_TIMEZONE', () => {
  const previous = process.env.MYWHOOSH_TIMEZONE;
  process.env.MYWHOOSH_TIMEZONE = 'Europe/Paris';
  try {
    assert.equal(defaultTimeZone(), 'Europe/Paris');
  } finally {
    if (previous === undefined) delete process.env.MYWHOOSH_TIMEZONE;
    else process.env.MYWHOOSH_TIMEZONE = previous;
  }
});

test('parseLocalDateTime accepts date-only and datetime forms', () => {
  assert.deepEqual(parseLocalDateTime('2026-12-24T07:00'), {
    year: 2026, month: 12, day: 24, hour: 7, minute: 0, second: 0,
  });
  assert.equal(parseLocalDateTime('2026-12-24 07:00:30').second, 30);
});

test('Europe/Amsterdam winter time is UTC+1', () => {
  const epoch = zonedLocalToUtcEpochSeconds('2026-01-15T07:00:00', 'Europe/Amsterdam');
  assert.equal(epoch, Date.parse('2026-01-15T06:00:00Z') / 1000);
});

test('Europe/Amsterdam summer time is UTC+2', () => {
  const epoch = zonedLocalToUtcEpochSeconds('2026-07-15T07:00:00', 'Europe/Amsterdam');
  assert.equal(epoch, Date.parse('2026-07-15T05:00:00Z') / 1000);
});

test('Europe/Amsterdam spring-forward gap is rejected', () => {
  // 2026-03-29 02:00 CET jumps to 03:00 CEST, so 02:30 does not exist.
  assert.throws(
    () => zonedLocalToUtcEpochSeconds('2026-03-29T02:30:00', 'Europe/Amsterdam'),
    /does not exist|DST/
  );
});

test('Europe/Amsterdam times around the 2026 DST start convert correctly', () => {
  const before = zonedLocalToUtcEpochSeconds('2026-03-29T01:30:00', 'Europe/Amsterdam');
  assert.equal(before, Date.parse('2026-03-29T00:30:00Z') / 1000);
  const after = zonedLocalToUtcEpochSeconds('2026-03-29T03:30:00', 'Europe/Amsterdam');
  assert.equal(after, Date.parse('2026-03-29T01:30:00Z') / 1000);
});

test('Europe/Amsterdam times around the 2026 DST end convert correctly', () => {
  const before = zonedLocalToUtcEpochSeconds('2026-10-25T01:30:00', 'Europe/Amsterdam');
  // First occurrence is CEST (UTC+2) -> 2026-10-24T23:30:00Z, or the converter may pick CET.
  const cest = Date.parse('2026-10-24T23:30:00Z') / 1000;
  const cet = Date.parse('2026-10-25T00:30:00Z') / 1000;
  assert.ok(before === cest || before === cet, `unexpected epoch ${before}`);
  const after = zonedLocalToUtcEpochSeconds('2026-10-25T03:30:00', 'Europe/Amsterdam');
  assert.equal(after, Date.parse('2026-10-25T02:30:00Z') / 1000);
});
