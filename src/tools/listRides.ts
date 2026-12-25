import { z } from 'zod';
import { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { MyWhooshClient } from '../clients/mywhoosh.js';
import { asMcpError, McpError } from './utils/toolHelpers.js';
import { listRidesInRange, parseDateInput } from './utils/rideData.js';

export const method = 'listRides';
export const description =
  'List completed rides in a date range (UTC dates, YYYY-MM-DD; defaults to the last 30 days): date, route, workout name, duration and rideId. ' +
  'Use the rideId with getRidePower and getRideIntervals. hasPowerData is false when MyWhoosh no longer stores the ride file ' +
  '(only the most recent ride on each route keeps per-second data).';
export const parameters = z.object({
  startDate: z.string().optional().describe('Start date, YYYY-MM-DD (UTC). Default: 30 days before endDate.'),
  endDate: z.string().optional().describe('End date inclusive, YYYY-MM-DD (UTC). Default: today.'),
});

function formatDuration(sec: number | null): string | null {
  if (sec === null) return null;
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export async function handler(
  args: z.infer<typeof parameters>,
  extra: { client: MyWhooshClient }
): Promise<CallToolResult> {
  try {
    const endEpoch = args.endDate ? parseDateInput(args.endDate, true) : Math.floor(Date.now() / 1000);
    const startEpoch = args.startDate ? parseDateInput(args.startDate, false) : endEpoch - 30 * 86400;

    const rides = await listRidesInRange(extra.client, startEpoch, endEpoch);
    const result = {
      range: { from: new Date(startEpoch * 1000).toISOString(), to: new Date(endEpoch * 1000).toISOString() },
      count: rides.length,
      rides: rides.map((r) => ({
        rideId: r.rideId,
        date: new Date(r.startEpoch * 1000).toISOString(),
        route: r.route,
        workoutName: r.workoutName,
        duration: formatDuration(r.durationSec),
        durationSec: r.durationSec,
        durationSource: r.durationSource,
        myWhooshTss: r.myWhooshTss,
        hasPowerData: r.hasPowerData,
      })),
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  } catch (e) {
    if (e instanceof McpError) throw e;
    throw asMcpError(e);
  }
}
