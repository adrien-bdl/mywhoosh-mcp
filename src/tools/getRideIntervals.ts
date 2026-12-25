import { z } from 'zod';
import { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { MyWhooshClient } from '../clients/mywhoosh.js';
import { asMcpError, McpError } from './utils/toolHelpers.js';
import { chooseFtp, fetchCustomWorkout, fetchProfile, loadRideSeries, resolveRide } from './utils/rideData.js';
import { detectEfforts, mean, meanNonZero, round } from './utils/powerAnalysis.js';

export const method = 'getRideIntervals';
export const description =
  'Per-interval breakdown of one completed ride (rideId from listRides): start, duration, target % of FTP, actual average watts, ' +
  'actual % of FTP and cadence. Uses the workout definition when it can be fetched (custom workouts only); otherwise intervals are ' +
  'detected from the power trace and labelled "detected". Uses the CURRENT profile FTP unless ftp is given.';
export const parameters = z.object({
  rideId: z.string().describe('Ride id from listRides (e.g. "12-1700000000"), or a route id for the latest ride on that route.'),
  ftp: z.number().positive().max(2000).optional().describe('FTP in watts to use instead of the current profile FTP.'),
  minPercentFtp: z.number().min(30).max(200).default(75).describe('Detection only: minimum average % of FTP for a block to count as an interval.'),
  minDurationSec: z.number().min(20).max(3600).default(60).describe('Detection only: minimum interval length in seconds.'),
});

function clock(sec: number): string {
  const m = Math.floor(sec / 60);
  return `${m}:${String(sec % 60).padStart(2, '0')}`;
}

export async function handler(
  args: z.infer<typeof parameters>,
  extra: { client: MyWhooshClient }
): Promise<CallToolResult> {
  try {
    const ride = await resolveRide(extra.client, args.rideId);
    const profile = await fetchProfile(extra.client);
    const ftp = chooseFtp(profile, args.ftp);
    const { series, caveats } = await loadRideSeries(ride, profile);
    const power = series.power;
    const pct = (w: number) => round((w / ftp.watts) * 100);

    const measure = (startSec: number, durationSec: number) => {
      const start = Math.min(startSec, power.length);
      const end = Math.min(startSec + durationSec, power.length);
      const avg = mean(power, start, end);
      const cad = meanNonZero(series.cadence, start, end);
      return { actualWatts: round(avg), actualPercentFtp: pct(avg), cadenceRpm: cad === null ? null : round(cad), measuredSec: end - start };
    };

    let source: 'workout definition' | 'detected' = 'detected';
    let intervals: Array<Record<string, unknown>>;
    let workoutNote: string | null = null;

    const lookup = ride.workoutId ? await fetchCustomWorkout(extra.client, ride.workoutId) : { error: 'This ride has no associated workout.' };
    if ('steps' in lookup) {
      source = 'workout definition';
      let deviation = 0;
      let compared = 0;
      intervals = lookup.steps.map((s, i) => {
        const m = measure(s.startSec, s.durationSec);
        if (s.targetPercentFtp !== null) {
          deviation += Math.abs(m.actualPercentFtp - s.targetPercentFtp);
          compared++;
        }
        return {
          step: i + 1,
          label: s.type,
          start: clock(s.startSec),
          startSec: s.startSec,
          durationSec: s.durationSec,
          targetPercentFtp: s.targetPercentFtp,
          targetRange: s.targetRange,
          targetCadenceRpm: s.targetCadence,
          actualWatts: m.actualWatts,
          actualPercentFtp: m.actualPercentFtp,
          cadenceRpm: m.cadenceRpm,
        };
      });
      workoutNote = `Workout "${lookup.name}". Steps are assumed to start at the first sample of the ride.`;
      if (compared > 0 && deviation / compared > 25) {
        caveats.push('Actual power differs a lot from the workout targets (mean gap > 25 % of FTP); the step timing may not line up with the ride, so check the intervals before relying on them.');
      }
    } else {
      workoutNote = `Workout definition unavailable (${lookup.error}). Intervals were detected from the power trace.`;
      const blocks = detectEfforts(power, { ftp: ftp.watts, minPercentFtp: args.minPercentFtp, minDurationSec: args.minDurationSec });
      intervals = blocks.map((b, i) => {
        const m = measure(b.startSec, b.durationSec);
        return {
          step: i + 1,
          label: 'detected',
          start: clock(b.startSec),
          startSec: b.startSec,
          durationSec: b.durationSec,
          targetPercentFtp: null,
          actualWatts: m.actualWatts,
          actualPercentFtp: m.actualPercentFtp,
          cadenceRpm: m.cadenceRpm,
        };
      });
      if (intervals.length === 0) caveats.push(`No block of at least ${args.minDurationSec}s at >= ${args.minPercentFtp}% FTP was detected.`);
      else caveats.push(`Detected intervals are steady blocks of >= ${args.minPercentFtp}% FTP and >= ${args.minDurationSec}s; boundaries are approximate (a few seconds). Repeated efforts shorter than minDurationSec (e.g. 30 s on/off) are not reported; lower minDurationSec to see them.`);
    }

    const result = {
      rideId: ride.rideId,
      date: new Date(ride.startEpoch * 1000).toISOString(),
      route: ride.route,
      workoutName: ride.workoutName,
      intervalSource: source,
      note: workoutNote,
      ftp,
      count: intervals.length,
      intervals,
      caveats,
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  } catch (e) {
    if (e instanceof McpError) throw e;
    throw asMcpError(e);
  }
}
