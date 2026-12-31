import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { access, link, open, rename, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const FILE_NAME = 'trialfuse.json';
const OLD_FILE_NAME = 'killswitch.json';
export const LOCK_NAME = 'trialfuse.json.lock';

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

export const V2_KEYS = [
  'schemaVersion', 'scope', 'baselineMethod', 'validityChecks', 'opportunity',
  'minExposure', 'requireEvidence', 'followUp', 'reopenWhen', 'nextInvestment',
  'maxTrialTime', 'maxTrialUsd', 'dropMode', 'parent',
];

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
export const DECIMAL_PLACES = 6;
const DECIMAL_SCALE = 10 ** DECIMAL_PLACES;
// Up to here, minutes / 60 always converts back to the same minutes.
const MAX_EXACT_MINUTES = 2 ** 50;

export function filePath(cwd = process.cwd()) {
  return resolve(cwd, FILE_NAME);
}

export function lockPath(cwd = process.cwd()) {
  return resolve(cwd, LOCK_NAME);
}

export function contractOf(contract) {
  const frozen = {};
  for (const key of contract.schemaVersion === 2 ? [...CONTRACT_KEYS, ...V2_KEYS] : CONTRACT_KEYS) {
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

// Open before inspecting the file type, without blocking on a FIFO. Hash the
// same descriptor that was checked; a symlink to a regular file is fine.
async function openRegularFile(path) {
  const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    if (!(await handle.stat()).isFile()) throw new Error('Expected a regular file.');
    return handle;
  } catch (err) {
    await handle.close();
    throw err;
  }
}

async function readRegularFile(path, encoding) {
  const handle = await openRegularFile(path);
  try {
    return await handle.readFile(encoding);
  } finally {
    await handle.close();
  }
}

export async function hashFile(path) {
  const handle = await openRegularFile(path);
  try {
    const hash = createHash('sha256');
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
    return hash.digest('hex');
  } finally {
    await handle.close();
  }
}

// JSON stores the decimal as a Number, not the integer units. A safe integer
// can still lose a unit when converted to that Number near the upper bound.
// Refuse values that cannot round-trip rather than silently changing a bar,
// score, time or cost on disk. Historical canonical Numbers still round-trip.
function assertStorableDecimal(units, scale, label) {
  const factor = 10 ** scale;
  const magnitude = Math.abs(units);
  const remainder = magnitude % factor;
  const whole = (magnitude - remainder) / factor;
  const fraction = String(remainder).padStart(scale, '0').replace(/0+$/, '');
  const exact = `${units < 0 ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
  if (String(units / factor) !== exact) throw new Error(`${label} cannot be stored exactly as a decimal.`);
  return units;
}

function parseDecimalUnits(text, scale, label, unitName) {
  if (typeof text !== 'string' || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text)) {
    throw new Error(`${label} must be a non-negative decimal.`);
  }
  const [whole, frac = ''] = text.split('.');
  if (frac.length > scale) {
    throw new Error(`${label} supports only whole ${unitName}; '${text}' is too precise.`);
  }
  const padded = frac.padEnd(scale, '0');
  const units = Number(whole) * (10 ** scale) + Number(padded || '0');
  if (!Number.isSafeInteger(units)) throw new Error(`${label} is outside the exact range.`);
  return assertStorableDecimal(units, scale, label);
}

export function parseScaled(value, label) {
  if (value === undefined || value === null || value === '') return null;
  if (value === true || value === false) throw new Error(`${label} needs a numeric value.`);
  const text = String(value).trim();
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text)) {
    throw new Error(`${label} must be a finite decimal.`);
  }
  const negative = text.startsWith('-');
  const raw = negative ? text.slice(1) : text;
  const [whole, frac = ''] = raw.split('.');
  if (frac.length > DECIMAL_PLACES) {
    throw new Error(`${label} supports at most ${DECIMAL_PLACES} decimal places.`);
  }
  const units = Number(whole) * DECIMAL_SCALE + Number(frac.padEnd(DECIMAL_PLACES, '0') || '0');
  if (!Number.isSafeInteger(units)) throw new Error(`${label} is outside the exact decimal range.`);
  return assertStorableDecimal(negative ? -units : units, DECIMAL_PLACES, label);
}

export function scaledFromStored(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${FILE_NAME} has invalid ${label}.`);
  }
  try {
    return parseScaled(decimalText(value), label);
  } catch {
    throw new Error(`${FILE_NAME} has invalid ${label}.`);
  }
}

export function fromScaled(units) {
  return units / DECIMAL_SCALE;
}

export function parseUsdCents(value, label) {
  if (value === undefined || value === null || value === '') return null;
  if (value === true || value === false) throw new Error(`${label} needs a numeric value.`);
  return parseDecimalUnits(String(value).trim(), 2, label, 'cents');
}

// Hours as a decimal (0.5), or hours and minutes (7m, 2h, 1h30m). Only multiples
// of 3 minutes are finite decimal hours, so the second form covers the rest.
export function parseHourMinutes(value, label) {
  if (value === undefined || value === null || value === '') return null;
  if (value === true || value === false) throw new Error(`${label} needs a numeric value.`);
  const text = String(value).trim();
  const parts = /^(?:(0|[1-9]\d*)h)?(?:(0|[1-9]\d*)m)?$/.exec(text);
  if (text && parts) return storableMinutes(Number(parts[1] ?? 0) * 60 + Number(parts[2] ?? 0), label);
  return storableMinutes(exactDecimalHourMinutes(text, label), label);
}

function exactDecimalHourMinutes(text, label) {
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text)) {
    throw new Error(`${label} must be a non-negative decimal, or minutes such as 7m or 1h30m.`);
  }
  const [whole, frac = ''] = text.split('.');
  const denominator = 10n ** BigInt(frac.length);
  const numerator = (BigInt(whole) * denominator + BigInt(frac || '0')) * 60n;
  if (numerator % denominator !== 0n) {
    throw new Error(`${label} supports only whole minutes; '${text}' hours is too precise. Write minutes as 7m or 1h30m.`);
  }
  const minutes = numerator / denominator;
  if (minutes > BigInt(MAX_EXACT_MINUTES)) throw new Error(`${label} is too large to store exactly.`);
  return Number(minutes);
}

function decimalHourMinutes(text, label) {
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text)) {
    throw new Error(`${label} must be a non-negative decimal, or minutes such as 7m or 1h30m.`);
  }
  const [whole, frac = ''] = text.split('.');
  // A finite decimal number of whole minutes is a multiple of 0.05h.
  // Check the digits before Number can erase a sub-minute residue.
  const fraction = frac.replace(/0+$/, '');
  const hundredths = Number(fraction.padEnd(2, '0'));
  if (fraction.length > 2 || hundredths % 5 !== 0) {
    throw new Error(`${label} supports only whole minutes; '${text}' hours is too precise. Write minutes as 7m or 1h30m.`);
  }
  return Number(whole) * 60 + (hundredths / 5) * 3;
}

// Never accept minutes that would come back different from the stored hours.
function storableMinutes(minutes, label) {
  if (minutes > MAX_EXACT_MINUTES) {
    throw new Error(`${label} is too large to store exactly.`);
  }
  return minutes;
}

export function centsFromStored(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`${FILE_NAME} has invalid ${label}.`);
  }
  const text = decimalText(value);
  try {
    return parseDecimalUnits(text, 2, label, 'cents');
  } catch {
    throw new Error(`${FILE_NAME} has invalid ${label}.`);
  }
}

// Stored hours are minutes / 60, so a valid value is one that division gives
// back exactly: 7 minutes is stored as 0.11666666666666667. Earlier versions
// also accepted larger amounts than are exact; those files stay readable.
export function minutesFromStored(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`${FILE_NAME} has invalid ${label}.`);
  }
  const minutes = Math.round(value * 60);
  if (minutes > MAX_EXACT_MINUTES) {
    try {
      return decimalHourMinutes(decimalText(value), label);
    } catch {
      throw new Error(`${FILE_NAME} has invalid ${label}.`);
    }
  }
  if (fromMinutes(minutes) !== value) throw new Error(`${FILE_NAME} has invalid ${label}.`);
  return minutes;
}

function decimalText(value) {
  if (Number.isInteger(value)) return String(value);
  return String(value);
}

export function fromCents(cents) {
  return cents / 100;
}

export function fromMinutes(minutes) {
  return minutes / 60;
}

// Exact text for whole minutes. Multiples of 3 minutes keep the decimal hours
// that earlier versions printed, because stored reasons contain that text.
export function formatMinutes(minutes) {
  if (minutes < 0) return `-${formatMinutes(-minutes)}`;
  if (minutes % 3 === 0) return String(fromMinutes(minutes));
  const whole = Math.floor(minutes / 60);
  return `${whole ? `${whole}h` : ''}${minutes % 60}m`;
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM is not evidence that the process has exited.
    return err?.code !== 'ESRCH';
  }
}

async function readLock(path) {
  try {
    const raw = await readRegularFile(path, 'utf8');
    if (!raw.trim()) return { ok: false, raw };
    const lock = JSON.parse(raw);
    if (!lock || typeof lock !== 'object' || !Number.isInteger(lock.pid) || typeof lock.token !== 'string') {
      return { ok: false, raw };
    }
    return { ok: true, lock, raw };
  } catch {
    return { ok: false, raw: null };
  }
}

// Publish a complete file only if none exists yet. A hard link does this in one
// step, but some places have no hard links (synced folders, FAT/exFAT drives).
async function publishExclusive(path, body, fallback) {
  const tmp = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  await writeSynced(tmp, body, 'wx');
  try {
    await link(tmp, path);
  } catch (err) {
    if (err?.code === 'EEXIST') throw err;
    await fallback(tmp);
  } finally {
    await unlink(tmp).catch(() => {});
  }
}

// Without hard links, the lock itself is an exclusive create: one winner, but a
// crash before the write leaves an empty lock.
async function createExclusive(path, body) {
  // On Windows, a recently unlinked lock can briefly reject exclusive
  // creation with EPERM. Retry only this open, never a write or the command.
  let handle;
  for (let attempt = 0; ; attempt++) {
    try {
      handle = await open(path, 'wx');
      break;
    } catch (err) {
      if (process.platform !== 'win32' || err.code !== 'EPERM' || attempt >= 3) throw err;
      await new Promise(resolveWait => setTimeout(resolveWait, 20));
    }
  }
  try {
    await handle.writeFile(body);
    await handle.sync();
  } catch (err) {
    // This process created the file, so it may remove its own partial write.
    await handle.close().catch(() => {});
    await unlink(path).catch(() => {});
    throw err;
  }
  await handle.close();
}

async function recoverDeadLock(path, stderr) {
  const current = await readLock(path);
  if (!current.ok || pidAlive(current.lock.pid)) return false;
  // Serialize stale-lock removals. Without this guard, two recoverers can both
  // validate the dead owner, and the second can unlink the first's live lock.
  // A crash during recovery may leave this guard behind; fail closed rather
  // than recursively recovering it. Normal acquisition does not need it.
  const guard = `${path}.recover`;
  let handle;
  try {
    handle = await open(guard, 'wx');
  } catch (err) {
    if (err?.code === 'EEXIST') return false;
    throw err;
  }
  try {
    const again = await readLock(path);
    if (!again.ok || again.lock.token !== current.lock.token || again.lock.pid !== current.lock.pid || pidAlive(again.lock.pid)) {
      return false;
    }
    await unlink(path);
    stderr.write(`Recovered stale ${LOCK_NAME}: pid ${current.lock.pid} is not running.\n`);
    return true;
  } finally {
    await handle.close();
    await unlink(guard).catch(() => {});
  }
}

export async function withLock(cwd, fn, stderr = process.stderr) {
  const path = lockPath(cwd);
  const token = randomBytes(8).toString('hex');
  const meta = { pid: process.pid, at: Date.now(), token };
  const started = Date.now();
  while (true) {
    try {
      const body = `${JSON.stringify(meta)}\n`;
      await publishExclusive(path, body, () => createExclusive(path, body));
      break;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      if (await recoverDeadLock(path, stderr)) continue;
      if (Date.now() - started > 5000) {
        throw new Error(`Could not lock ${FILE_NAME}. If all TrialFuse processes are stopped, inspect any leftover ${LOCK_NAME} or ${LOCK_NAME}.recover before removing it manually.`);
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 20));
    }
  }

  // Errors from a command are never a reason to acquire the lock again.
  try {
    return await fn();
  } finally {
    const held = await readLock(path);
    if (held.ok && held.lock.pid === process.pid && held.lock.token === token) {
      await unlink(path).catch(() => {});
    }
  }
}

export async function loadState(cwd = process.cwd()) {
  const path = filePath(cwd);
  let raw;
  try {
    raw = await readRegularFile(path, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      const old = await access(resolve(cwd, OLD_FILE_NAME)).then(() => true, () => false);
      const error = new Error(old
        ? `No ${FILE_NAME} in this directory, but ${OLD_FILE_NAME} is here. Rename it to ${FILE_NAME} to go on with that contract.`
        : `No ${FILE_NAME} in this directory. Run trialfuse init first.`);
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

function assertFiniteNumber(value, label, { min = null } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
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

function assertIso(value, label) {
  if (typeof value !== 'string' || !ISO_RE.test(value) || Number.isNaN(Date.parse(value))) {
    throw new Error(`${FILE_NAME} has invalid ${label}.`);
  }
  if (new Date(value).toISOString() !== value) {
    throw new Error(`${FILE_NAME} has invalid ${label}.`);
  }
}

function assertMonotonic(times) {
  for (let i = 1; i < times.length; i += 1) {
    if (Date.parse(times[i]) < Date.parse(times[i - 1])) {
      throw new Error(`${FILE_NAME} timestamps are not monotonic.`);
    }
  }
}

export function validateState(state) {
  if (!state || typeof state !== 'object') {
    throw new Error(`${FILE_NAME} is not a valid TrialFuse state.`);
  }
  if (state.version !== 1 && state.version !== 2) throw new Error(`${FILE_NAME} has an unsupported version.`);
  assertIso(state.createdAt, 'createdAt');
  if (!state.contract || typeof state.contract !== 'object') {
    throw new Error(`${FILE_NAME} is missing the frozen contract.`);
  }
  if (typeof state.contractHash !== 'string' || !/^[a-f0-9]{64}$/.test(state.contractHash)) {
    throw new Error(`${FILE_NAME} is missing a frozen SHA-256. Refusing to regenerate it.`);
  }

  const c = state.contract;
  const v2 = state.version === 2;
  if (v2 !== (c.schemaVersion === 2)) throw new Error(`${FILE_NAME} schema version mismatch.`);
  if (v2) validateV2Contract(c);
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
  scaledFromStored(c.minGain, 'contract.minGain');
  scaledFromStored(c.tooSmallGain, 'contract.tooSmallGain');
  if (scaledFromStored(c.tooSmallGain, 'contract.tooSmallGain') < 0) {
    throw new Error(`${FILE_NAME} has invalid contract.tooSmallGain.`);
  }
  scaledFromStored(c.maxOverhead, 'contract.maxOverhead');
  if (scaledFromStored(c.maxOverhead, 'contract.maxOverhead') <= 0) {
    throw new Error(`${FILE_NAME} has invalid contract.maxOverhead.`);
  }
  scaledFromStored(c.minScore, 'contract.minScore');
  scaledFromStored(c.maxScore, 'contract.maxScore');
  if (c.minScore >= c.maxScore) throw new Error(`${FILE_NAME} has invalid score range.`);
  if (c.deadline != null && parseDate(c.deadline) == null) {
    throw new Error(`${FILE_NAME} has invalid contract.deadline.`);
  }
  if (c.maxHours != null) minutesFromStored(c.maxHours, 'contract.maxHours');
  if (c.maxHours === 0) throw new Error(`${FILE_NAME} has invalid contract.maxHours.`);
  centsFromStored(c.maxUsd, 'contract.maxUsd');
  minutesFromStored(c.maxExtendHours, 'contract.maxExtendHours');
  centsFromStored(c.maxExtendUsd, 'contract.maxExtendUsd');
  assertFiniteNumber(c.maxExtendDays, 'contract.maxExtendDays', { min: 0 });
  if (!Number.isInteger(c.maxExtendDays)) throw new Error(`${FILE_NAME} has invalid contract.maxExtendDays.`);

  if (!Array.isArray(state.spend) || !Array.isArray(state.results)) {
    throw new Error(`${FILE_NAME} is missing spend or results.`);
  }
  if (state.results.length > 2) {
    throw new Error(`${FILE_NAME} has more trials than the follow-up limit allows.`);
  }

  const timeline = [state.createdAt];
  for (const [i, entry] of state.spend.entries()) {
    if (!entry || typeof entry !== 'object') throw new Error(`${FILE_NAME} spend[${i}] is invalid.`);
    assertIso(entry.at, `spend[${i}].at`);
    minutesFromStored(entry.hours, `spend[${i}].hours`);
    centsFromStored(entry.usd, `spend[${i}].usd`);
    if (typeof entry.note !== 'string') throw new Error(`${FILE_NAME} spend[${i}].note is invalid.`);
    timeline.push(entry.at);
  }
  for (const [i, entry] of state.results.entries()) {
    if (!entry || typeof entry !== 'object') throw new Error(`${FILE_NAME} results[${i}] is invalid.`);
    assertIso(entry.at, `results[${i}].at`);
    assertText(entry.note, `results[${i}].note`);
    minutesFromStored(entry.spendHours, `results[${i}].spendHours`);
    centsFromStored(entry.spendUsd, `results[${i}].spendUsd`);
    if (entry.outcome !== 'fail' && entry.outcome !== 'scored' && !(v2 && entry.outcome === 'invalid')) {
      throw new Error(`${FILE_NAME} results[${i}].outcome is invalid.`);
    }
    if (entry.aggregationReceipt !== c.aggregationReceipt) {
      throw new Error(`${FILE_NAME} results[${i}] aggregation receipt does not match the frozen contract.`);
    }
    if (v2) validateV2Trial(entry, i, state);
    if (entry.outcome === 'scored') {
      scaledFromStored(entry.baseline, `results[${i}].baseline`);
      scaledFromStored(entry.withIt, `results[${i}].withIt`);
      scaledFromStored(entry.baselineTime, `results[${i}].baselineTime`);
      scaledFromStored(entry.withItTime, `results[${i}].withItTime`);
      if (scaledFromStored(entry.withItTime, `results[${i}].withItTime`) < 0) {
        throw new Error(`${FILE_NAME} results[${i}].withItTime is invalid.`);
      }
      if (entry.baselineTime < 0 || (entry.baselineTime === 0 && !(v2 && c.maxTrialTime != null))) throw new Error(`${FILE_NAME} results[${i}] has an undefined time ratio.`);
      if (entry.baseline < c.minScore || entry.baseline > c.maxScore || entry.withIt < c.minScore || entry.withIt > c.maxScore) {
        throw new Error(`${FILE_NAME} results[${i}] score is out of range.`);
      }
      if (entry.used !== 'yes' && entry.used !== 'no') {
        throw new Error(`${FILE_NAME} results[${i}].used is invalid.`);
      }
      const hasBaseUsd = entry.baselineUsd != null;
      const hasWithUsd = entry.withItUsd != null;
      if (v2 && (c.requireCost || c.maxTrialUsd != null) && !hasBaseUsd) throw new Error(`${FILE_NAME} required cost pair missing.`);
      if (hasBaseUsd !== hasWithUsd) throw new Error(`${FILE_NAME} results[${i}] has an incomplete cost pair.`);
      if (hasBaseUsd) {
        centsFromStored(entry.baselineUsd, `results[${i}].baselineUsd`);
        centsFromStored(entry.withItUsd, `results[${i}].withItUsd`);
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
    if (entry.frozenVerdict != null) {
      if (v2 && (i !== 0 || entry.frozenVerdict !== 'INCONCLUSIVE')) throw new Error(`${FILE_NAME} invalid frozen v2 trial.`);
      if (entry.frozenVerdict !== 'INCONCLUSIVE' && entry.frozenVerdict !== 'KEEP' && entry.frozenVerdict !== 'DROP') {
        throw new Error(`${FILE_NAME} results[${i}].frozenVerdict is invalid.`);
      }
      assertText(entry.frozenReason, `results[${i}].frozenReason`);
    }
    timeline.push(entry.at);
  }

  if (state.extension != null) {
    const ext = state.extension;
    if (!ext || typeof ext !== 'object') throw new Error(`${FILE_NAME} has an invalid extension record.`);
    assertIso(ext.at, 'extension.at');
    assertText(ext.reason, 'extension.reason');
    minutesFromStored(ext.hours, 'extension.hours');
    centsFromStored(ext.usd, 'extension.usd');
    assertFiniteNumber(ext.days, 'extension.days', { min: 0 });
    if (!Number.isInteger(ext.days)) throw new Error(`${FILE_NAME} has invalid extension.days.`);
    if (ext.deadline != null && parseDate(ext.deadline) == null) {
      throw new Error(`${FILE_NAME} has invalid extension.deadline.`);
    }
    if (ext.hours > c.maxExtendHours || ext.usd > c.maxExtendUsd || ext.days > c.maxExtendDays) {
      throw new Error(`${FILE_NAME} extension exceeds the frozen limits.`);
    }
    if (v2) {
      if (!state.results[0] || ext.eligibility !== c.followUp || c.followUp === 'none' ||
          Date.parse(ext.at) < Date.parse(state.results[0].at) ||
          (state.results[1] && Date.parse(ext.at) > Date.parse(state.results[1].at))) {
        throw new Error(`${FILE_NAME} invalid v2 follow-up.`);
      }
      if ((!c.deadline && ext.deadline != null) || (c.deadline && !ext.deadline) ||
          (c.maxHours == null && ext.hours !== 0) ||
          (c.deadline && ext.days !== daysBetween(c.deadline, ext.deadline))) {
        throw new Error(`${FILE_NAME} v2 extension changes an absent limit or has inconsistent days.`);
      }
    }
    if (c.deadline && ext.deadline) {
      const added = daysBetween(c.deadline, ext.deadline);
      if (added < 0 || added > c.maxExtendDays) {
        throw new Error(`${FILE_NAME} extension deadline exceeds the frozen limits.`);
      }
    }
    if (!c.deadline && ext.deadline && ext.days > c.maxExtendDays) {
      throw new Error(`${FILE_NAME} extension deadline exceeds the frozen limits.`);
    }
    if (state.results[0] && state.results[0].frozenVerdict !== 'INCONCLUSIVE') {
      throw new Error(`${FILE_NAME} extension is missing a frozen first-trial classification.`);
    }
    timeline.push(ext.at);
  } else if (state.results[0]?.frozenVerdict || (v2 && state.results.length > 1 && !(state.results[1].outcome === 'fail' && state.results[1].observedVerdict === 'DROP'))) {
    throw new Error(`${FILE_NAME} has a frozen trial classification without an extension.`);
  }

  if (state.decision != null) {
    const decision = state.decision;
    if (!decision || typeof decision !== 'object') {
      throw new Error(`${FILE_NAME} has an invalid decision record.`);
    }
    if (decision.verdict !== 'KEEP' && decision.verdict !== 'DROP' && !(v2 && decision.verdict === 'PARK')) {
      throw new Error(`${FILE_NAME} decision.verdict is invalid.`);
    }
    assertIso(decision.at, 'decision.at');
    assertText(decision.reason, 'decision.reason');
    timeline.push(decision.at);
  }

  if (v2) validateV2History(state);
  const ordered = [...timeline].sort((a, b) => Date.parse(a) - Date.parse(b));
  if (ordered[0] !== state.createdAt && Date.parse(ordered[0]) < Date.parse(state.createdAt)) {
    throw new Error(`${FILE_NAME} timestamps are not monotonic.`);
  }
  assertMonotonic(ordered);
}

async function writeSynced(path, body, flag = 'w') {
  const handle = await open(path, flag);
  try {
    await handle.writeFile(body);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

// Never write a contract that loadState would refuse.
export async function saveState(state, cwd = process.cwd()) {
  validateState(state);
  const path = filePath(cwd);
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  const body = `${JSON.stringify(state, null, 2)}\n`;
  await writeSynced(tmp, body, 'wx');
  await rename(tmp, path);
  return path;
}

export async function createState(state, cwd = process.cwd()) {
  validateState(state);
  const path = filePath(cwd);
  const body = `${JSON.stringify(state, null, 2)}\n`;
  // The caller holds the lock, so checking and then renaming is safe here, and a
  // crash never leaves an empty or partial contract.
  await publishExclusive(path, body, async (tmp) => {
    if (await access(path).then(() => true, () => false)) {
      throw Object.assign(new Error(`${FILE_NAME} already exists.`), { code: 'EEXIST' });
    }
    await rename(tmp, path);
  });
  return path;
}

// Individual amounts can be exact while their sum cannot be represented by the
// existing JSON Number. Check newly recorded aggregates before saving; don't
// reinterpret historical records that already contain canonical numbers.
export function assertStorableAggregate({ minutes, cents }, label) {
  if (!Number.isSafeInteger(minutes) || minutes > MAX_EXACT_MINUTES ||
      Math.round(fromMinutes(minutes) * 60) !== minutes) {
    throw new Error(`${label} hours cannot be stored exactly.`);
  }
  if (!Number.isSafeInteger(cents)) throw new Error(`${label} USD is outside the exact range.`);
  assertStorableDecimal(cents, 2, `${label} USD`);
}

export function assertStorableBudget(state) {
  const c = state.contract;
  const e = state.extension ?? {};
  assertStorableAggregate({
    minutes: minutesFromStored(c.maxHours ?? 0, 'hours') + minutesFromStored(e.hours ?? 0, 'hours'),
    cents: centsFromStored(c.maxUsd, 'usd') + centsFromStored(e.usd ?? 0, 'usd'),
  }, 'Combined budget');
}

export function effectiveBudget(state) {
  const contract = state.contract;
  const extra = state.extension ?? {};
  return {
    deadline: extra.deadline ?? contract.deadline,
    maxHours: contract.maxHours == null && !extra.hours
      ? contract.maxHours
      : fromMinutes(minutesFromStored(contract.maxHours ?? 0, 'hours') + minutesFromStored(extra.hours ?? 0, 'hours')),
    maxUsd: fromCents(centsFromStored(contract.maxUsd ?? 0, 'usd') + centsFromStored(extra.usd ?? 0, 'usd')),
  };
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
    (sum, entry) => {
      const minutes = sum.minutes + minutesFromStored(entry.hours, 'spend.hours');
      const cents = sum.cents + centsFromStored(entry.usd, 'spend.usd');
      return {
        hours: fromMinutes(minutes),
        usd: fromCents(cents),
        minutes,
        cents,
      };
    },
    { hours: 0, usd: 0, minutes: 0, cents: 0 },
  );
}

// Version 2 adds explicit trial validity, calibrated exposure and linked contracts.
// These fields are checked independently of the owner's manual scientific judgment.
function validateV2Contract(c) {
  for (const key of V2_KEYS) if (!(key in c)) throw new Error(`${FILE_NAME} contract is missing ${key}.`);
  for (const key of ['scope', 'baselineMethod', 'validityChecks', 'opportunity', 'followUp', 'reopenWhen', 'nextInvestment']) {
    assertText(c[key], `contract.${key}`);
  }
  if (!Number.isSafeInteger(c.minExposure) || c.minExposure < 1 || typeof c.requireEvidence !== 'boolean') {
    throw new Error(`${FILE_NAME} invalid exposure or evidence requirement.`);
  }
  const min = scaledFromStored(c.minScore, 'min score');
  const max = scaledFromStored(c.maxScore, 'max score');
  const gain = scaledFromStored(c.minGain, 'min gain');
  const tooSmall = scaledFromStored(c.tooSmallGain, 'too-small gain');
  if (!['both', 'gain', 'overhead', 'either'].includes(c.dropMode)) throw new Error(`${FILE_NAME} invalid contract.dropMode.`);
  if (!Number.isSafeInteger(max - min) || gain <= 0 || tooSmall > gain || gain > max - min ||
      (['gain', 'either'].includes(c.dropMode) && tooSmall >= gain)) {
    throw new Error(`${FILE_NAME} impossible v2 gain threshold.`);
  }
  if (c.maxTrialTime != null && scaledFromStored(c.maxTrialTime, 'contract.maxTrialTime') < 0) throw new Error(`${FILE_NAME} invalid absolute time limit.`);
  if (c.maxTrialUsd != null) centsFromStored(c.maxTrialUsd, 'contract.maxTrialUsd');
  if (c.parent != null) {
    const p = c.parent;
    if (!p || typeof p !== 'object' || !/^[a-f0-9]{64}$/.test(p.contractHash) ||
        !['KEEP', 'DROP', 'PARK'].includes(p.verdict)) throw new Error(`${FILE_NAME} invalid linked contract.`);
    assertIso(p.at, 'parent.at');
    assertText(p.project, 'parent.project');
    assertText(p.reason, 'parent.reason');
    assertText(p.reopenReason, 'parent.reopenReason');
    minutesFromStored(p.hours, 'parent.hours');
    centsFromStored(p.usd, 'parent.usd');
  }
}

function assertV2Evidence(e, label) {
  if (e == null) return;
  if (!e || typeof e !== 'object' || !/^[a-f0-9]{64}$/.test(e.sha256)) throw new Error(`${FILE_NAME} invalid ${label}.`);
  assertText(e.path, `${label}.path`);
}

function validateV2Trial(entry, i, state) {
  if (!['valid', 'invalid'].includes(entry.validityClaim)) throw new Error(`${FILE_NAME} invalid trial validity claim.`);
  assertText(entry.validityReason, 'validityReason');
  if (!['VALID', 'INVALID'].includes(entry.observedValidity) || !['KEEP', 'DROP', 'INCONCLUSIVE'].includes(entry.observedVerdict)) {
    throw new Error(`${FILE_NAME} missing trial classification receipt.`);
  }
  assertText(entry.observedReason, 'observedReason');
  if (!Number.isSafeInteger(entry.assigned) || !Number.isSafeInteger(entry.completed) ||
      entry.completed < 0 || entry.assigned < entry.completed ||
      !Number.isSafeInteger(entry.spendCount) || entry.spendCount < 0 || entry.spendCount > state.spend.length) {
    throw new Error(`${FILE_NAME} invalid exposure or spend count.`);
  }
  if (typeof entry.calibrationVerified !== 'boolean' || typeof entry.evidenceVerified !== 'boolean' ||
      (entry.evidenceVerified && !entry.evidence) || typeof entry.salvage !== 'string') {
    throw new Error(`${FILE_NAME} invalid trial verification receipt.`);
  }
  assertV2Evidence(entry.evidence, 'trial evidence');
  if (entry.outcome === 'invalid' && entry.validityClaim !== 'invalid') throw new Error(`${FILE_NAME} invalid trial classification.`);
  if (entry.outcome === 'fail' && entry.calibrationVerified) throw new Error(`${FILE_NAME} hard-stop receipt cannot claim calibration.`);
  if (entry.calibrationVerified && !state.calibrations?.some(c => c.attempt === i && Date.parse(c.at) <= Date.parse(entry.at))) {
    throw new Error(`${FILE_NAME} missing trial calibration.`);
  }
  const spent = totals(state.spend.slice(0, entry.spendCount));
  if (spent.minutes !== minutesFromStored(entry.spendHours, 'trial hours') || spent.cents !== centsFromStored(entry.spendUsd, 'trial USD')) {
    throw new Error(`${FILE_NAME} trial spend receipt does not match log.`);
  }
  if (state.spend.slice(0, entry.spendCount).some(s => Date.parse(s.at) > Date.parse(entry.at)) ||
      state.spend.slice(entry.spendCount).some(s => Date.parse(s.at) < Date.parse(entry.at))) {
    throw new Error(`${FILE_NAME} trial spend receipt has inconsistent time.`);
  }
}

function validateV2History(state) {
  if (!Array.isArray(state.calibrations) || state.calibrations.length > 2 || !Array.isArray(state.audits)) {
    throw new Error(`${FILE_NAME} missing v2 history.`);
  }
  const attempts = new Set();
  for (const c of state.calibrations) {
    if (!c || !Number.isInteger(c.attempt) || c.attempt < 0 || c.attempt > 1 ||
        c.attempt > state.results.length || attempts.has(c.attempt) || (c.attempt === 1 && !state.extension)) {
      throw new Error(`${FILE_NAME} invalid calibration.`);
    }
    attempts.add(c.attempt);
    assertIso(c.at, 'calibration.at');
    assertText(c.note, 'calibration.note');
    assertV2Evidence(c.evidence, 'calibration evidence');
    if (state.contract.requireEvidence && !c.evidence) throw new Error(`${FILE_NAME} required calibration evidence missing.`);
    if (Date.parse(c.at) < Date.parse(state.createdAt) ||
        (state.results[c.attempt] && Date.parse(c.at) > Date.parse(state.results[c.attempt].at)) ||
        (c.attempt === 1 && Date.parse(c.at) < Date.parse(state.extension.at))) {
      throw new Error(`${FILE_NAME} calibration has inconsistent time.`);
    }
  }
  assertMonotonic([state.createdAt, ...state.spend.map(s => s.at)]);
  assertMonotonic([state.createdAt, ...state.results.map(r => r.at)]);
  if (state.decision) {
    const terminalTime = Date.parse(state.decision.at);
    if ([...state.spend, ...state.results, ...state.calibrations, ...(state.extension ? [state.extension] : [])]
        .some(e => Date.parse(e.at) > terminalTime)) throw new Error(`${FILE_NAME} history after terminal decision.`);
  }
  if (!Object.hasOwn(state, 'park')) throw new Error(`${FILE_NAME} missing manual park field.`);
  if (state.park != null) {
    if (!state.decision || state.decision.verdict !== 'PARK' || state.park.at !== state.decision.at) throw new Error(`${FILE_NAME} invalid manual park receipt.`);
    assertIso(state.park.at, 'park.at');
    assertText(state.park.reason, 'park.reason');
  }
  if (state.audits.length && !state.decision) throw new Error(`${FILE_NAME} audit without terminal decision.`);
  for (const a of state.audits) {
    assertIso(a.at, 'audit.at');
    assertText(a.note, 'audit.note');
    assertV2Evidence(a.evidence, 'audit evidence');
    if (Date.parse(a.at) < Date.parse(state.decision.at)) throw new Error(`${FILE_NAME} audit before decision.`);
  }
  if (state.decision) assertMonotonic([state.decision.at, ...state.audits.map(a => a.at)]);
}
