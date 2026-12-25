/** Pure power-analysis helpers working on 1 Hz power series. No I/O. */

export function round(value: number, digits = 0): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function mean(values: ArrayLike<number>, start = 0, end = values.length): number {
  if (end <= start) return 0;
  let sum = 0;
  for (let i = start; i < end; i++) sum += values[i];
  return sum / (end - start);
}

/** Mean of the non-zero values (used for cadence, so coasting does not drag it down). */
export function meanNonZero(values: ArrayLike<number>, start = 0, end = values.length): number | null {
  let sum = 0;
  let n = 0;
  for (let i = start; i < end; i++) {
    if (values[i] > 0) {
      sum += values[i];
      n++;
    }
  }
  return n > 0 ? sum / n : null;
}

/** Best average power over `windowSec` consecutive samples, or null if the ride is shorter. */
export function bestPower(power: ArrayLike<number>, windowSec: number): number | null {
  if (power.length < windowSec || windowSec <= 0) return null;
  let sum = 0;
  for (let i = 0; i < windowSec; i++) sum += power[i];
  let best = sum;
  for (let i = windowSec; i < power.length; i++) {
    sum += power[i] - power[i - windowSec];
    if (sum > best) best = sum;
  }
  return best / windowSec;
}

/** Normalised power: 4th-power mean of the 30 s rolling average. Null if shorter than 30 s. */
export function normalizedPower(power: ArrayLike<number>): number | null {
  const window = 30;
  if (power.length < window) return null;
  let sum = 0;
  for (let i = 0; i < window; i++) sum += power[i];
  let acc = Math.pow(sum / window, 4);
  let count = 1;
  for (let i = window; i < power.length; i++) {
    sum += power[i] - power[i - window];
    acc += Math.pow(sum / window, 4);
    count++;
  }
  return Math.pow(acc / count, 0.25);
}

export function trainingStressScore(durationSec: number, np: number, ftp: number): { intensityFactor: number; tss: number } {
  const intensityFactor = np / ftp;
  return { intensityFactor, tss: (durationSec * np * intensityFactor) / (ftp * 3600) * 100 };
}

export interface DetectedBlock {
  startSec: number;
  durationSec: number;
}

export interface DetectOptions {
  ftp: number;
  /** Minimum average power, as % of FTP, for a block to count as an effort. */
  minPercentFtp: number;
  minDurationSec: number;
}

/**
 * Detects steady blocks in the power trace: a block continues while the 5 s smoothed power stays within a
 * tolerance of the block's running mean; a deviation must persist for 10 s to end the block.
 * Returns only the blocks that qualify as efforts (average >= minPercentFtp and long enough).
 */
export function detectEfforts(power: ArrayLike<number>, options: DetectOptions): DetectedBlock[] {
  const n = power.length;
  if (n === 0) return [];
  const half = 2;
  const smooth = new Array<number>(n);
  for (let i = 0; i < n; i++) smooth[i] = mean(power, Math.max(0, i - half), Math.min(n, i + half + 1));

  const tolerance = Math.max(0.06 * options.ftp, 12);
  const debounce = 10;
  const blocks: Array<[number, number]> = [];

  let start = 0;
  let sum = smooth[0];
  let count = 1;
  let i = 1;
  while (i < n) {
    const blockMean = sum / count;
    if (Math.abs(smooth[i] - blockMean) <= tolerance) {
      sum += smooth[i];
      count++;
      i++;
      continue;
    }
    // deviation: does it persist for `debounce` seconds (all outside tolerance on the same side)?
    const sign = Math.sign(smooth[i] - blockMean);
    let persists = i + debounce <= n;
    for (let k = i; persists && k < i + debounce; k++) {
      if (Math.sign(smooth[k] - blockMean) !== sign || Math.abs(smooth[k] - blockMean) <= tolerance) persists = false;
    }
    if (persists) {
      blocks.push([start, i]);
      start = i;
      sum = smooth[i];
      count = 1;
      i++;
    } else {
      sum += smooth[i];
      count++;
      i++;
    }
  }
  blocks.push([start, n]);

  const minWatts = (options.minPercentFtp / 100) * options.ftp;
  return blocks
    .filter(([s, e]) => e - s >= options.minDurationSec && mean(power, s, e) >= minWatts)
    .map(([s, e]) => ({ startSec: s, durationSec: e - s }));
}
