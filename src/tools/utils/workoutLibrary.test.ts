import test from 'node:test';
import assert from 'node:assert/strict';
import { handler as searchHandler } from '../searchWorkouts.js';
import { handler as getHandler } from '../getWorkout.js';
import { findWorkout, searchLibrary } from './workoutLibrary.js';
import { fixtureLibrary, writeFixtureLibrary } from './workoutLibrary.fixture.js';

test('searchLibrary finds ids 405 and 701 and applies duration/TSS/IF filters', () => {
  const library = fixtureLibrary();
  const byId = searchLibrary(library, { query: '405', sport: 'cycling' });
  assert.equal(byId.workouts[0]?.id, 405);

  const sweet = searchLibrary(library, { query: 'sweet', category: 'sweet', durationMin: 40, durationMax: 50, tssMin: 60, ifMin: 0.8 });
  assert.equal(sweet.total, 1);
  assert.equal(sweet.workouts[0]?.id, 701);
  assert.equal(sweet.workouts[0]?.durationMin, 45);

  const page = searchLibrary(library, { sport: 'cycling', limit: 1, offset: 1 });
  assert.equal(page.total, 3);
  assert.equal(page.workouts.length, 1);
});

test('findWorkout returns full cycling workouts 405 and 701', () => {
  const library = fixtureLibrary();
  assert.equal(findWorkout(library, 405)?.workout.Name, 'Endurance 60');
  assert.equal(findWorkout(library, 701)?.workout.WorkoutStepsArray.length, 2);
  assert.equal(findWorkout(library, 999), null);
});

test('searchWorkouts and getWorkout tools read the fixture catalogue', async () => {
  writeFixtureLibrary();
  const search = await searchHandler({ query: '701', limit: 20, offset: 0 }, { client: {} as any });
  const searchBody = JSON.parse((search.content[0] as { text: string }).text);
  assert.equal(searchBody.workouts[0].id, 701);

  const detail = await getHandler({ id: 405 }, { client: {} as any });
  const workoutBody = JSON.parse((detail.content[0] as { text: string }).text);
  assert.equal(workoutBody.id, 405);
  assert.equal(workoutBody.steps.length, 1);
});
