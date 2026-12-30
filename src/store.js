import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const FILE_NAME = 'killswitch.json';

export const CRITERIA_KEYS = [
  'project',
  'question',
  'proof',
  'test',
  'metric',
  'minGain',
  'tooSmallGain',
  'maxOverhead',
  'maxScore',
  'deadline',
  'maxHours',
  'maxUsd',
  'dropIf',
];

export function filePath(cwd = process.cwd()) {
  return resolve(cwd, FILE_NAME);
}

export function criteriaOf(state) {
  const criteria = {};
  for (const key of CRITERIA_KEYS) {
    criteria[key] = state.criteria[key] ?? null;
  }
  return criteria;
}

export function hashCriteria(criteria) {
  return createHash('sha256').update(JSON.stringify(criteriaOf({ criteria }))).digest('hex');
}

export function hashBytes(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export async function hashFile(path) {
  const buf = await readFile(path);
  return hashBytes(buf);
}

export async function loadState(cwd = process.cwd()) {
  const path = filePath(cwd);
  let raw;
  try {
    raw = await readFile(path, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      const error = new Error(`No ${FILE_NAME} in this directory. Run killswitch init first.`);
      error.code = 'NO_FILE';
      throw error;
    }
    throw err;
  }

  let state;
  try {
    state = JSON.parse(raw);
  } catch {
    throw new Error(`${FILE_NAME} is not valid JSON.`);
  }

  if (!state || typeof state !== 'object' || !state.criteria) {
    throw new Error(`${FILE_NAME} is missing criteria.`);
  }

  state.spend ??= [];
  state.results ??= [];
  state.extensions ??= [];
  state.criteriaHistory ??= [];
  state.originalBudget ??= {
    deadline: state.frozenCriteria?.deadline ?? state.criteria.deadline ?? null,
    maxHours: state.frozenCriteria?.maxHours ?? state.criteria.maxHours ?? null,
    maxUsd: state.frozenCriteria?.maxUsd ?? state.criteria.maxUsd ?? null,
  };

  const current = criteriaOf(state);
  const currentHash = hashCriteria(current);
  const authorizedHash = state.authorizedHash || state.criteriaHash;
  let edited = false;

  if (authorizedHash && currentHash !== authorizedHash) {
    edited = true;
    const alreadyRecorded = state.criteriaHistory.some(
      (entry) => entry.unauthorized && entry.toHash === currentHash,
    );
    if (!alreadyRecorded) {
      state.criteriaHistory.push({
        at: new Date().toISOString(),
        unauthorized: true,
        afterResults: state.results.length > 0,
        from: state.criteriaHistory.at(-1)?.to ?? state.frozenCriteria ?? null,
        to: current,
        fromHash: authorizedHash,
        toHash: currentHash,
      });
    }
    if (state.results.length > 0) {
      state.movedGoalposts = true;
    }
    await saveState(state, cwd);
  } else if (!state.criteriaHash) {
    state.criteriaHash = currentHash;
    state.authorizedHash = currentHash;
    await saveState(state, cwd);
  }

  return { state, path, edited, currentHash };
}

export async function saveState(state, cwd = process.cwd()) {
  const path = filePath(cwd);
  await writeFile(path, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  return path;
}

export function todayISO(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return value;
}

export function addDays(isoDate, days) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return todayISO(date);
}

export function daysBetween(fromISO, toISO) {
  const [fy, fm, fd] = fromISO.split('-').map(Number);
  const [ty, tm, td] = toISO.split('-').map(Number);
  const from = Date.UTC(fy, fm - 1, fd);
  const to = Date.UTC(ty, tm - 1, td);
  return Math.round((to - from) / 86_400_000);
}

export function parseNonNegativeNumber(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`${label} must be a number >= 0.`);
  }
  return n;
}

export function parseNumber(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    throw new Error(`${label} must be a number.`);
  }
  return n;
}
