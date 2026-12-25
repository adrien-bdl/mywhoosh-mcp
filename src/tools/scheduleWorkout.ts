import { z } from 'zod';
import { CallToolResult, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { MyWhooshClient } from '../clients/mywhoosh.js';
import { SPORT_MODE } from '../data/officialWorkouts.js';
import { asMcpError, McpError } from './utils/toolHelpers.js';
import { defaultTimeZone, formatInTimeZone, zonedLocalToUtcEpochSeconds } from './utils/timezone.js';
import { findWorkout, loadLibrary } from './utils/workoutLibrary.js';

export const method = 'scheduleWorkout';
export const description =
  'Schedule an official catalogue workout on the MyWhoosh calendar. Fills name, duration and TSS from the catalogue ' +
  'and creates an E_Simple_Workout task. Refuses if the same workout id is already on the calendar at the same start time. ' +
  'localDateTime is civil time in the given IANA timezone (default: MYWHOOSH_TIMEZONE or the host timezone).';
export const parameters = z.object({
  workoutId: z.union([z.number(), z.string()]).describe('Official workout id from searchWorkouts / getWorkout'),
  localDateTime: z.string().describe('Local start time, e.g. 2026-12-24T07:00 or 2026-12-24T07:00:00'),
  timezone: z.string().default(defaultTimeZone()).describe('IANA timezone for localDateTime (default: MYWHOOSH_TIMEZONE or the host timezone)'),
  sport: z.enum(['cycling', 'running', 'rowing']).optional().describe('Sport if the workout id exists in more than one library'),
});

interface CalendarTaskRow {
  TaskId?: string;
  TaskTypeId?: string | number;
  TaskStartedTimeEpoc?: number | string;
  TaskName?: string;
  TaskState?: string;
}

export function extractTaskList(result: unknown): CalendarTaskRow[] {
  if (!result || typeof result !== 'object') return [];
  const root = result as Record<string, unknown>;
  const data = root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : root;
  const list = data.taskList ?? data.TaskList ?? root.taskList;
  return Array.isArray(list) ? (list as CalendarTaskRow[]) : [];
}

export function findDuplicateTask(
  tasks: CalendarTaskRow[],
  workoutId: string,
  startEpoch: number
): CalendarTaskRow | undefined {
  return tasks.find((task) => {
    const id = String(task.TaskTypeId ?? '');
    const start = Number(task.TaskStartedTimeEpoc);
    return id === workoutId && start === startEpoch;
  });
}

export async function handler(
  args: z.infer<typeof parameters>,
  extra: { client: MyWhooshClient }
): Promise<CallToolResult> {
  try {
    if (!extra.client.isAuthenticated()) {
      throw new McpError(ErrorCode.InvalidRequest, 'Not authenticated. Call login first.');
    }

    const workoutIdNum = typeof args.workoutId === 'string' ? Number(args.workoutId) : args.workoutId;
    if (!Number.isFinite(workoutIdNum)) {
      throw new McpError(ErrorCode.InvalidParams, `Invalid workout id: ${args.workoutId}`);
    }

    const hit = findWorkout(loadLibrary(), workoutIdNum, args.sport);
    if (!hit) {
      throw new McpError(ErrorCode.InvalidParams, `No official workout with id ${workoutIdNum}. Run searchWorkouts first.`);
    }

    let startEpoch: number;
    try {
      startEpoch = zonedLocalToUtcEpochSeconds(args.localDateTime, args.timezone);
    } catch (error) {
      throw new McpError(ErrorCode.InvalidParams, error instanceof Error ? error.message : String(error));
    }

    const durationSec = hit.workout.Time;
    const endEpoch = startEpoch + durationSec;
    const workoutId = String(hit.workout.Id);

    const query = new URLSearchParams({
      startDate: String(startEpoch - 86400),
      endDate: String(endEpoch + 86400),
    });
    const existing = await extra.client.get(`/task/date-range-task-list?${query}`, { baseUrl: 'SERVICE14' });
    const duplicate = findDuplicateTask(extractTaskList(existing), workoutId, startEpoch);
    if (duplicate) {
      throw new McpError(
        ErrorCode.InvalidParams,
        `Workout ${workoutId} is already scheduled at ${formatInTimeZone(startEpoch, args.timezone)}` +
          (duplicate.TaskId ? ` (task ${duplicate.TaskId})` : '') +
          '. Refusing to create a duplicate.'
      );
    }

    const payload = {
      TaskId: '',
      TaskType: 'E_Simple_Workout',
      TaskStartedTimeEpoc: startEpoch,
      TaskTypeId: workoutId,
      CurDayId: '',
      TaskState: 'E_NotStarted',
      DayNo: 0,
      TaskEndEpochTime: endEpoch,
      MapId: 0,
      TaskName: hit.workout.Name,
      TaskDescription: hit.workout.Description || '',
      TotalKilometers: 0,
      TotalElevation: 0,
      TSS: hit.workout.TSS ?? 0,
      SportMode: SPORT_MODE[hit.sport],
    };

    const result = await extra.client.post('/task/create', {
      baseUrl: 'SERVICE14',
      body: JSON.stringify(payload),
    });

    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          scheduled: {
            workoutId: hit.workout.Id,
            name: hit.workout.Name,
            sport: hit.sport,
            timezone: args.timezone,
            localDateTime: args.localDateTime,
            startEpoch,
            endEpoch,
            durationSec,
            tss: hit.workout.TSS,
          },
          createTaskResult: result,
        }, null, 2),
      }],
    };
  } catch (e) {
    if (e instanceof McpError) throw e;
    throw asMcpError(e);
  }
}
