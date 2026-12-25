import { z } from 'zod';
import { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { MyWhooshClient } from '../clients/mywhoosh.js';
import { asMcpError, McpError } from './utils/toolHelpers.js';
import { loadLibrary, searchLibrary } from './utils/workoutLibrary.js';

export const method = 'searchWorkouts';
export const description =
  'Search MyWhoosh official workouts from the local catalogue (run npm run library first). ' +
  'Returns compact rows: id, sport, name, category, duration, TSS, IF. ' +
  'durationMin/durationMax are in minutes. Use getWorkout(id) for the full step structure. ' +
  'Does not call the MyWhoosh account API.';
export const parameters = z.object({
  query: z.string().optional().describe('Case-insensitive text match on name, description, author, category, or id'),
  category: z.string().optional().describe('Category name filter, e.g. Sweet Spot or VO2'),
  durationMin: z.number().nonnegative().optional().describe('Minimum duration in minutes'),
  durationMax: z.number().positive().optional().describe('Maximum duration in minutes'),
  tssMin: z.number().optional().describe('Minimum TSS'),
  tssMax: z.number().optional().describe('Maximum TSS'),
  ifMin: z.number().optional().describe('Minimum intensity factor'),
  ifMax: z.number().optional().describe('Maximum intensity factor'),
  sport: z.enum(['cycling', 'running', 'rowing']).optional().describe('Limit to one sport. Default: search all sports in the catalogue'),
  limit: z.number().int().min(1).max(100).default(20).describe('Page size (default 20, max 100)'),
  offset: z.number().int().min(0).default(0).describe('Number of matching rows to skip'),
});

export async function handler(
  args: z.infer<typeof parameters>,
  _extra: { client: MyWhooshClient }
): Promise<CallToolResult> {
  try {
    const library = loadLibrary();
    const result = searchLibrary(library, args);
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          ...result,
          catalogue: {
            cycling: library.cycling.workouts.length,
            running: library.running.workouts.length,
            rowing: library.rowing.workouts.length,
            generatedAt: library.cycling.generatedAt,
          },
        }, null, 2),
      }],
    };
  } catch (e) {
    if (e instanceof McpError) throw e;
    throw asMcpError(e);
  }
}
