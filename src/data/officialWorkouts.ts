/**
 * Types for MyWhoosh's official workout library.
 *
 * Ported from alexan/mywhoosh-mcp-server (Apache-2.0):
 *   https://github.com/alexan/mywhoosh-mcp-server
 * The catalogue JSON is generated locally by `npm run library` into
 * data/official-workouts.json (git-ignored MyWhoosh content).
 *
 * Published files spell keys two ways (id / Id, categoryId / CategoryId, ...).
 * The build maps them to the PascalCase names below.
 */

export type OfficialSport = 'cycling' | 'running' | 'rowing';

export type OfficialStepType = 'E_Normal' | 'E_WarmUp' | 'E_CoolDown' | 'E_FreeRide';

export interface OfficialWorkoutMessage {
  Id: number;
  Time: number;
  Message: string;
}

export interface OfficialWorkoutStep {
  Id: number;
  Pace?: number;
  IntervalId: number;
  WorkoutMessage: OfficialWorkoutMessage[];
  Rpm: number;
  StepType: OfficialStepType | string;
  Power: number;
  StartPower: number;
  EndPower: number;
  Time: number;
  IsManualGrade: boolean;
  ManualGradeValue: number;
  ShowAveragePower: boolean;
  FlatRoad: number;
}

export interface OfficialWorkout {
  Id: number;
  Name: string;
  Description: string;
  Mode: string;
  ERGMode: string;
  FTPMode: string;
  FTPMultiplier: number;
  IsRecovery: boolean;
  IsIntervals: boolean;
  IsTT: boolean;
  IsTSS: boolean;
  IsIF: boolean;
  StressPoint: number;
  Time: number;
  CustomTagDescription: string;
  CategoryId: number;
  SubcategoryId: number;
  Type: string;
  DisplayType: string;
  StepCount: number;
  IsFavorite: boolean;
  CompletedCount: number;
  AuthorName: string;
  WokoutAssociationId: number;
  IF: number;
  TSS: number;
  KJ: number;
  IsVODAvailable?: boolean;
  Environment?: string;
  ScheduledDate?: string;
  SportsModeType?: number;
  WorkoutStepsArray: OfficialWorkoutStep[];
}

export interface OfficialSportLibrary {
  sourceUrl: string;
  generatedAt: string;
  categories: Record<string, string>;
  workouts: OfficialWorkout[];
}

export type OfficialLibrary = Record<OfficialSport, OfficialSportLibrary>;

export const OFFICIAL_SPORTS: OfficialSport[] = ['cycling', 'running', 'rowing'];

export const SPORT_MODE: Record<OfficialSport, string> = {
  cycling: 'E_Cycling',
  running: 'E_Running',
  rowing: 'E_Rowing',
};
