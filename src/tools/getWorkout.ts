import { z } from 'zod';
import { CallToolResult, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { MyWhooshClient } from '../clients/mywhoosh.js';
import { asMcpError, McpError } from './utils/toolHelpers.js';
import { compactWorkout, findWorkout, loadLibrary } from './utils/workoutLibrary.js';

export const method = 'getWorkout';
export const description =
  'Return one official workout from the local catalogue, including the full step structure (power as FTP multipliers, time in seconds). ' +
  'Ids such as 405 and 701 are cycling library workouts when present. Does not call the MyWhoosh account API.';
export const parameters = z.object({
  id: z.union([z.number(), z.string()]).describe('Official workout id from searchWorkouts'),
  sport: z.enum(['cycling', 'running', 'rowing']).optional().describe('Sport if the same id exists in more than one library'),
});

export async function handler(
  args: z.infer<typeof parameters>,
  _extra: { client: MyWhooshClient }
): Promise<CallToolResult> {
  try {
    const id = typeof args.id === 'string' ? Number(args.id) : args.id;
    if (!Number.isFinite(id)) throw new McpError(ErrorCode.InvalidParams, `Invalid workout id: ${args.id}`);
    const hit = findWorkout(loadLibrary(), id, args.sport);
    if (!hit) throw new McpError(ErrorCode.InvalidParams, `No official workout with id ${id}${args.sport ? ` in ${args.sport}` : ''}`);
    return { content: [{ type: 'text', text: JSON.stringify(compactWorkout(hit), null, 2) }] };
  } catch (e) {
    if (e instanceof McpError) throw e;
    throw asMcpError(e);
  }
}
