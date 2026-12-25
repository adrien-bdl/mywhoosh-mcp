import { z } from 'zod';
import { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { MyWhooshClient } from '../clients/mywhoosh.js';
import { asMcpError, McpError } from './utils/toolHelpers.js';

const SECRET_KEY = /token|secret|password|authorization|refresh/i;

export function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEY.test(key) ? '[redacted]' : redactSecrets(nested);
  }
  return out;
}

export const method = 'getFitnessNetwork';
export const description =
  'Get connected fitness networks (Strava, Garmin, etc.). Access and refresh tokens are redacted.';
export const parameters = z.object({});

export async function handler(
  _args: z.infer<typeof parameters>,
  extra: { client: MyWhooshClient }
): Promise<CallToolResult> {
  try {
    const result = await extra.client.get('/player/fitness-network', { baseUrl: 'SERVICE26' });
    return {
      content: [{ type: 'text', text: JSON.stringify(redactSecrets(result), null, 2) }],
    };
  } catch (e) {
    if (e instanceof McpError) throw e;
    throw asMcpError(e);
  }
}
