import { createHash } from 'node:crypto';
import { open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const FILE_NAME = 'killswitch.json';
export const LOCK_NAME = 'killswitch.json.lock';
export const LOCK_STALE_MS = 30_000;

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
  'aggregationReceipt',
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

export function toCents(usd) {
  return Math.round(Number(usd) * 100);
}

export function toMinutes(hours) {
  return Math.round(Number(hours) * 60);
}

export function fromCents(cents) {
  return cents / 100;
}

export function fromMinutes(minutes) {
  return minutes / 60;
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function recoverStaleLock(path, stderr = process.stderr) {
  let lock;
  try {
    lock = JSON.parse(await readFile(path, 'utf8'));
  } catch {
    lock = null;
  }
  const age = lock?.at ? Date.now() - Number(lock.at) : LOCK_STALE_MS + 1;
  const dead = lock?.pid != null && !pidAlive(Number(lock.pid));
  if (!dead && age <= LOCK_STALE_MS) return false;
  await unlink(path).catch(() => {});
  const why = dead
    ? `pid ${lock.pid} is not running`
    : `lock is older than ${LOCK_STALE_MS / 1000}s`;
  stderr.write(`Recovered stale ${LOCK_NAME}: ${why}.\n`);
  return true;
}

export async function withLock(cwd, fn, stderr = process.stderr) {
  const path = lockPath(cwd);
  const started = Date.now();
  while (true) {
    try {
      const handle = await open(path, 'wx');
      try {
        await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }));
        return await fn();
      } finally {
        await handle.close();
        await unlink(path).catch(() => {});
      }
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      if (await recoverStaleLock(path, stderr)) continue;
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

function assertFiniteNumber(value, label, { min = null, integer = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${FILE_NAME} has invalid ${label}.`);
  }
  if (integer && !Number.isInteger(value)) {
    throw new Error(`${FILE_NAME} has invalid ${label}.`);
  }
  if (min != null && value < min) {
    throw new Error(`${FILE_NAME} has invalid ${label}.`);
  }
}

function assertText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${FILE_NAME} has invalid ${label}.`);
  }
}

export function validateState(state) {
  if (!state || typeof state !== 'object') {
    throw new Error(`${FILE_NAME} is not a valid killswitch state.`);
  }
  if (state.version !== 1) throw new Error(`${FILE_NAME} has an unsupported version.`);
  assertText(state.createdAt, 'createdAt');
  if (!state.contract || typeof state.contract !== 'object') {
    throw new Error(`${FILE_NAME} is missing the frozen contract.`);
  }
  if (typeof state.contractHash !== 'string' || !/^[a-f0-9]{64}$/.test(state.contractHash)) {
    throw new Error(`${FILE_NAME} is missing a frozen SHA-256. Refusing to regenerate it.`);
  }

  const c = state.contract;
  for (const key of CONTRACT_KEYS) {
    if (!(key in c)) throw new Error(`${FILE_NAME} contract is missing ${key}.`);
  }
  for (const key of ['project', 'question', 'proof', 'test', 'metric', 'aggregationReceipt', 'dropIf']) {
    assertText(c[key], `contract.${key}`);
  }
  if (c.direction !== 'higher' && c.direction !== 'lower') {
    throw new Error(`${FILE_NAME} has invalid contract.direction.`);
  }
  if (typeof c.requireCost !== 'boolean') {
    throw new Error(`${FILE_NAME} has invalid contract.requireCost.`);
  }
  assertFiniteNumber(c.minGain, 'contract.minGain');
  assertFiniteNumber(c.tooSmallGain, 'contract.tooSmallGain', { min: 0 });
  assertFiniteNumber(c.maxOverhead, 'contract.maxOverhead');
  if (c.maxOverhead <= 0) throw new Error(`${FILE_NAME} has invalid contract.maxOverhead.`);
  assertFiniteNumber(c.minScore, 'contract.minScore');
  assertFiniteNumber(c.maxScore, 'contract.maxScore');
  if (c.minScore >= c.maxScore) throw new Error(`${FILE_NAME} has invalid score range.`);
  if (c.deadline != null && parseDate(c.deadline) == null) {
    throw new Error(`${FILE_NAME} has invalid contract.deadline.`);
  }
  if (c.maxHours != null) assertFiniteNumber(c.maxHours, 'contract.maxHours', { min: 0 });
  if (c.maxHours === 0) throw new Error(`${FILE_NAME} has invalid contract.maxHours.`);
  assertFiniteNumber(c.maxUsd, 'contract.maxUsd', { min: 0 });
  assertFiniteNumber(c.maxExtendHours, 'contract.maxExtendHours', { min: 0 });
  assertFiniteNumber(c.maxExtendUsd, 'contract.maxExtendUsd', { min: 0 });
  assertFiniteNumber(c.maxExtendDays, 'contract.maxExtendDays', { min: 0 });

  if (!Array.isArray(state.spend) || !Array.isArray(state.results)) {
    throw new Error(`${FILE_NAME} is missing spend or results.`);
  }
  for (const [i, entry] of state.spend.entries()) {
    if (!entry || typeof entry !== 'object') throw new Error(`${FILE_NAME} spend[${i}] is invalid.`);
    assertText(entry.at, `spend[${i}].at`);
    assertFiniteNumber(entry.hours, `spend[${i}].hours`, { min: 0 });
    assertFiniteNumber(entry.usd, `spend[${i}].usd`, { min: 0 });
    if (typeof entry.note !== 'string') throw new Error(`${FILE_NAME} spend[${i}].note is invalid.`);
  }
  for (const [i, entry] of state.results.entries()) {
    if (!entry || typeof entry !== 'object') throw new Error(`${FILE_NAME} results[${i}] is invalid.`);
    assertText(entry.at, `results[${i}].at`);
    assertText(entry.note, `results[${i}].note`);
    assertFiniteNumber(entry.spendHours, `results[${i}].spendHours`, { min: 0 });
    assertFiniteNumber(entry.spendUsd, `results[${i}].spendUsd`, { min: 0 });
    if (entry.outcome !== 'fail' && entry.outcome !== 'scored') {
      throw new Error(`${FILE_NAME} results[${i}].outcome is invalid.`);
    }
    if (entry.outcome === 'scored') {
      assertFiniteNumber(entry.baseline, `results[${i}].baseline`);
      assertFiniteNumber(entry.withIt, `results[${i}].withIt`);
      assertFiniteNumber(entry.baselineTime, `results[${i}].baselineTime`);
      assertFiniteNumber(entry.withItTime, `results[${i}].withItTime`, { min: 0 });
      if (entry.baselineTime <= 0) throw new Error(`${FILE_NAME} results[${i}] has an undefined time ratio.`);
      if (entry.baseline < c.minScore || entry.baseline > c.maxScore || entry.withIt < c.minScore || entry.withIt > c.maxScore) {
        throw new Error(`${FILE_NAME} results[${i}] score is out of range.`);
      }
      if (entry.used !== 'yes' && entry.used !== 'no') {
        throw new Error(`${FILE_NAME} results[${i}].used is invalid.`);
      }
      assertText(entry.aggregationReceipt, `results[${i}].aggregationReceipt`);
      const hasBaseUsd = entry.baselineUsd != null;
      const hasWithUsd = entry.withItUsd != null;
      if (hasBaseUsd !== hasWithUsd) throw new Error(`${FILE_NAME} results[${i}] has an incomplete cost pair.`);
      if (hasBaseUsd) {
        assertFiniteNumber(entry.baselineUsd, `results[${i}].baselineUsd`, { min: 0 });
        assertFiniteNumber(entry.withItUsd, `results[${i}].withItUsd`, { min: 0 });
      }
      if (entry.evidence != null) {
        if (!entry.evidence || typeof entry.evidence !== 'object') {
          throw new Error(`${FILE_NAME} results[${i}].evidence is invalid.`);
        }
        assertText(entry.evidence.path, `results[${i}].evidence.path`);
        if (typeof entry.evidence.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.evidence.sha256)) {
          throw new Error(`${FILE_NAME} results[${i}].evidence.sha256 is invalid.`);
        }
      }
    }
  }

  if (state.extension != null) {
    const ext = state.extension;
    if (!ext || typeof ext !== 'object') throw new Error(`${FILE_NAME} has an invalid extension record.`);
    assertText(ext.at, 'extension.at');
    assertText(ext.reason, 'extension.reason');
    assertFiniteNumber(ext.hours, 'extension.hours', { min: 0 });
    assertFiniteNumber(ext.usd, 'extension.usd', { min: 0 });
    assertFiniteNumber(ext.days, 'extension.days', { min: 0 });
    if (ext.deadline != null && parseDate(ext.deadline) == null) {
      throw new Error(`${FILE_NAME} has invalid extension.deadline.`);
    }
    if (ext.hours > c.maxExtendHours || ext.usd > c.maxExtendUsd || ext.days > c.maxExtendDays) {
      throw new Error(`${FILE_NAME} extension exceeds the frozen limits.`);
    }
  }

  if (state.decision != null) {
    const decision = state.decision;
    if (!decision || typeof decision !== 'object') {
      throw new Error(`${FILE_NAME} has an invalid decision record.`);
    }
    if (decision.verdict !== 'KEEP' && decision.verdict !== 'DROP') {
      throw new Error(`${FILE_NAME} decision.verdict is invalid.`);
    }
    assertText(decision.at, 'decision.at');
    assertText(decision.reason, 'decision.reason');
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

export async function createState(state, cwd = process.cwd()) {
  const path = filePath(cwd);
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  const body = `${JSON.stringify(state, null, 2)}\n`;
  await writeFile(tmp, body, { encoding: 'utf8', flag: 'wx' });
  try {
    await writeFile(path, body, { encoding: 'utf8', flag: 'wx' });
  } finally {
    await unlink(tmp).catch(() => {});
  }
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
      hours: fromMinutes(toMinutes(sum.hours) + toMinutes(entry.hours)),
      usd: fromCents(toCents(sum.usd) + toCents(entry.usd)),
      minutes: sum.minutes + toMinutes(entry.hours),
      cents: sum.cents + toCents(entry.usd),
    }),
    { hours: 0, usd: 0, minutes: 0, cents: 0 },
  );
}
