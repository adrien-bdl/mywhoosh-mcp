/**
 * Read-only access to completed rides: joins the ghost-ride list (which carries the per-second power
 * file) with the calendar task list (which carries workout names and MyWhoosh's own TSS).
 */
import AdmZip from 'adm-zip';
import { MyWhooshClient } from '../../clients/mywhoosh.js';
import { McpError } from './toolHelpers.js';
import { RideSeries, SdFileError, downloadSdFile, parseSdFile } from './sdFile.js';
import { bestPower, round } from './powerAnalysis.js';

const MATCH_SLACK_SEC = 300;
const MAX_RANGE_DAYS = 366;
const TASK_CHUNK_DAYS = 60;
const CUSTOM_WORKOUT_ID_MIN = 1_000_000;

export interface GhostRide {
  RideId: string;
  RideName: string;
  TotalDuration: number;
  TimeEpoch: number;
  FileLink: string | null;
}

export interface CalendarTask {
  TaskId: string;
  TaskName: string;
  TaskTypeId: string;
  TaskState: string;
  TaskStartedTimeEpoc: number;
  TaskEndEpochTime: number;
  MapId: number | null;
  TSS: number | null;
}

export interface Ride {
  rideId: string;
  routeId: string;
  startEpoch: number;
  route: string | null;
  workoutName: string | null;
  workoutId: string | null;
  durationSec: number | null;
  durationSource: 'ride file' | 'calendar (elapsed, includes pauses)' | null;
  myWhooshTss: number | null;
  hasPowerData: boolean;
  ghost: GhostRide | null;
  task: CalendarTask | null;
}

export interface Profile {
  ftp: number;
  allTimeBests: { '5s': number | null; '1min': number | null; '5min': number | null; '20min': number | null };
}

export interface FtpChoice {
  watts: number;
  source: 'override' | 'current profile';
  note: string;
}

export function chooseFtp(profile: Profile | null, override?: number): FtpChoice {
  if (override !== undefined) {
    return { watts: override, source: 'override', note: 'FTP supplied by the caller.' };
  }
  if (!profile || !(profile.ftp > 0)) {
    throw new McpError(-32602, 'No FTP is set on the MyWhoosh profile; pass the ftp parameter.');
  }
  return {
    watts: profile.ftp,
    source: 'current profile',
    note: 'This is the CURRENT FTP from the MyWhoosh profile; it may differ from the FTP on the ride date. Pass ftp to override.',
  };
}

export function toRideId(routeId: string | number, startEpoch: number): string {
  return `${routeId}-${startEpoch}`;
}

export function parseDateInput(value: string, endOfDay: boolean): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) throw new McpError(-32602, `Invalid date "${value}". Use YYYY-MM-DD (UTC).`);
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  if (Number.isNaN(ms)) throw new McpError(-32602, `Invalid date "${value}".`);
  return Math.floor(ms / 1000) + (endOfDay ? 86400 - 1 : 0);
}

// ---------- API access ----------

export async function fetchProfile(client: MyWhooshClient): Promise<Profile> {
  const whooshId = client.getWhooshId();
  if (!whooshId) throw new McpError(-32600, 'Not authenticated');
  const result = await client.post('/player/player-data', {
    body: JSON.stringify({
      WhooshId: whooshId,
      Action: 1052,
      CorrelationId: crypto.randomUUID(),
      DeviceId: 'mcp-server',
      Authorization: '',
    }),
  });
  const personal = result?.PlayerDataStruct?.PlayerPersonalStruct;
  if (!personal) throw new McpError(-32603, 'Unexpected player-data response (no PlayerPersonalStruct)');
  const num = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null);
  return {
    ftp: typeof personal.FtpPlayer === 'number' ? personal.FtpPlayer : 0,
    allTimeBests: {
      '5s': num(personal.BestPower5Second),
      '1min': num(personal.BestPower1Minute),
      '5min': num(personal.BestPower5Minute),
      '20min': num(personal.BestPower20Minute),
    },
  };
}

export async function fetchGhostRides(client: MyWhooshClient): Promise<GhostRide[]> {
  const whooshId = client.getWhooshId();
  if (!whooshId) throw new McpError(-32600, 'Not authenticated');
  const result = await client.get(`/free-ride/player-ghost-ride-data?whooshPlayerId=${whooshId}`);
  const list = result?.UploadedGhostRideInfo;
  if (!Array.isArray(list)) return [];
  return list
    .filter((g: any) => g && g.RideId !== undefined && typeof g.TimeEpoch === 'number')
    .map((g: any) => ({
      RideId: String(g.RideId),
      RideName: String(g.RideName ?? ''),
      TotalDuration: Number(g.TotalDuration),
      TimeEpoch: g.TimeEpoch,
      FileLink: typeof g.FileLink === 'string' && g.FileLink ? g.FileLink : null,
    }));
}

export async function fetchCompletedTasks(
  client: MyWhooshClient,
  startEpoch: number,
  endEpoch: number
): Promise<CalendarTask[]> {
  const tasks = new Map<string, CalendarTask>();
  const chunk = TASK_CHUNK_DAYS * 86400;
  for (let from = startEpoch; from <= endEpoch; from += chunk) {
    const to = Math.min(endEpoch, from + chunk - 1);
    const query = new URLSearchParams({ startDate: String(from), endDate: String(to) });
    const result = await client.get(`/task/date-range-task-list?${query}`, { baseUrl: 'SERVICE14' });
    const list = result?.data?.taskList;
    if (!Array.isArray(list)) continue;
    for (const t of list) {
      if (t?.TaskState !== 'E_Completed' || typeof t.TaskStartedTimeEpoc !== 'number') continue;
      tasks.set(String(t.TaskId), {
        TaskId: String(t.TaskId),
        TaskName: String(t.TaskName ?? ''),
        TaskTypeId: String(t.TaskTypeId ?? ''),
        TaskState: t.TaskState,
        TaskStartedTimeEpoc: t.TaskStartedTimeEpoc,
        TaskEndEpochTime: typeof t.TaskEndEpochTime === 'number' ? t.TaskEndEpochTime : t.TaskStartedTimeEpoc,
        MapId: typeof t.MapId === 'number' && t.MapId > 0 ? t.MapId : null,
        TSS: typeof t.TSS === 'number' ? t.TSS : null,
      });
    }
  }
  return [...tasks.values()];
}

let routeNameCache: Map<string, string> | null = null;
async function fetchRouteNames(client: MyWhooshClient): Promise<Map<string, string>> {
  if (routeNameCache) return routeNameCache;
  const names = new Map<string, string>();
  try {
    const worlds = await client.get('/free-ride/routes');
    for (const world of Array.isArray(worlds) ? worlds : []) {
      for (const route of Array.isArray(world?.Routes) ? world.Routes : []) {
        if (route?.Id !== undefined && route?.Name) names.set(String(route.Id), String(route.Name));
      }
    }
    if (names.size > 0) routeNameCache = names;
  } catch {
    // Route names are cosmetic; fall back to ghost names / ids.
  }
  return names;
}

// ---------- ride index ----------

export function joinRides(ghosts: GhostRide[], tasks: CalendarTask[], routeNames: Map<string, string>): Ride[] {
  const rides: Ride[] = [];
  const usedGhosts = new Set<GhostRide>();

  for (const task of tasks) {
    const routeId = task.MapId !== null ? String(task.MapId) : '';
    let ghost: GhostRide | null = null;
    let bestDelta = Infinity;
    for (const g of ghosts) {
      if (g.RideId !== routeId || usedGhosts.has(g)) continue;
      if (g.TimeEpoch < task.TaskStartedTimeEpoc - MATCH_SLACK_SEC || g.TimeEpoch > task.TaskEndEpochTime + MATCH_SLACK_SEC) continue;
      const delta = Math.abs(g.TimeEpoch - task.TaskEndEpochTime);
      if (delta < bestDelta) {
        bestDelta = delta;
        ghost = g;
      }
    }
    if (ghost) usedGhosts.add(ghost);

    const elapsed = task.TaskEndEpochTime - task.TaskStartedTimeEpoc;
    const hasGhostDuration = ghost && Number.isFinite(ghost.TotalDuration);
    rides.push({
      rideId: toRideId(routeId || '0', task.TaskStartedTimeEpoc),
      routeId,
      startEpoch: task.TaskStartedTimeEpoc,
      route: routeNames.get(routeId) ?? ghost?.RideName ?? null,
      workoutName: task.TaskName || null,
      workoutId: task.TaskTypeId || null,
      durationSec: hasGhostDuration ? round(ghost!.TotalDuration, 1) : elapsed > 0 ? elapsed : null,
      durationSource: hasGhostDuration ? 'ride file' : elapsed > 0 ? 'calendar (elapsed, includes pauses)' : null,
      myWhooshTss: task.TSS,
      hasPowerData: !!ghost?.FileLink,
      ghost,
      task,
    });
  }

  for (const g of ghosts) {
    if (usedGhosts.has(g)) continue;
    rides.push({
      rideId: toRideId(g.RideId, g.TimeEpoch),
      routeId: g.RideId,
      startEpoch: g.TimeEpoch,
      route: routeNames.get(g.RideId) ?? g.RideName ?? null,
      workoutName: null,
      workoutId: null,
      durationSec: Number.isFinite(g.TotalDuration) ? round(g.TotalDuration, 1) : null,
      durationSource: Number.isFinite(g.TotalDuration) ? 'ride file' : null,
      myWhooshTss: null,
      hasPowerData: !!g.FileLink,
      ghost: g,
      task: null,
    });
  }

  return rides.sort((a, b) => a.startEpoch - b.startEpoch);
}

export async function listRidesInRange(client: MyWhooshClient, startEpoch: number, endEpoch: number): Promise<Ride[]> {
  if (endEpoch < startEpoch) throw new McpError(-32602, 'endDate must not be before startDate.');
  if ((endEpoch - startEpoch) / 86400 > MAX_RANGE_DAYS) {
    throw new McpError(-32602, `Date range too large (maximum ${MAX_RANGE_DAYS} days).`);
  }
  const [ghosts, tasks, routeNames] = await Promise.all([
    fetchGhostRides(client),
    fetchCompletedTasks(client, startEpoch, endEpoch),
    fetchRouteNames(client),
  ]);
  const inRange = (r: Ride) => r.startEpoch >= startEpoch && r.startEpoch <= endEpoch;
  return joinRides(ghosts, tasks, routeNames).filter(inRange);
}

/** Resolves "<routeId>-<startEpoch>" (as returned by listRides) or a bare route id (latest ride on that route). */
export async function resolveRide(client: MyWhooshClient, rideId: string): Promise<Ride> {
  const id = rideId.trim();
  const composite = /^(\d+)-(\d+)$/.exec(id);
  const bare = /^\d+$/.test(id);
  if (!composite && !bare) {
    throw new McpError(-32602, `Invalid rideId "${rideId}". Use an id from listRides (e.g. "12-1700000000").`);
  }

  let startEpoch: number;
  if (composite) {
    startEpoch = Number(composite[2]);
  } else {
    const ghost = (await fetchGhostRides(client)).find((g) => g.RideId === id);
    if (!ghost) throw new McpError(-32602, `No ride data found for route ${id}.`);
    startEpoch = ghost.TimeEpoch;
  }

  const rides = await listRidesInRange(client, startEpoch - 86400, startEpoch + 86400);
  const ride = composite
    ? rides.find((r) => r.rideId === id)
    : rides.filter((r) => r.routeId === id && r.hasPowerData).sort((a, b) => b.startEpoch - a.startEpoch)[0];
  if (!ride) throw new McpError(-32602, `Ride "${rideId}" was not found. Use listRides to get valid ride ids.`);
  return ride;
}

// ---------- per-second data ----------

const seriesCache = new Map<string, RideSeries>();

export interface LoadedRide {
  series: RideSeries;
  caveats: string[];
}

export async function loadRideSeries(ride: Ride, profile: Profile | null): Promise<LoadedRide> {
  if (!ride.ghost?.FileLink) {
    throw new McpError(
      -32602,
      `No per-second power data is available for ride ${ride.rideId}. MyWhoosh keeps a ride file only for the most recent ride on each route; a newer ride on route ${ride.routeId} probably replaced it.`
    );
  }
  let series = seriesCache.get(ride.ghost.FileLink);
  if (!series) {
    try {
      series = parseSdFile(await downloadSdFile(ride.ghost.FileLink));
    } catch (e) {
      if (e instanceof SdFileError) throw new McpError(-32603, `Cannot read ride file for ${ride.rideId}: ${e.message}`);
      throw e;
    }
    if (seriesCache.size >= 6) seriesCache.delete(seriesCache.keys().next().value!);
    seriesCache.set(ride.ghost.FileLink, series);
  }

  const caveats: string[] = [];
  const intervals = series.power.length - 1;
  const declared = ride.ghost.TotalDuration;
  if (Number.isFinite(declared) && Math.abs(intervals - declared) > 5) {
    throw new McpError(
      -32603,
      `Ride file for ${ride.rideId} does not match its declared duration (${intervals}s of samples vs ${round(declared, 1)}s). Refusing to report unreliable data.`
    );
  }

  const kj = series.power.reduce((a, b) => a + b, 0) / 1000;
  const calories = series.calories[series.calories.length - 1];
  if (kj > 0 && calories > 0 && (calories / kj < 0.85 || calories / kj > 1.15)) {
    caveats.push(
      `The file's calorie/distance counters are ${round(calories / kj, 2)}x what the power series implies (known to happen on some older multi-lap rides), so the power values could not be cross-checked against energy.`
    );
  }
  if (!series.heartRate.some((h) => h > 0)) caveats.push('No heart-rate data was recorded in this ride file.');

  if (profile) {
    const checks: Array<[string, number, number | null]> = [
      ['5s', 5, profile.allTimeBests['5s']],
      ['1min', 60, profile.allTimeBests['1min']],
      ['5min', 300, profile.allTimeBests['5min']],
      ['20min', 1200, profile.allTimeBests['20min']],
    ];
    for (const [label, window, allTime] of checks) {
      const best = bestPower(series.power, window);
      // The profile stores integer (truncated) values, so allow 1 W.
      if (best !== null && allTime !== null && best > allTime + 1) {
        caveats.push(`Best ${label} power (${round(best)} W) exceeds the profile's all-time best (${allTime} W); treat this ride's data with caution.`);
      }
    }
  }
  return { series, caveats };
}

// ---------- custom workout definitions ----------

export interface WorkoutStep {
  startSec: number;
  durationSec: number;
  type: string;
  intervalId: number;
  targetPercentFtp: number | null;
  targetRange: string | null;
  targetCadence: number | null;
}

export type WorkoutLookup = { steps: WorkoutStep[]; name: string } | { error: string };

let workoutFailure: { at: number; error: string } | null = null;

/** Tries to fetch the definition of a custom workout. Never throws; returns an error description instead. */
export async function fetchCustomWorkout(client: MyWhooshClient, workoutId: string): Promise<WorkoutLookup> {
  if (!(Number(workoutId) >= CUSTOM_WORKOUT_ID_MIN)) {
    return { error: 'Built-in MyWhoosh workouts have no downloadable step definition.' };
  }
  if (workoutFailure && Date.now() - workoutFailure.at < 5 * 60_000) return { error: workoutFailure.error };
  try {
    const whooshId = client.getWhooshId();
    if (!whooshId) return { error: 'Not authenticated' };
    const info = await client.get(`/client/custom-workout-upload/${whooshId}`, { baseUrl: 'COACHING' });
    const zipUrl = info?.data?.workoutZipUrl;
    if (typeof zipUrl !== 'string') return { error: 'No custom workout archive is available on the account.' };
    const parsedUrl = new URL(zipUrl);
    if (parsedUrl.protocol !== 'https:') return { error: 'Unexpected custom workout archive URL.' };
    const response = await fetch(parsedUrl, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) return { error: `Custom workout archive download failed: HTTP ${response.status}` };
    const zip = new AdmZip(Buffer.from(await response.arrayBuffer()));
    for (const entry of zip.getEntries()) {
      if (entry.isDirectory || !entry.entryName.endsWith('.json')) continue;
      let workout: any;
      try {
        workout = JSON.parse(entry.getData().toString('utf8'));
      } catch {
        continue;
      }
      if (String(workout?.Id) === workoutId) {
        const steps = stepsFromDefinition(workout);
        if (steps) return { steps, name: String(workout.Name ?? '') };
        return { error: 'The custom workout definition has an unrecognised step format.' };
      }
    }
    return { error: 'The workout was not found among the custom workouts (it may have been deleted).' };
  } catch (e: any) {
    const message = /sportsModeType/.test(String(e?.message))
      ? 'MyWhoosh server error while listing custom workouts (Cast to Number failed for "sportsModeType"); this is a server-side data problem and cannot be fixed from the client.'
      : `Could not fetch custom workout definitions: ${String(e?.message ?? e).slice(0, 200)}`;
    workoutFailure = { at: Date.now(), error: message };
    return { error: message };
  }
}

export function stepsFromDefinition(workout: any): WorkoutStep[] | null {
  const raw: any[] = Array.isArray(workout?.WorkoutStepsArray)
    ? workout.WorkoutStepsArray
    : workout?.WorkoutSteps && typeof workout.WorkoutSteps === 'object'
      ? Object.values(workout.WorkoutSteps)
      : [];
  if (raw.length === 0) return null;
  raw.sort((a, b) => Number(a?.Id) - Number(b?.Id));
  const steps: WorkoutStep[] = [];
  let t = 0;
  for (const s of raw) {
    const duration = Number(s?.Time);
    if (!Number.isFinite(duration) || duration <= 0) return null;
    const type = String(s?.StepType ?? 'E_Normal');
    const ramp = type === 'E_WarmUp' || type === 'E_CoolDown';
    const free = type === 'E_FreeRide';
    const startP = Number(s?.StartPower);
    const endP = Number(s?.EndPower);
    const power = Number(s?.Power);
    let target: number | null = null;
    let range: string | null = null;
    if (ramp && startP > 0 && endP > 0) {
      target = round(((startP + endP) / 2) * 100, 1);
      range = `${round(startP * 100)}-${round(endP * 100)}`;
    } else if (!free && power > 0) {
      target = round(power * 100, 1);
    }
    steps.push({
      startSec: t,
      durationSec: duration,
      type,
      intervalId: Number(s?.IntervalId) || 0,
      targetPercentFtp: target,
      targetRange: range,
      targetCadence: Number(s?.Rpm) > 0 ? Number(s.Rpm) : null,
    });
    t += duration;
  }
  return steps;
}
