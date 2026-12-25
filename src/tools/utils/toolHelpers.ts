import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';

export { McpError };

export function asMcpError(error: unknown): McpError {
  const message = error instanceof Error ? error.message : String(error);
  return new McpError(ErrorCode.InternalError, message);
}

/**
 * The coaching service answers custom-workout listing with a 500 CastError ("Cast to Number failed for value
 * "NaN" ... path "sportsModeType") when a stored CustomWorkout document has no numeric sportsModeType. Nothing the
 * client sends in the GET influences this, so give an actionable message instead of the raw server error.
 */
export function explainSportsModeTypeError(error: unknown): McpError | null {
  const message = error instanceof Error ? error.message : String(error);
  if (!/sportsModeType/.test(message)) return null;
  return new McpError(
    ErrorCode.InternalError,
    'MyWhoosh could not list your custom workouts: the server failed with "Cast to Number failed for NaN at path sportsModeType". ' +
      'This is a server-side data problem (a stored custom workout has no valid sportsModeType, e.g. one uploaded without it) ' +
      'and cannot be fixed by the client request. Re-uploading the affected workout with a valid SportsModeType, or contacting MyWhoosh support, should resolve it.'
  );
}
