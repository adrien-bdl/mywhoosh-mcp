#!/usr/bin/env node
/**
 * Download MyWhoosh's public official-workout zips, unzip them, and write
 * data/official-workouts.json for searchWorkouts / getWorkout / scheduleWorkout.
 *
 * Ported from alexan/mywhoosh-mcp-server scripts/build-workout-library.mjs (Apache-2.0).
 * Uses this repo's existing adm-zip dependency instead of fflate.
 *
 * Network: GET only, no credentials, hosts limited to prod-cdn-assets.mywhoosh.com.
 * npm run library
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';

const ALLOWED_HOSTS = new Set(['prod-cdn-assets.mywhoosh.com']);
const SPORTS = ['cycling', 'running', 'rowing'];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sources = JSON.parse(readFileSync(join(root, 'scripts', 'workout-library-sources.json'), 'utf8'));

const canonical = (names) => new Map(names.map((n) => [n.toLowerCase(), n]));
const WORKOUT_KEYS = canonical([
  'Id', 'Name', 'Description', 'Mode', 'ERGMode', 'FTPMode', 'FTPMultiplier', 'IsRecovery', 'IsIntervals',
  'IsTT', 'IsTSS', 'IsIF', 'StressPoint', 'Time', 'CustomTagDescription', 'CategoryId', 'SubcategoryId', 'Type',
  'DisplayType', 'StepCount', 'IsFavorite', 'CompletedCount', 'AuthorName', 'WokoutAssociationId', 'IF', 'TSS',
  'KJ', 'IsVODAvailable', 'Environment', 'ScheduledDate', 'SportsModeType',
]);
const STEP_CONTAINERS = ['workoutstepsarray', 'workoutstepstmap', 'workoutsteps'];
const STEP_KEYS = canonical([
  'Id', 'Pace', 'IntervalId', 'WorkoutMessage', 'Rpm', 'StepType', 'Power', 'StartPower', 'EndPower', 'Time',
  'IsManualGrade', 'ManualGradeValue', 'ShowAveragePower', 'FlatRoad',
]);
const MESSAGE_KEYS = canonical(['Id', 'Time', 'Message']);

function assertAllowedUrl(urlString) {
  let url;
  try {
    url = new URL(urlString);
  } catch {
    throw new Error(`invalid library URL: ${urlString}`);
  }
  if (url.protocol !== 'https:') throw new Error(`refusing non-HTTPS library URL: ${urlString}`);
  if (!ALLOWED_HOSTS.has(url.hostname)) {
    throw new Error(`refusing library download from unexpected host ${url.hostname} (allowed: ${[...ALLOWED_HOSTS].join(', ')})`);
  }
  return url;
}

function normalize(obj, keys, where) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const name = keys.get(k.toLowerCase());
    if (!name) throw new Error(`unknown key "${k}" in ${where} - update scripts/build-workout-library.mjs`);
    out[name] = v;
  }
  return out;
}

function stepsOf(raw) {
  const containers = Object.fromEntries(
    Object.entries(raw)
      .filter(([k]) => STEP_CONTAINERS.includes(k.toLowerCase()))
      .map(([k, v]) => [k.toLowerCase(), v])
  );
  const asList = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b)).map((k) => v[k]) : []);
  for (const key of STEP_CONTAINERS) {
    const list = asList(containers[key]);
    if (list.length) return list;
  }
  return [];
}

function normalizeWorkout(raw, where) {
  const fields = Object.fromEntries(Object.entries(raw).filter(([k]) => !STEP_CONTAINERS.includes(k.toLowerCase())));
  const workout = normalize(fields, WORKOUT_KEYS, where);
  workout.WorkoutStepsArray = stepsOf(raw).map((s, i) => {
    const step = normalize(s, STEP_KEYS, `${where} step ${i + 1}`);
    step.WorkoutMessage = (step.WorkoutMessage ?? []).map((m) => normalize(m, MESSAGE_KEYS, `${where} step ${i + 1} message`));
    return step;
  });
  if (workout.WorkoutStepsArray.length !== workout.StepCount) {
    throw new Error(`${where}: ${workout.WorkoutStepsArray.length} steps found but StepCount is ${workout.StepCount}`);
  }
  return workout;
}

async function downloadZip(sport, urlString) {
  const url = assertAllowedUrl(urlString);
  const res = await fetch(url, {
    method: 'GET',
    redirect: 'manual',
    headers: { Accept: 'application/zip,application/octet-stream,*/*' },
  });
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get('location') || '';
    throw new Error(`${sport}: unexpected redirect ${res.status} to ${location} (not followed)`);
  }
  if (!res.ok) throw new Error(`${sport}: download failed ${res.status} (${urlString})`);
  return Buffer.from(await res.arrayBuffer());
}

function extractSport(sport, url, buffer) {
  const zip = new AdmZip(buffer);
  const categories = {};
  const workouts = [];

  for (const entry of zip.getEntries()) {
    if (entry.isDirectory || !entry.entryName.toLowerCase().endsWith('.json')) continue;
    let parsed;
    try {
      parsed = JSON.parse(entry.getData().toString('utf8').replace(/^\uFEFF/, ''));
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    if (Array.isArray(parsed.WorkoutsCategoryArray)) {
      for (const c of parsed.WorkoutsCategoryArray) {
        const cat = Object.fromEntries(Object.entries(c).map(([k, v]) => [k.toLowerCase(), v]));
        categories[String(cat.id)] = cat.categoryname;
      }
      continue;
    }
    if (!Object.keys(parsed).some((k) => k.toLowerCase() === 'id')) continue;
    workouts.push(normalizeWorkout(parsed, `${sport}/${entry.entryName}`));
  }

  workouts.sort((a, b) => a.Id - b.Id);
  return {
    sourceUrl: url,
    generatedAt: new Date().toISOString(),
    categories,
    workouts,
  };
}

const library = {};
for (const sport of SPORTS) {
  const url = sources[sport];
  if (typeof url !== 'string') throw new Error(`missing source URL for ${sport}`);
  console.error(`${sport}: downloading ${new URL(url).hostname} ...`);
  const buffer = await downloadZip(sport, url);
  library[sport] = extractSport(sport, url, buffer);
  console.log(`${sport}: ${library[sport].workouts.length} workouts, ${Object.keys(library[sport].categories).length} categories`);
}

const outDir = join(root, 'data');
const out = join(outDir, 'official-workouts.json');
mkdirSync(outDir, { recursive: true });
writeFileSync(out, `${JSON.stringify(library)}\n`);
console.log(`wrote ${out}`);
const cyclingIds = new Set(library.cycling.workouts.map((w) => w.Id));
for (const id of [405, 701]) {
  console.log(`cycling workout ${id}: ${cyclingIds.has(id) ? 'present' : 'NOT FOUND'}`);
}
