import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OfficialLibrary } from '../../data/officialWorkouts.js';
import { resetLibraryCache } from './workoutLibrary.js';

function step(id: number, time: number, power: number) {
  return {
    Id: id,
    IntervalId: 0,
    WorkoutMessage: [],
    Rpm: 0,
    StepType: 'E_Normal',
    Power: power,
    StartPower: 0,
    EndPower: 0,
    Time: time,
    IsManualGrade: false,
    ManualGradeValue: 0,
    ShowAveragePower: false,
    FlatRoad: 0,
  };
}

function workout(partial: Record<string, unknown>) {
  return {
    Id: 1,
    Name: 'Workout',
    Description: '',
    Mode: 'E_Ride',
    ERGMode: 'E_OFF',
    FTPMode: 'E_NoFTP',
    FTPMultiplier: 0,
    IsRecovery: false,
    IsIntervals: false,
    IsTT: false,
    IsTSS: true,
    IsIF: true,
    StressPoint: 0,
    Time: 3600,
    CustomTagDescription: '',
    CategoryId: 1,
    SubcategoryId: 0,
    Type: 'E_Normal',
    DisplayType: 'E_byWatts',
    StepCount: 1,
    IsFavorite: false,
    CompletedCount: 0,
    AuthorName: 'MyWhoosh',
    WokoutAssociationId: 0,
    IF: 0.7,
    TSS: 50,
    KJ: 400,
    WorkoutStepsArray: [step(1, 3600, 0.7)],
    ...partial,
  };
}

export function fixtureLibrary(): OfficialLibrary {
  return {
    cycling: {
      sourceUrl: 'https://prod-cdn-assets.mywhoosh.com/images/example-cycling.zip',
      generatedAt: '2026-12-23T00:00:00.000Z',
      categories: { '1': 'Endurance', '2': 'Sweet Spot', '3': 'VO2 Max' },
      workouts: [
        workout({ Id: 405, Name: 'Endurance 60', CategoryId: 1, Time: 3600, TSS: 45, IF: 0.65, Description: 'steady endurance' }),
        workout({
          Id: 701,
          Name: 'Sweet Spot 3x10',
          CategoryId: 2,
          Time: 2700,
          TSS: 62,
          IF: 0.84,
          IsIntervals: true,
          StepCount: 2,
          WorkoutStepsArray: [step(1, 600, 0.55), step(2, 2100, 0.9)],
        }),
        workout({ Id: 12, Name: 'VO2 Short', CategoryId: 3, Time: 1800, TSS: 40, IF: 0.95 }),
      ] as OfficialLibrary['cycling']['workouts'],
    },
    running: {
      sourceUrl: 'https://prod-cdn-assets.mywhoosh.com/images/example-running.zip',
      generatedAt: '2026-12-23T00:00:00.000Z',
      categories: { '1': 'Easy' },
      workouts: [workout({ Id: 9, Name: 'Easy Run', CategoryId: 1, Time: 1800, TSS: 20, IF: 0.6 })] as OfficialLibrary['running']['workouts'],
    },
    rowing: {
      sourceUrl: 'https://prod-cdn-assets.mywhoosh.com/images/example-rowing.zip',
      generatedAt: '2026-12-23T00:00:00.000Z',
      categories: { '1': 'Technique' },
      workouts: [workout({ Id: 3, Name: 'Row Technique', CategoryId: 1, Time: 1200, TSS: 23, IF: 0.8 })] as OfficialLibrary['rowing']['workouts'],
    },
  };
}

export function writeFixtureLibrary(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mywhoosh-library-'));
  const path = join(dir, 'official-workouts.json');
  writeFileSync(path, JSON.stringify(fixtureLibrary()));
  process.env.MYWHOOSH_WORKOUT_LIBRARY = path;
  resetLibraryCache();
  return path;
}
