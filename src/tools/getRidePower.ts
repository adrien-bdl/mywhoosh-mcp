import { z } from 'zod';
import { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { MyWhooshClient } from '../clients/mywhoosh.js';
import { asMcpError, McpError } from './utils/toolHelpers.js';
import { chooseFtp, fetchProfile, loadRideSeries, resolveRide } from './utils/rideData.js';
import { bestPower, mean, meanNonZero, normalizedPower, round, trainingStressScore } from './utils/powerAnalysis.js';

export const method = 'getRidePower';
export const description =
  'Power summary for one completed ride (rideId from listRides): duration, average / normalised / max power, IF, TSS, ' +
  'best 5s / 1min / 5min / 20min and % of FTP. Uses the CURRENT FTP from the profile (which may differ from the FTP on the ride date) ' +
  'unless ftp is given. Returns a compact summary, never raw per-second data.';
export const parameters = z.object({
  rideId: z.string().describe('Ride id from listRides (e.g. "12-1700000000"), or a route id for the latest ride on that route.'),
  ftp: z.number().positive().max(2000).optional().describe('FTP in watts to use instead of the current profile FTP.'),
});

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
    const durationSec = ride.ghost?.TotalDuration ?? power.length - 1;
    const np = normalizedPower(power);
    const pct = (w: number | null) => (w === null ? null : round((w / ftp.watts) * 100));
    const best = (windowSec: number) => {
      const w = bestPower(power, windowSec);
      return w === null ? null : { watts: round(w), percentFtp: pct(w) };
    };
    const avg = mean(power);
    const stress = np !== null ? trainingStressScore(durationSec, np, ftp.watts) : null;
    if (np === null) caveats.push('Ride shorter than 30 s: normalised power, IF and TSS are not available.');

    const result = {
      rideId: ride.rideId,
      date: new Date(ride.startEpoch * 1000).toISOString(),
      route: ride.route,
      workoutName: ride.workoutName,
      durationSec: round(durationSec, 1),
      samples: power.length,
      ftp,
      averagePower: { watts: round(avg), percentFtp: pct(avg), note: 'includes coasting (zeros)' },
      normalizedPower: np === null ? null : { watts: round(np), percentFtp: pct(np) },
      maxPower: { watts: Math.max(...power), percentFtp: pct(Math.max(...power)), note: 'highest 1 s sample' },
      intensityFactor: stress ? round(stress.intensityFactor, 2) : null,
      tss: stress ? round(stress.tss, 1) : null,
      myWhooshTss: ride.myWhooshTss,
      bestEfforts: { '5s': best(5), '1min': best(60), '5min': best(300), '20min': best(1200) },
      averageCadenceWhilePedalling: (() => {
        const c = meanNonZero(series.cadence);
        return c === null ? null : round(c);
      })(),
      caveats,
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  } catch (e) {
    if (e instanceof McpError) throw e;
    throw asMcpError(e);
  }
}
