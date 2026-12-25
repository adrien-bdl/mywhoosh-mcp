/**
 * Convert a local civil datetime in an IANA timezone to a Unix epoch (seconds).
 * Handles DST, including CET/CEST transitions.
 */

export function defaultTimeZone(): string {
  const fromEnv = process.env.MYWHOOSH_TIMEZONE?.trim();
  if (fromEnv) return fromEnv;
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

const LOCAL_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

export function parseLocalDateTime(value: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const match = LOCAL_RE.exec(value.trim());
  if (!match) {
    throw new Error(
      `localDateTime must look like YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss (got ${JSON.stringify(value)})`
    );
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4] ?? '0'),
    minute: Number(match[5] ?? '0'),
    second: Number(match[6] ?? '0'),
  };
}

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);

  const read = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(read('year'), read('month') - 1, read('day'), read('hour'), read('minute'), read('second'));
  return asUtc - instant.getTime();
}

export function zonedLocalToUtcEpochSeconds(localDateTime: string, timeZone: string): number {
  try {
    Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
  } catch {
    throw new Error(`Unknown timezone: ${timeZone}`);
  }

  const local = parseLocalDateTime(localDateTime);
  const utcGuess = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  const offset1 = zoneOffsetMs(new Date(utcGuess), timeZone);
  let utc = utcGuess - offset1;
  const offset2 = zoneOffsetMs(new Date(utc), timeZone);
  if (offset2 !== offset1) utc = utcGuess - offset2;

  const verify = new Date(utc);
  const shown = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(verify);
  const read = (type: string) => shown.find((p) => p.type === type)?.value;
  const rendered = `${read('year')}-${read('month')}-${read('day')}T${read('hour')}:${read('minute')}:${read('second')}`;
  const expected = `${String(local.year).padStart(4, '0')}-${String(local.month).padStart(2, '0')}-${String(local.day).padStart(2, '0')}T${String(local.hour).padStart(2, '0')}:${String(local.minute).padStart(2, '0')}:${String(local.second).padStart(2, '0')}`;
  if (rendered !== expected) {
    throw new Error(
      `localDateTime ${localDateTime} does not exist in ${timeZone} (DST gap) or is ambiguous; choose another time.`
    );
  }

  return Math.floor(utc / 1000);
}

export function formatInTimeZone(epochSeconds: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).format(new Date(epochSeconds * 1000));
}
