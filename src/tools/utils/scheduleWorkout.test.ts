import test from 'node:test';
import assert from 'node:assert/strict';
import { handler as scheduleHandler, extractTaskList, findDuplicateTask } from '../scheduleWorkout.js';
import { writeFixtureLibrary } from './workoutLibrary.fixture.js';

interface Call {
  method: 'get' | 'post';
  endpoint: string;
  body?: string;
}

function mockClient(options: {
  tasks?: unknown[];
  authenticated?: boolean;
}) {
  const calls: Call[] = [];
  return {
    calls,
    client: {
      isAuthenticated: () => options.authenticated !== false,
      getWhooshId: () => 'whoosh-test',
      get: async (endpoint: string) => {
        calls.push({ method: 'get', endpoint });
        return { data: { taskList: options.tasks ?? [] } };
      },
      post: async (endpoint: string, req: { body?: string }) => {
        calls.push({ method: 'post', endpoint, body: req.body });
        return { status: true, data: { TaskId: 'created-1' } };
      },
    },
  };
}

test('extractTaskList and findDuplicateTask match workout id and start time', () => {
  const tasks = extractTaskList({
    data: { taskList: [{ TaskId: 't1', TaskTypeId: '405', TaskStartedTimeEpoc: 1000 }] },
  });
  assert.equal(findDuplicateTask(tasks, '405', 1000)?.TaskId, 't1');
  assert.equal(findDuplicateTask(tasks, '405', 1001), undefined);
  assert.equal(findDuplicateTask(tasks, '701', 1000), undefined);
});

test('scheduleWorkout fills catalogue fields and posts createTask payload', async () => {
  writeFixtureLibrary();
  const mock = mockClient({ tasks: [] });
  const result = await scheduleHandler(
    { workoutId: 405, localDateTime: '2026-01-15T07:00:00', timezone: 'Europe/Amsterdam' },
    { client: mock.client as any }
  );
  const body = JSON.parse((result.content[0] as { text: string }).text);
  assert.equal(body.scheduled.workoutId, 405);
  assert.equal(body.scheduled.name, 'Endurance 60');
  assert.equal(body.scheduled.tss, 45);
  assert.equal(body.scheduled.startEpoch, Date.parse('2026-01-15T06:00:00Z') / 1000);
  assert.equal(body.scheduled.endEpoch, body.scheduled.startEpoch + 3600);

  const post = mock.calls.find((c) => c.method === 'post');
  assert.ok(post);
  assert.equal(post?.endpoint, '/task/create');
  const payload = JSON.parse(post?.body ?? '{}');
  assert.equal(payload.TaskType, 'E_Simple_Workout');
  assert.equal(payload.TaskTypeId, '405');
  assert.equal(payload.TaskName, 'Endurance 60');
  assert.equal(payload.TSS, 45);
  assert.equal(payload.TaskEndEpochTime, payload.TaskStartedTimeEpoc + 3600);
  assert.equal(payload.SportMode, 'E_Cycling');
  assert.equal(mock.calls.filter((c) => c.method === 'post').length, 1);
});

test('scheduleWorkout refuses an exact duplicate and does not create', async () => {
  writeFixtureLibrary();
  const startEpoch = Date.parse('2026-07-15T05:00:00Z') / 1000;
  const mock = mockClient({
    tasks: [{ TaskId: 'already', TaskTypeId: '701', TaskStartedTimeEpoc: startEpoch, TaskState: 'E_NotStarted' }],
  });
  await assert.rejects(
    () => scheduleHandler(
      { workoutId: '701', localDateTime: '2026-07-15T07:00:00', timezone: 'Europe/Amsterdam' },
      { client: mock.client as any }
    ),
    /already scheduled|duplicate/i
  );
  assert.equal(mock.calls.filter((c) => c.method === 'post').length, 0);
});

test('scheduleWorkout requires authentication and does not write', async () => {
  writeFixtureLibrary();
  const mock = mockClient({ authenticated: false });
  await assert.rejects(
    () => scheduleHandler(
      { workoutId: 405, localDateTime: '2026-01-15T07:00:00', timezone: 'Europe/Amsterdam' },
      { client: mock.client as any }
    ),
    /Not authenticated/
  );
  assert.equal(mock.calls.length, 0);
});
