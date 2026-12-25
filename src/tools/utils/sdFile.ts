/**
 * Parser for MyWhoosh ghost-ride ".sd" files.
 *
 * Format (reverse-engineered, see README): a raw LZ4 block (no frame header) that decompresses to
 * UTF-16LE JSON of the form { rideType, rideId, rideData: [ { power, rpm, bPM, speed, ... } ] }.
 * rideData holds one sample per second.
 *
 * Downloaded files are treated as untrusted data: output size is capped, every field is validated
 * and nothing is ever executed.
 */

export const MAX_COMPRESSED_BYTES = 25 * 1024 * 1024;
export const MAX_DECOMPRESSED_BYTES = 64 * 1024 * 1024;
const MAX_SAMPLES = 24 * 3600; // 24 hours at 1 Hz

export class SdFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SdFileError';
  }
}

export interface RideSeries {
  rideId: string;
  /** 1 Hz series, index = seconds since the start of the recording. */
  power: number[];
  cadence: number[];
  heartRate: number[];
  speedKmh: number[];
  distanceKm: number[];
  calories: number[];
  elevation: number[];
  lap: number[];
}

/** Decodes a raw LZ4 block. Throws SdFileError on any malformed input. */
export function lz4Decompress(src: Uint8Array, maxOutput = MAX_DECOMPRESSED_BYTES): Buffer {
  const out = Buffer.alloc(Math.min(maxOutput, Math.max(src.length * 64, 1024)));
  let buf = out;
  let op = 0;
  let ip = 0;

  const ensure = (extra: number) => {
    if (op + extra <= buf.length) return;
    if (op + extra > maxOutput) throw new SdFileError('Decompressed data exceeds the size limit');
    const bigger = Buffer.alloc(Math.min(maxOutput, Math.max(buf.length * 2, op + extra)));
    buf.copy(bigger, 0, 0, op);
    buf = bigger;
  };
  const readByte = () => {
    if (ip >= src.length) throw new SdFileError('Truncated or corrupt file (unexpected end of compressed data)');
    return src[ip++];
  };

  while (ip < src.length) {
    const token = readByte();
    let literalLength = token >> 4;
    if (literalLength === 15) {
      let s: number;
      do {
        s = readByte();
        literalLength += s;
      } while (s === 255);
    }
    if (ip + literalLength > src.length) throw new SdFileError('Truncated or corrupt file (literal run overflows input)');
    ensure(literalLength);
    for (let k = 0; k < literalLength; k++) buf[op++] = src[ip++];
    if (ip >= src.length) break; // last sequence has literals only

    const offset = readByte() | (readByte() << 8);
    let matchLength = token & 15;
    if (matchLength === 15) {
      let s: number;
      do {
        s = readByte();
        matchLength += s;
      } while (s === 255);
    }
    matchLength += 4;
    if (offset === 0 || offset > op) throw new SdFileError('Corrupt file (invalid back-reference)');
    ensure(matchLength);
    for (let k = 0; k < matchLength; k++) {
      buf[op] = buf[op - offset];
      op++;
    }
  }
  return buf.subarray(0, op);
}

function numberArray(rows: any[], key: string, required: boolean): number[] {
  const values = new Array<number>(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const v = rows[i]?.[key];
    if (v === undefined || v === null) {
      if (required) throw new SdFileError(`Corrupt file: sample ${i} has no "${key}" value`);
      values[i] = 0;
    } else if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new SdFileError(`Corrupt file: sample ${i} has a non-numeric "${key}" value`);
    } else {
      values[i] = v;
    }
  }
  return values;
}

/** Parses the bytes of an .sd file into a validated 1 Hz series. */
export function parseSdFile(data: Uint8Array): RideSeries {
  if (!data || data.length === 0) throw new SdFileError('The ride file is empty');
  if (data.length > MAX_COMPRESSED_BYTES) throw new SdFileError('The ride file is unexpectedly large');

  const text = lz4Decompress(data).toString('utf16le');
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new SdFileError('Unrecognised ride file: the decompressed content is not valid JSON');
  }

  const rows = json?.rideData;
  if (!Array.isArray(rows) || rows.length === 0) throw new SdFileError('The ride file contains no samples');
  if (rows.length > MAX_SAMPLES) throw new SdFileError('The ride file contains an implausible number of samples');

  const power = numberArray(rows, 'power', true);
  if (power.some((p) => p < 0 || p > 3000)) {
    throw new SdFileError('Corrupt file: power values are outside the plausible range (0-3000 W)');
  }
  const cadence = numberArray(rows, 'rpm', false);
  if (cadence.some((c) => c < 0 || c > 300)) {
    throw new SdFileError('Corrupt file: cadence values are outside the plausible range (0-300 rpm)');
  }

  return {
    rideId: String(json.rideId ?? ''),
    power,
    cadence,
    heartRate: numberArray(rows, 'bPM', false),
    speedKmh: numberArray(rows, 'speed', false),
    distanceKm: numberArray(rows, 'totalDistance', false),
    calories: numberArray(rows, 'caloriesBurn', false),
    elevation: numberArray(rows, 'elevation', false),
    lap: numberArray(rows, 'lap', false),
  };
}

const ALLOWED_HOST_SUFFIXES = ['.cloudfront.net', '.mywhoosh.com', '.amazonaws.com'];

/** Downloads an .sd file. No credentials are attached; only https URLs on MyWhoosh/AWS hosts are accepted. */
export async function downloadSdFile(url: string): Promise<Buffer> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SdFileError('The ride has no valid file link');
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_HOST_SUFFIXES.some((s) => parsed.hostname.endsWith(s))) {
    throw new SdFileError(`Refusing to download from an unexpected host: ${parsed.hostname}`);
  }

  const response = await fetch(parsed, { signal: AbortSignal.timeout(30000), redirect: 'error' });
  if (!response.ok) throw new SdFileError(`Ride file download failed: HTTP ${response.status}`);
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > MAX_COMPRESSED_BYTES) throw new SdFileError('The ride file is unexpectedly large');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_COMPRESSED_BYTES) throw new SdFileError('The ride file is unexpectedly large');
  return buffer;
}
