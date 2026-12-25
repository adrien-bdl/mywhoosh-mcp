# MyWhoosh MCP

Unofficial [Model Context Protocol](https://modelcontextprotocol.io/) server for MyWhoosh.

Use Claude Desktop, Cursor, or another MCP client to inspect MyWhoosh rides, search official workouts, schedule sessions, and call the rest of the MyWhoosh API in natural language.

This repository is an independent version of [mywhoosh-community/mywhoosh-mcp-server](https://github.com/mywhoosh-community/mywhoosh-mcp-server). It keeps the original API tools and adds completed-ride power analysis, official workout search, and safer defaults.

It is not affiliated with MyWhoosh.

## Why this server

- **Ride analysis:** `listRides`, `getRidePower`, and `getRideIntervals` summarise completed rides without dumping per-second data.
- **Official workouts:** `searchWorkouts` and `getWorkout` read MyWhoosh's public catalogue. `scheduleWorkout` puts a workout on the calendar and refuses an exact duplicate.
- **Safer defaults:** ride files are treated as untrusted data, custom-workout listing errors are explained, and fitness-network tokens are redacted.

## Comparison

| Project | Best for | Notes |
| --- | --- | --- |
| [mywhoosh-community/mywhoosh-mcp-server](https://github.com/mywhoosh-community/mywhoosh-mcp-server) | Original MyWhoosh API wrapper | Login, profile, calendar, custom workouts, and related endpoints. |
| **mywhoosh-mcp** (this repo) | Training use with an assistant | Same base API tools, plus ride power summaries, official workout search, and calendar scheduling from the catalogue. |

Choose this repo if you want an assistant to answer questions such as "how did my last ride go?" or "find a 60-minute threshold workout and schedule it tomorrow".

## Tools

| Category | Function | Short description |
| --- | --- | --- |
| Auth and account | `login` | Sign in to MyWhoosh. Needed before most tools. |
| Auth and account | `registerUser` | Create a new MyWhoosh account. |
| Auth and account | `updatePlayerData` | Update profile data such as equipment or settings. |
| Auth and account | `redeemCoupon` | Redeem a coupon for coins or gems. |
| Auth and account | `getFitnessNetwork` | List connected networks such as Strava or Garmin. Tokens are redacted. |
| Ride analysis | `listRides` | List completed rides in a date range, with route, workout, duration, and ride id. |
| Ride analysis | `getRidePower` | Summarise one ride: average, NP, max, IF, TSS, best efforts, and % of FTP. |
| Ride analysis | `getRideIntervals` | Break a ride into intervals, using the workout definition or detected power blocks. |
| Ride analysis | `getPlayerGhostRideData` | Fetch raw ghost-ride metadata and `.sd` file links. |
| Ride analysis | `getPendingRide` | Fetch a pending ride waiting for recovery. |
| Ride analysis | `getPlayerDistance` | Get distance totals for a number of days. |
| Official workouts | `searchWorkouts` | Search the local official catalogue by name, category, duration, TSS, or IF. |
| Official workouts | `getWorkout` | Return one official workout, including its step structure. |
| Official workouts | `scheduleWorkout` | Schedule an official workout on the calendar, refusing an exact duplicate. |
| Calendar | `getDateRangeTaskList` | List calendar tasks in a date range. |
| Calendar | `createTask` | Create a calendar task for a workout, event, or free ride. |
| Calendar | `deleteTask` | Delete a calendar task. |
| Calendar | `downloadCalendarWorkouts` | Download the player's calendar workout file. |
| Custom workouts | `uploadCustomWorkout` | Upload or update custom cycling workouts. |
| Custom workouts | `downloadCustomWorkoutsFromS3` | Download and parse custom workouts from MyWhoosh storage. |
| Custom workouts | `getCustomWorkoutUpload` | Get the storage URL used to download custom workouts. |
| Custom workouts | `deleteCustomWorkout` | Delete a custom workout. |
| Custom workouts | `downloadFavoriteWorkouts` | Download the player's favourite workouts. |
| Workouts and coaching | `getGroupWorkouts` | List available group workouts. |
| Workouts and coaching | `getCoaches` | List available coaches. |
| Workouts and coaching | `getVOD` | List video-on-demand workout content. |
| Profile and progress | `getPlayerData` | Get profile stats, including FTP and best powers. |
| Profile and progress | `getPlayerAchievements` | Get achievement progress. |
| Profile and progress | `getPlayerTrophiesJerseys` | Get trophies and earned jerseys. |
| Profile and progress | `getSeasonPassProgress` | Get season pass progress. |
| Social | `getMyFriends` | List friends and who is online. |
| World and routes | `getRoutes` | List free-ride routes by world. |
| World and routes | `getJunctionInfo` | Get junction and route information. |
| World and routes | `getWorldRoutePlayerCount` | Get current player and bot counts per world and route. |
| World and routes | `getEvents` | List upcoming and current events. |
| World and routes | `getTreasureHunt` | Get treasure hunt gate information. |
| World and routes | `getDraftingPeloton` | Get drafting peloton and wind configuration. |
| Missions and challenges | `getMissions` | List available missions and challenges. |
| Missions and challenges | `getMissionProgress` | Get mission challenge progress. |
| Missions and challenges | `getChallenges` | List challenges and achievements. |
| Game and bots | `getGameTitleData` | Get game configuration, worlds, and version info. |
| Game and bots | `getEnvironmentByAppVersion` | Get the environment type for an app version. |
| Game and bots | `getMaintenanceStatus` | Get maintenance status. Does not require login. |
| Game and bots | `getServerTime` | Get the current server time. |
| Game and bots | `getAgeConfig` | Get age-based feature access rules. |
| Game and bots | `getConnectappHost` | Get connect-app host information for the player. |
| Game and bots | `getPacerBot` | Get pacer bot configurations. |
| Game and bots | `getControllableBots` | Get controllable companion bot configurations. |
| Shop and rewards | `getGarageItems` | Get garage and shop item metadata. |
| Shop and rewards | `getBundleInfo` | Get shop bundle information. |
| Shop and rewards | `getCalculations` | Get XP, coin, and level progression data. |
| Leaderboards | `getArcadeLeaderboard` | Get the arcade mode leaderboard. |
| Leaderboards | `getAllPlayerLeaderboards` | Get the player's arcade leaderboards. |

## Requirements

- Node.js 18 or newer
- A MyWhoosh account
- An MCP client such as Claude Desktop or Cursor

## Install

```bash
git clone https://github.com/adrien-bdl/mywhoosh-mcp.git
cd mywhoosh-mcp
npm install
npm run library
npm run build
npm test
```

`npm run library` downloads MyWhoosh's public official-workout zips. It does not log in. Re-run it when you want to refresh the catalogue, then rebuild and restart the MCP client.

## Configure

Put your credentials in the MCP client config, not in the repository.

```json
{
  "mcpServers": {
    "mywhoosh-mcp": {
      "command": "node",
      "args": ["PATH_TO_PROJECT/build/index.js"],
      "env": {
        "MYWHOOSH_USERNAME": "your-email",
        "MYWHOOSH_PASSWORD": "your-password"
      }
    }
  }
}
```

Replace `PATH_TO_PROJECT` with the absolute path to this folder.

Claude Desktop config locations:

- Windows: `%APPDATA%\Claude\claude_desktop_config.json`
- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Linux: `~/.config/Claude/claude_desktop_config.json`

Optional environment variables:

- `MYWHOOSH_TIMEZONE` — IANA timezone used by `scheduleWorkout` when `timezone` is omitted. Defaults to the host timezone.
- `MYWHOOSH_WORKOUT_LIBRARY` — path to `official-workouts.json` if it is not in `data/`.

After changing the code or config, restart the MCP client.

## Ride analysis

- `listRides(startDate, endDate)` — completed rides in a UTC date range, with route, workout name, duration, and `rideId`
- `getRidePower(rideId, ftp?)` — duration, average / normalised / max power, IF, TSS, best 5s / 1min / 5min / 20min, and % of FTP
- `getRideIntervals(rideId, ftp?)` — per-interval target vs actual power and cadence

Limitations:

- Per-second data comes from ghost-ride `.sd` files. MyWhoosh keeps only the most recent ride on each route.
- Heart rate is often missing from those files.
- Ghost `TotalDistance` and `Elevation` are unreliable and are not used.
- FTP is the current profile FTP unless you pass `ftp`.
- Built-in workout step definitions are not downloadable. Custom workout listing currently fails on the MyWhoosh server with a `sportsModeType` NaN error, so intervals are then detected from the power trace and labelled `detected`.

## Official workouts

These tools read the local catalogue built by `npm run library`. Search and get do not need a login. Scheduling does.

- `searchWorkouts(...)` — compact catalogue rows
- `getWorkout(id, sport?)` — full workout including steps
- `scheduleWorkout(workoutId, localDateTime, timezone?, sport?)` — creates an `E_Simple_Workout` task and refuses an exact duplicate

Favourite add/remove is not implemented.

Catalogue extraction is ported from [alexan/mywhoosh-mcp-server](https://github.com/alexan/mywhoosh-mcp-server) (Apache-2.0). Zip URLs live in `scripts/workout-library-sources.json`. Downloads go only to `prod-cdn-assets.mywhoosh.com` and send no credentials.

## Example prompts

- "List my rides from the last 30 days."
- "Show the power summary for my latest ride."
- "Break my latest ride into intervals."
- "Find a 60-minute threshold workout."
- "Schedule workout 405 tomorrow at 07:00."
- "What is my current FTP and 20-minute best power?"

## For agents and language models

- Start with [llms.txt](llms.txt) for a short index of this project.
- Use [AGENTS.md](AGENTS.md) when working in this repository.
- Prefer the compact ride tools over raw ghost-ride dumps.
- Never invent power, cadence, or heart-rate values. If a ride file is missing, say so.

## Attribution

This project started from [mywhoosh-community/mywhoosh-mcp-server](https://github.com/mywhoosh-community/mywhoosh-mcp-server). Workout catalogue extraction is ported from [alexan/mywhoosh-mcp-server](https://github.com/alexan/mywhoosh-mcp-server). See [NOTICE](NOTICE).

## License

Apache License 2.0. See [LICENSE](LICENSE).
