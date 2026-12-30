import { createHash } from 'node:crypto';
import { open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const FILE_NAME = 'killswitch.json';
export const LOCK_NAME = 'killswitch.json.lock';

export const CONTRACT_KEYS = [
  'project',
  'question',
  'proof',
  'test',
  'metric',
  'direction',
  'minGain',
  'tooSmallGain',
  'maxOverhead',
  'overheadMethod',
  'requireCost',
  'minScore',
  'maxScore',
  'deadline',
  'maxHours',
  'maxUsd',
  'maxExtendHours',
  'maxExtendUsd',
  'maxExtendDays',
  'dropIf',
];

export function filePath(cwd = process.cwd()) {
  return resolve(cwd, FILE_NAME);
}

export function lockPath(cwd = process.cwd()) {
  return resolve(cwd, LOCK_NAME);
}

export function contractOf(contract) {
  const frozen = {};
  for (const key of CONTRACT_KEYS) {
    frozen[key] = contract[key] ?? null;
  }
  return frozen;
}

export function hashContract(contract) {
  return createHash('sha256').update(JSON.stringify(contractOf(contract))).digest('hex');
}

export function hashBytes(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export async function hashFile(path) {
  return hashBytes(await readFile(path));
}

export async function withLock(cwd, fn) {
  const path = lockPath(cwd);
  const started = Date.now();
  while (true) {
    try {
      const handle = await open(path, 'wx');
      try {
        return await fn();
      } finally {
        await handle.close();
        await unlink(path).catch(() => {});
      }
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      if (Date.now() - started > 5000) {
        throw new Error(`Could not lock ${FILE_NAME}.`);
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 20));
    }
  }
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

  validateState(state);

  const currentHash = hashContract(state.contract);
  if (currentHash !== state.contractHash) {
    const error = new Error(
      'Frozen criteria were edited. check refuses to use changed criteria. Restore the original contract.',
    );
    error.code = 'EDITED';
    throw error;
  }

  return { state, path };
}

export function validateState(state) {
  if (!state || typeof state !== 'object') {
    throw new Error(`${FILE_NAME} is not a valid killswitch state.`);
  }
  if (!state.contract || typeof state.contract !== 'object') {
    throw new Error(`${FILE_NAME} is missing the frozen contract.`);
  }
  if (typeof state.contractHash !== 'string' || !/^[a-f0-9]{64}$/.test(state.contractHash)) {
    throw new Error(`${FILE_NAME} is missing a frozen SHA-256. Refusing to regenerate it.`);
  }
  if (!Array.isArray(state.spend) || !Array.isArray(state.results)) {
    throw new Error(`${FILE_NAME} is missing spend or results.`);
  }
  if (state.extension != null && typeof state.extension !== 'object') {
    throw new Error(`${FILE_NAME} has an invalid extension record.`);
  }
  if (state.decision != null && typeof state.decision !== 'object') {
    throw new Error(`${FILE_NAME} has an invalid decision record.`);
  }
  for (const key of CONTRACT_KEYS) {
    if (!(key in state.contract)) {
      throw new Error(`${FILE_NAME} contract is missing ${key}.`);
    }
  }
}

export async function saveState(state, cwd = process.cwd()) {
  const path = filePath(cwd);
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  const body = `${JSON.stringify(state, null, 2)}\n`;
  await writeFile(tmp, body, 'utf8');
  await rename(tmp, path);
  return path;
}

export function effectiveBudget(state) {
  const contract = state.contract;
  const extra = state.extension ?? {};
  return {
    deadline: extra.deadline ?? contract.deadline,
    maxHours: addNullable(contract.maxHours, extra.hours),
    maxUsd: addNullable(contract.maxUsd, extra.usd),
  };
}

function addNullable(base, extra) {
  if (base == null && (extra == null || extra === 0)) return base;
  return (base ?? 0) + (extra ?? 0);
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
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

const NUMBER_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

export function parseNumber(value, label) {
  if (value === undefined || value === null || value === '') return null;
  if (value === true || value === false) {
    throw new Error(`${label} needs a numeric value.`);
  }
  const text = String(value).trim();
  if (!NUMBER_RE.test(text)) {
    throw new Error(`${label} must be a finite number.`);
  }
  const n = Number(text);
  if (!Number.isFinite(n)) {
    throw new Error(`${label} must be a finite number.`);
  }
  return n;
}

export function parseNonNegativeNumber(value, label) {
  const n = parseNumber(value, label);
  if (n == null) return null;
  if (n < 0) throw new Error(`${label} must be a number >= 0.`);
  return n;
}

export function totals(spend) {
  return spend.reduce(
    (sum, entry) => ({
      hours: sum.hours + (Number(entry.hours) || 0),
      usd: sum.usd + (Number(entry.usd) || 0),
    }),
    { hours: 0, usd: 0 },
  );
}
