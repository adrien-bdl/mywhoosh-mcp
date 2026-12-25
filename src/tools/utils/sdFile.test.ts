import test from 'node:test';
import assert from 'node:assert/strict';
import { SdFileError, lz4Decompress, parseSdFile } from './sdFile.js';

/** Minimal greedy LZ4 block compressor, used only to build fixtures. */
export function lz4Compress(src: Buffer): Buffer {
  const out: number[] = [];
  const table = new Map<number, number>();
  let anchor = 0;
  let i = 0;
  const pushLength = (n: number) => {
    while (n >= 255) {
      out.push(255);
      n -= 255;
    }
    out.push(n);
  };
  const emit = (literalEnd: number, match?: { offset: number; length: number }) => {
    const literals = literalEnd - anchor;
    const ml = match ? match.length - 4 : 0;
    out.push((Math.min(literals, 15) << 4) | (match ? Math.min(ml, 15) : 0));
    if (literals >= 15) pushLength(literals - 15);
    for (let k = anchor; k < literalEnd; k++) out.push(src[k]);
    if (match) {
      out.push(match.offset & 255, match.offset >> 8);
      if (ml >= 15) pushLength(ml - 15);
    }
  };
  while (i + 12 < src.length) {
    const key = src.readUInt32LE(i);
    const candidate = table.get(key);
    table.set(key, i);
    if (candidate !== undefined && i - candidate < 65536) {
      let length = 4;
      while (i + length < src.length - 5 && src[candidate + length] === src[i + length]) length++;
      emit(i, { offset: i - candidate, length });
      i += length;
      anchor = i;
    } else {
      i++;
    }
  }
  emit(src.length);
  return Buffer.from(out);
}

/** Builds a synthetic .sd file (no personal data): 1 Hz samples, 3 min warm-up then 2 x (2 min @ 250 W, 1 min @ 120 W). */
export function buildSyntheticSd(options: { heartRate?: number } = {}): Buffer {
  const rows: any[] = [];
  let distance = 0;
  const plan = [
    ...Array.from({ length: 180 }, () => 150),
    ...Array.from({ length: 2 }, () => [...Array(120).fill(250), ...Array(60).fill(120)]).flat(),
  ];
  plan.forEach((power, t) => {
    distance += 30 / 3600;
    rows.push({
      splineId: 1,
      splineDistance: 1000 + t,
      direction: 1,
      power,
      speed: 30,
      rpm: power > 200 ? 90 : 80,
      bPM: options.heartRate ?? 0,
      totalDistance: distance,
      lap: 1,
      caloriesBurn: Math.round(plan.slice(0, t + 1).reduce((a, b) => a + b, 0) / 1000),
      elevation: 0,
    });
  });
  const json = JSON.stringify({ rideType: 0, rideId: '999', rideData: rows }, null, '\t');
  return lz4Compress(Buffer.from(json, 'utf16le'));
}

test('lz4Decompress round-trips data containing repeats and overlapping matches', () => {
  const input = Buffer.from('abcabcabcabcabcabc-'.repeat(200) + 'tail-of-the-block!!');
  assert.deepEqual(lz4Decompress(lz4Compress(input)), input);
});

test('parseSdFile reads the 1 Hz series from a synthetic file', () => {
  const series = parseSdFile(buildSyntheticSd());
  assert.equal(series.rideId, '999');
  assert.equal(series.power.length, 180 + 360);
  assert.equal(series.power[0], 150);
  assert.equal(series.power[200], 250);
  assert.equal(series.power[300], 120);
  assert.equal(series.cadence[200], 90);
  assert.equal(series.heartRate.every((h) => h === 0), true);
});

test('parseSdFile keeps heart rate when present', () => {
  assert.equal(parseSdFile(buildSyntheticSd({ heartRate: 140 })).heartRate[10], 140);
});

test('parseSdFile rejects an empty file with a clear error', () => {
  assert.throws(() => parseSdFile(new Uint8Array(0)), (e: any) => e instanceof SdFileError && /empty/.test(e.message));
});

test('parseSdFile rejects truncated data', () => {
  const file = buildSyntheticSd();
  assert.throws(() => parseSdFile(file.subarray(0, Math.floor(file.length / 2))), SdFileError);
});

test('parseSdFile rejects random bytes', () => {
  const junk = Buffer.from(Array.from({ length: 500 }, (_, i) => (i * 37 + 11) & 255));
  assert.throws(() => parseSdFile(junk), SdFileError);
});

test('parseSdFile rejects invalid back-references', () => {
  // token: 1 literal + match, then offset 5 pointing before the start of the output
  assert.throws(() => lz4Decompress(Buffer.from([0x10, 0x41, 0x05, 0x00])), (e: any) => e instanceof SdFileError && /back-reference/.test(e.message));
});

test('parseSdFile rejects valid compression of non-ride JSON', () => {
  const notARide = lz4Compress(Buffer.from(JSON.stringify({ hello: 'world', pad: 'x'.repeat(100) }), 'utf16le'));
  assert.throws(() => parseSdFile(notARide), (e: any) => e instanceof SdFileError && /no samples/.test(e.message));
});

test('parseSdFile rejects implausible power values', () => {
  const bad = lz4Compress(Buffer.from(JSON.stringify({ rideId: '1', rideData: [{ power: 99999, rpm: 80 }, { power: 100, rpm: 80 }] }), 'utf16le'));
  assert.throws(() => parseSdFile(bad), (e: any) => e instanceof SdFileError && /plausible/.test(e.message));
});

test('lz4Decompress enforces the output size limit', () => {
  const big = lz4Compress(Buffer.alloc(100_000, 7));
  assert.throws(() => lz4Decompress(big, 1000), (e: any) => e instanceof SdFileError && /size limit/.test(e.message));
});
