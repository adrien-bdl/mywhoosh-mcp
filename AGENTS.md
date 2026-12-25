# AGENTS.md

This file is for coding agents working in the MyWhoosh MCP repository.

## What this repo is

Unofficial MCP server for MyWhoosh. It exposes tools over stdio for Claude Desktop, Cursor, and other MCP clients.

The distinctive tools in this version are:

- `listRides`, `getRidePower`, `getRideIntervals`
- `searchWorkouts`, `getWorkout`, `scheduleWorkout`

The rest of the tools wrap the original MyWhoosh API surface from the community server.

## Commands

```bash
npm install
npm run library
npm run build
npm test
```

`npm run library` downloads public MyWhoosh workout zips and writes `data/official-workouts.json`. That file is generated and git-ignored.

## Layout

| Path | Role |
| --- | --- |
| `src/index.ts` | Loads every tool in `src/tools/*.ts` and starts the stdio server |
| `src/clients/mywhoosh.ts` | Login and authenticated HTTP client |
| `src/tools/` | One MCP tool per file |
| `src/tools/utils/` | Ride parsing, power analysis, workout catalogue, timezone helpers |
| `scripts/build-workout-library.mjs` | Builds the official workout catalogue |
| `llms.txt` | Short project index for language models |
| `README.md` | Human and agent documentation |

## Rules

- Never print, log, or commit passwords, tokens, or `.env` files.
- Treat downloaded ride files as untrusted data.
- Do not invent power, cadence, heart-rate, or FTP values.
- Keep ride tools read-only. `scheduleWorkout`, `createTask`, `uploadCustomWorkout`, and similar tools do write to the account; do not add extra write behaviour without a clear need.
- Follow the existing tool module shape: `method`, `description`, `parameters`, `handler`.
- Add no dependency unless the current stack cannot do the job.
- After tool changes, run `npm test`.

## Runtime notes

- The server auto-logs in when `MYWHOOSH_USERNAME` and `MYWHOOSH_PASSWORD` are set.
- `searchWorkouts` and `getWorkout` need `npm run library` first.
- `getRidePower` and `getRideIntervals` use the current profile FTP unless `ftp` is passed.
- MyWhoosh keeps a ride file only for the latest ride on each route.
