import test from 'node:test';
import assert from 'node:assert/strict';
import { bestPower, detectEfforts, mean, normalizedPower, trainingStressScore } from './powerAnalysis.js';
import { CalendarTask, GhostRide, joinRides, parseDateInput, stepsFromDefinition } from './rideData.js';

test('bestPower finds the best window and returns null for short rides', () => {
  const p = [100, 100, 300, 300, 300, 100, 100];
  assert.equal(bestPower(p, 3), 300);
  assert.equal(bestPower(p, 2), 300);
  assert.equal(bestPower(p, 20), null);
});

test('normalizedPower equals power for a constant effort and exceeds average for variable power', () => {
  assert.equal(Math.round(normalizedPower(Array(600).fill(200))!), 200);
  const variable = Array.from({ length: 1200 }, (_, i) => (Math.floor(i / 60) % 2 === 0 ? 100 : 300));
  assert.ok(normalizedPower(variable)! > mean(variable));
  assert.equal(normalizedPower([100, 100]), null);
});

test('TSS is 100 for one hour at FTP', () => {
  const { intensityFactor, tss } = trainingStressScore(3600, 250, 250);
  assert.equal(intensityFactor, 1);
  assert.equal(Math.round(tss), 100);
});

test('detectEfforts finds the work blocks in a structured ride', () => {
  const trace = [
    ...Array(300).fill(140), // warm-up
    ...[0, 1, 2].flatMap(() => [...Array(300).fill(260), ...Array(180).fill(130)]),
  ];
  const efforts = detectEfforts(trace, { ftp: 280, minPercentFtp: 75, minDurationSec: 60 });
  assert.equal(efforts.length, 3);
  efforts.forEach((e, i) => {
    assert.ok(Math.abs(e.startSec - (300 + i * 480)) <= 5, `start ${e.startSec}`);
    assert.ok(Math.abs(e.durationSec - 300) <= 8, `duration ${e.durationSec}`);
  });
});

test('detectEfforts finds nothing in a steady easy ride', () => {
  assert.deepEqual(detectEfforts(Array(1800).fill(150), { ftp: 280, minPercentFtp: 75, minDurationSec: 60 }), []);
});

test('stepsFromDefinition converts FTP multipliers, ramps and offsets', () => {
  const steps = stepsFromDefinition({
    WorkoutStepsArray: [
      { Id: 2, StepType: 'E_Normal', Power: 1.1, Time: 120, IntervalId: 1, Rpm: 90 },
      { Id: 1, StepType: 'E_WarmUp', Power: 0, StartPower: 0.5, EndPower: 0.7, Time: 60 },
      { Id: 3, StepType: 'E_FreeRide', Power: 0, Time: 30 },
    ],
  })!;
  assert.equal(steps.length, 3);
  assert.deepEqual([steps[0].startSec, steps[0].targetPercentFtp, steps[0].targetRange], [0, 60, '50-70']);
  assert.deepEqual([steps[1].startSec, steps[1].targetPercentFtp, steps[1].intervalId, steps[1].targetCadence], [60, 110, 1, 90]);
  assert.equal(steps[2].targetPercentFtp, null);
  assert.equal(stepsFromDefinition({ WorkoutStepsArray: [] }), null);
  assert.equal(stepsFromDefinition({ WorkoutStepsArray: [{ Id: 1, Time: 'x' }] }), null);
});

test('joinRides matches ghost files to tasks by route and time, keeps unmatched ghosts', () => {
  const ghosts: GhostRide[] = [
    { RideId: '10', RideName: 'Route A', TotalDuration: 600.4, TimeEpoch: 1_000_600, FileLink: 'https://x.cloudfront.net/a.sd' },
    { RideId: '20', RideName: 'Route B', TotalDuration: 300, TimeEpoch: 5_000_000, FileLink: 'https://x.cloudfront.net/b.sd' },
  ];
  const tasks: CalendarTask[] = [
    { TaskId: 't1', TaskName: 'Workout 1', TaskTypeId: '405', TaskState: 'E_Completed', TaskStartedTimeEpoc: 1_000_000, TaskEndEpochTime: 1_000_650, MapId: 10, TSS: 42 },
    { TaskId: 't2', TaskName: 'Older workout', TaskTypeId: '406', TaskState: 'E_Completed', TaskStartedTimeEpoc: 500_000, TaskEndEpochTime: 500_900, MapId: 10, TSS: 30 },
  ];
  const rides = joinRides(ghosts, tasks, new Map([['10', 'Route A']]));
  assert.equal(rides.length, 3);
  const [older, matched, ghostOnly] = rides;
  assert.equal(older.hasPowerData, false);
  assert.equal(matched.hasPowerData, true);
  assert.equal(matched.rideId, '10-1000000');
  assert.equal(matched.durationSec, 600.4);
  assert.equal(matched.myWhooshTss, 42);
  assert.equal(ghostOnly.workoutName, null);
  assert.equal(ghostOnly.rideId, '20-5000000');
});

test('parseDateInput validates and handles end of day', () => {
  assert.equal(parseDateInput('2026-12-09', false), Date.UTC(2026, 11, 9) / 1000);
  assert.equal(parseDateInput('2026-12-09', true), Date.UTC(2026, 11, 10) / 1000 - 1);
  assert.throws(() => parseDateInput('09/12/2026', false));
});
