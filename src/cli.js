import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { access, realpath, stat } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import {
  addDays,
  assertStorableAggregate,
  assertStorableBudget,
  createState,
  effectiveBudget,
  FILE_NAME,
  filePath,
  formatMinutes,
  hashContract,
  hashFile,
  loadState,
  lockPath,
  minutesFromStored,
  parseDate,
  fromCents,
  fromMinutes,
  fromScaled,
  parseHourMinutes,
  parseNonNegativeNumber,
  parseNumber,
  parseScaled,
  parseUsdCents,
  saveState,
  todayISO,
  totals,
  withLock,
} from './store.js';
import { assertDecisionConsistent, budgetOverrun, classifyV2Trial, decisionDisplay, evaluate, evidenceStatus, exhaustedCaps, explainContract, formatCheck, isTerminal, keepLineNote, oneLine } from './verdict.js';

export const EXIT_ERROR = 4;

const HELP = `trialfuse — decide early whether to keep or drop a project

Usage:
  trialfuse init [flags]
  trialfuse log <hours> [--usd N] [--note TEXT]   (hours: 0.5, 7m or 1h30m)
  trialfuse result --baseline N --with-it N --baseline-time N --with-it-time N --used yes|no --note TEXT [options]   (log the time first)
  trialfuse result fail --note TEXT
  trialfuse check
  trialfuse calibrate --status pass|fail --note TEXT [--evidence FILE] (v2)
  trialfuse result invalid --validity-reason TEXT --assigned N --completed N --note TEXT (v2)
  trialfuse park --reason TEXT (v2)
  trialfuse receipt (v2)
  trialfuse audit --note TEXT [--evidence FILE] (v2; terminal only)
  trialfuse extend --reason TEXT [--days N] [--hours N] [--usd N] [--deadline YYYY-MM-DD]
  trialfuse help

result options:
  --baseline-usd N --with-it-usd N
  --evidence FILE

init flags (non-interactive):
  --project NAME
  --question TEXT
  --proof TEXT
  --test TEXT
  --metric NAME
  --direction higher|lower
  --min-gain N
  --too-small N
  --max-overhead N
  --aggregation TEXT
  --require-cost yes|no
  --min-score N
  --max-score N
  --deadline YYYY-MM-DD
  --max-hours N
  --max-usd N
  --max-extend-hours N
  --max-extend-usd N
  --max-extend-days N
  --drop-if TEXT

Validity-first v2 (explicit opt-in, see README):
  init --version 2, plus --scope TEXT --baseline-method TEXT --validity-checks TEXT
  --opportunity TEXT --min-exposure N --require-evidence yes|no
  --follow-up TEXT|none --reopen-when TEXT --next-investment TEXT
  [--previous FILE --reopen-reason TEXT] [--max-trial-time N] [--max-trial-usd N]
  [--drop-mode both|gain|overhead|either] (default both)
  result: --validity valid|invalid --validity-reason TEXT --assigned N --completed N [--salvage TEXT]
  extend: --eligible yes (manual attestation of frozen follow-up condition)
check exit codes: 0 KEEP, 1 DROP, 2 TESTING, 3 INCONCLUSIVE, 4 error, 5 PARK (v2)
`;

export async function main(argv, io = defaultIo()) {
  try {
    const { command, flags, rest } = parseArgv(argv);

    if (!command || command === 'help' || flags.help) {
      io.stdout.write(HELP);
      return 0;
    }

    if (command === 'init') return await cmdInit(flags, io);
    if (command === 'log') return await cmdLog(rest, flags, io);
    if (command === 'result') return await cmdResult(rest, flags, io);
    if (command === 'check') return await cmdCheck(io);
    if (command === 'extend') return await cmdExtend(flags, io);
    if (command === 'calibrate') return await cmdCalibrate(flags, io);
    if (command === 'park') return await cmdPark(flags, io);
    if (command === 'receipt') return await cmdReceipt(io);
    if (command === 'audit') return await cmdAudit(flags, io);

    io.stderr.write(`Unknown command: ${command}\n\n${HELP}`);
    return EXIT_ERROR;
  } catch (err) {
    io.stderr.write(`${oneLine(err.message || err)}\n`);
    return EXIT_ERROR;
  }
}

function defaultIo() {
  return {
    stdin: input,
    stdout: output,
    stderr: process.stderr,
    cwd: process.cwd(),
  };
}

// Canonical, command-specific names. A typo must not silently change a
// frozen contract, omit a measurement, or perform a different operation.
const INIT_FLAGS = 'version project question proof test metric direction min-gain too-small max-overhead aggregation require-cost min-score max-score deadline max-hours max-usd max-extend-hours max-extend-usd max-extend-days drop-if scope baseline-method validity-checks opportunity min-exposure require-evidence follow-up reopen-when next-investment previous reopen-reason max-trial-time max-trial-usd drop-mode';
const RESULT_COMMON = 'note evidence validity-reason assigned completed salvage';
const SCORED_FLAGS = 'baseline with-it baseline-time with-it-time baseline-usd with-it-usd used validity';
const COMMAND_FLAGS = {
  init: INIT_FLAGS,
  log: 'usd note',
  result: RESULT_COMMON + ' ' + SCORED_FLAGS,
  extend: 'reason days hours usd deadline eligible',
  calibrate: 'status note evidence',
  park: 'reason',
  audit: 'note evidence',
  check: '', receipt: '', help: '',
};

function parseArgv(argv) {
  const raw = new Map();
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      rest.push(...argv.slice(i + 1));
      break;
    }
    if (arg === '-h' || arg.startsWith('--')) {
      const body = arg === '-h' ? 'help' : arg.slice(2);
      const eq = body.indexOf('=');
      const name = eq < 0 ? body : body.slice(0, eq);
      if (raw.has(name)) throw new Error(`Duplicate flag: --${name}.`);
      let value;
      if (name === 'help') {
        if (eq >= 0) throw new Error('--help does not take a value.');
        value = true;
      } else if (eq >= 0) {
        value = body.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        // Negative decimals are legal values for signed score ranges.
        if (next !== undefined && (!next.startsWith('-') || /^-\d+(?:\.\d+)?$/.test(next))) {
          value = next;
          i += 1;
        }
      }
      raw.set(name, value);
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}.`);
    } else {
      rest.push(arg);
    }
  }
  const command = rest.shift();
  if (command && !Object.hasOwn(COMMAND_FLAGS, command)) throw new Error(`Unknown command: ${command}`);
  let allowed = command ? COMMAND_FLAGS[command] : '';
  if (command === 'result' && rest[0] === 'fail') allowed = RESULT_COMMON + ' validity';
  if (command === 'result' && rest[0] === 'invalid') allowed = RESULT_COMMON;
  const flags = Object.create(null);
  for (const [name, value] of raw) {
    if (name !== 'help' && !allowed.split(' ').filter(Boolean).includes(name)) {
      throw new Error(`Unknown flag for ${command || 'trialfuse'}: --${name}.`);
    }
    if (name !== 'help' && (value === undefined || !value.trim())) {
      // Retain the familiar diagnostics for existing callers.
      if (name === 'evidence') throw new Error('--evidence needs a file path.');
      throw new Error(`--${name} needs a value (text or numeric value).`);
    }
    flags[name.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
  }
  const positionalLimit = command === 'log' || command === 'result' ? 1 : 0;
  if (rest.length > positionalLimit) throw new Error(`Unexpected positional arguments for ${command || 'trialfuse'}.`);
  return { command, flags, rest };
}

async function cmdInit(flags, io) {
  const version = flags.version === undefined ? 1 : Number(flags.version);
  if (flags.version !== undefined && !['1', '2'].includes(flags.version)) throw new Error('--version must be 1 or 2.');
  const answers = await collectInitAnswers(flags, io);
  const contract = normalizeContract(answers);
  if (version === 2) Object.assign(contract, await normalizeV2Contract({ ...flags, ...answers }, contract, io));
  else rejectV2Flags(flags);
  const now = new Date().toISOString();
  const hash = hashContract(contract);
  const state = {
    version,
    createdAt: now,
    contract,
    contractHash: hash,
    spend: [],
    results: [],
    extension: null,
    decision: null,
    ...(version === 2 ? { calibrations: [], audits: [], park: null } : {}),
  };

  return withLock(io.cwd, async () => {
    try {
      await access(filePath(io.cwd));
      throw new Error(`${FILE_NAME} already exists. Criteria are frozen at init.`);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    await createState(state, io.cwd);
    io.stdout.write(`Wrote ${FILE_NAME} for ${oneLine(contract.project)}. Criteria frozen as of ${now}.\n`);
    io.stdout.write(`SHA-256: ${hash}\n`);
    io.stdout.write(`Question: ${oneLine(contract.question)}\n`);
    io.stdout.write(`Proof: ${oneLine(contract.proof)}\n`);
    io.stdout.write(`Test: ${oneLine(contract.test)}\n`);
    io.stdout.write(`Drop if: ${oneLine(contract.dropIf)}\n`);
    io.stdout.write(`${explainContract(state).join('\n')}\n`);
    return 0;
  }, io.stderr);
}

function rejectV2Flags(flags) {
  const given = V2_INIT_FLAGS.filter(key => flags[key] !== undefined).map(flagName);
  if (given.length) throw new Error(`Validity-first options ${given.join(', ')} need --version 2.`);
}

const flagName = (key) => `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

async function collectInitAnswers(flags, io) {
  const needed = {
    project: flags.project,
    question: flags.question,
    proof: flags.proof,
    test: flags.test,
    metric: flags.metric,
    direction: flags.direction,
    minGain: flags.minGain,
    tooSmall: flags.tooSmall,
    maxOverhead: flags.maxOverhead,
    aggregation: flags.aggregation,
    requireCost: flags.requireCost,
    minScore: flags.minScore,
    maxScore: flags.maxScore,
    deadline: flags.deadline,
    maxHours: flags.maxHours,
    maxUsd: flags.maxUsd,
    maxExtendHours: flags.maxExtendHours,
    maxExtendUsd: flags.maxExtendUsd,
    maxExtendDays: flags.maxExtendDays,
    dropIf: flags.dropIf,
    version: flags.version,
    ...(flags.version === '2' ? Object.fromEntries(V2_INIT_FLAGS.map(key => [key, flags[key]])) : {}),
  };

  const required = [
    'project', 'question', 'proof', 'test', 'metric', 'direction',
    'minGain', 'tooSmall', 'maxOverhead', 'aggregation', 'requireCost',
    'maxScore', 'dropIf', 'maxExtendHours', 'maxExtendUsd', 'maxExtendDays',
  ];
  // Stop before anything else, and before the questions. cmdInit checks again under the lock.
  if (await access(filePath(io.cwd)).then(() => true, () => false)) {
    throw new Error(`${FILE_NAME} already exists. Criteria are frozen at init.`);
  }
  const missingRequired = required.filter((key) => !hasText(needed[key]));
  const hasBudgetFlag = hasText(needed.deadline) || hasText(needed.maxHours);
  const interactive = Boolean(io.stdin.isTTY);

  if ((missingRequired.length > 0 || !hasBudgetFlag || !hasText(needed.maxUsd)) && !interactive) {
    const missing = missingRequired.map(flagName);
    if (!hasBudgetFlag) missing.push('--deadline and/or --max-hours');
    if (!hasText(needed.maxUsd)) missing.push('--max-usd');
    throw new Error(`init needs flags when stdin is not a TTY. Missing: ${missing.join(', ')}.`);
  }

  if (!interactive) return needed;

  // Flags given beside the prompts are checked first, before anything is typed.
  for (const [key, check] of Object.entries(ANSWER_CHECKS)) {
    if (hasText(needed[key])) check(needed[key], needed);
  }
  checkTogether(needed);
  if (needed.version === '2') await normalizeV2FlagsOnly(flags, io);
  else rejectV2Flags(flags);

  const rl = createInterface({ input: io.stdin, output: io.stdout });
  const prompt = async (key, label, optional = false) => {
    needed[key] = await ask(rl, io, label, needed[key], { optional, check: (answer) => {
      if (answer) ANSWER_CHECKS[key]?.(answer, needed);
      checkTogether({ ...needed, [key]: answer });
    } });
  };
  try {
    await prompt('project', 'Project name');
    await prompt('question', 'One-sentence question being tested');
    await prompt('proof', 'The one result that would prove this is worth continuing');
    await prompt('test', 'Cheapest test of that proof');
    await prompt('metric', 'Metric name');
    await prompt('direction', 'Metric direction (higher or lower is better)');
    await prompt('minGain', 'Minimum gain that counts (example: 15)');
    await prompt('tooSmall', 'Gain at or below this is too small (example: 5)');
    await prompt('maxOverhead', 'Maximum overhead ratio (example: 1.5)');
    await prompt('aggregation', 'How the external time/cost numbers were aggregated');
    await prompt('requireCost', 'Require a cost pair? (yes or no)');
    await prompt('minScore', 'Minimum possible score (empty for 0)', true);
    await prompt('maxScore', 'Maximum possible score on the metric');
    await prompt('deadline', 'Deadline (YYYY-MM-DD, empty to skip)', true);
    if (hasText(needed.deadline)) await prompt('maxHours', 'Max hours (empty to skip)', true);
    else await prompt('maxHours', 'Max hours (needed without a deadline)');
    await prompt('maxUsd', 'Max money budget (USD)');
    await prompt('maxExtendHours', 'Max extra hours the one follow-up may add');
    await prompt('maxExtendUsd', 'Max extra USD the one follow-up may add');
    await prompt('maxExtendDays', 'Max extra days the one follow-up may add');
    await prompt('dropIf', 'Drop condition');
    if (flags.version === '2') {
      await prompt('dropMode', 'Gain too small, overhead too high: DROP on both, gain, overhead or either (empty for both)', true);
      if (!hasText(needed.dropMode)) needed.dropMode = undefined;
      await prompt('scope', 'Problem, user and use case');
      await prompt('baselineMethod', 'Baseline method');
      await prompt('validityChecks', 'Validity checks');
      await prompt('opportunity', 'Eligible opportunity');
      await prompt('minExposure', 'Minimum completed eligible exposure');
      await prompt('requireEvidence', 'Require evidence (yes/no)');
      await prompt('followUp', 'Frozen follow-up eligibility (or none)');
      await prompt('reopenWhen', 'Reopening condition');
      await prompt('nextInvestment', 'Next bounded investment if KEEP');
    }
  } finally {
    rl.close();
  }
  return needed;
}

// A bad answer is asked again on the spot. Otherwise one typo is reported only
// after the last prompt, and every answer is lost.
async function ask(rl, io, label, preset, { optional = false, check } = {}) {
  if (hasText(preset)) return String(preset);
  while (true) {
    const answer = (await rl.question(`${label}: `)).trim();
    try {
      if (!answer && !optional) throw new Error(`${label} is required.`);
      check(answer);
      return answer;
    } catch (err) {
      io.stdout.write(`${err.message} Try again.\n`);
    }
  }
}

function oneOf(label, choices, anyCase = true) {
  return (value) => {
    const text = String(value).trim();
    if (!choices.includes(anyCase ? text.toLowerCase() : text)) throw new Error(`${label} must be ${choices.join(' or ')}.`);
  };
}

// Early checks for the prompts. normalizeContract and normalizeV2Contract stay
// the authority on what may be frozen.
const ANSWER_CHECKS = {
  direction: oneOf('Direction', ['higher', 'lower']),
  minGain: (v) => { if (parseScaled(v, 'Minimum gain') <= 0) throw new Error('Minimum gain must be greater than 0.'); },
  tooSmall: (v) => { if (parseScaled(v, 'Too-small gain') < 0) throw new Error('Too-small gain must be >= 0.'); },
  maxOverhead: (v) => { if (parseScaled(v, 'Max overhead') <= 0) throw new Error('Max overhead must be greater than 0.'); },
  requireCost: oneOf('Require cost', ['yes', 'no']),
  minScore: (v) => { parseScaled(v, 'Min score'); },
  maxScore: (v) => { parseScaled(v, 'Max score'); },
  deadline: (v, a) => { parseNewDeadline(v, a.version); },
  maxHours: (v) => { if (!parseHourMinutes(v, 'Max hours')) throw new Error('Max hours must be greater than 0.'); },
  maxUsd: (v) => { parseUsdCents(v, 'Max USD'); },
  maxExtendHours: (v) => { parseHourMinutes(v, 'Max extend hours'); },
  maxExtendUsd: (v) => { parseUsdCents(v, 'Max extend USD'); },
  maxExtendDays: (v) => {
    parseWholeDays(v, 'Max extend days');
  },
  dropMode: oneOf('Drop mode', ['both', 'gain', 'overhead', 'either'], false),
  minExposure: (v) => { integerFlag(v, 'Minimum completed exposure', 1); },
  requireEvidence: oneOf('Require evidence', ['yes', 'no']),
};

// Rules across two or more answers. A rule applies once every answer it needs is
// known: undefined is not asked yet, an empty minimum score means 0.
function checkTogether(a) {
  const units = (key, label) => (hasText(a[key]) ? parseScaled(a[key], label) : null);
  const minGain = units('minGain', 'Minimum gain');
  const tooSmall = units('tooSmall', 'Too-small gain');
  const maxScore = units('maxScore', 'Max score');
  const minScore = a.minScore === '' ? 0 : units('minScore', 'Min score');
  if (minGain != null && tooSmall != null) {
    if (tooSmall > minGain) throw new Error('Too-small gain cannot exceed minimum gain.');
    if (['gain', 'either'].includes(a.dropMode) && tooSmall === minGain) throw new Error('Gain-only DROP and KEEP thresholds must not overlap.');
  }
  if (minScore != null && maxScore != null) {
    if (minScore >= maxScore) throw new Error('Min score must be less than max score.');
    if (a.version === '2' && minGain != null && minGain > maxScore - minScore) throw new Error('Minimum gain exceeds the exact score range.');
  }
}

// A new contract must not be over before it starts. The day is counted as check
// counts it: UTC for v2, local for v1.
function parseNewDeadline(value, version) {
  const deadline = parseDate(String(value).trim());
  if (!deadline) throw new Error('Deadline must be YYYY-MM-DD.');
  if (deadline < (version === '2' ? new Date().toISOString().slice(0, 10) : todayISO())) {
    throw new Error(`Deadline ${deadline} has already passed.`);
  }
  return deadline;
}

function hasText(value) {
  return value !== undefined && value !== null && value !== true && String(value).trim() !== '';
}

function normalizeContract(answers) {
  const direction = requiredText(answers.direction, 'Direction').toLowerCase();
  if (direction !== 'higher' && direction !== 'lower') {
    throw new Error('Direction must be higher or lower.');
  }
  const aggregationReceipt = requiredText(answers.aggregation, 'Aggregation receipt');
  const requireCostText = requiredText(answers.requireCost, 'Require cost').toLowerCase();
  if (requireCostText !== 'yes' && requireCostText !== 'no') {
    throw new Error('Require cost must be yes or no.');
  }

  const minGainUnits = parseScaled(answers.minGain, 'Minimum gain');
  const tooSmallUnits = parseScaled(answers.tooSmall, 'Too-small gain');
  const maxOverheadUnits = parseScaled(answers.maxOverhead, 'Max overhead');
  const minScoreUnits = hasText(answers.minScore) ? parseScaled(answers.minScore, 'Min score') : 0;
  const maxScoreUnits = parseScaled(answers.maxScore, 'Max score');
  if (minGainUnits == null || minGainUnits <= 0) throw new Error('Minimum gain must be greater than 0.');
  if (tooSmallUnits == null || tooSmallUnits < 0) throw new Error('Too-small gain must be >= 0.');
  if (maxOverheadUnits == null || maxOverheadUnits <= 0) throw new Error('Max overhead must be greater than 0.');
  if (maxScoreUnits == null) throw new Error('Max score is required.');
  if (minScoreUnits >= maxScoreUnits) throw new Error('Min score must be less than max score.');
  if (tooSmallUnits > minGainUnits) throw new Error('Too-small gain cannot exceed minimum gain.');
  const minGain = fromScaled(minGainUnits);
  const tooSmallGain = fromScaled(tooSmallUnits);
  const maxOverhead = fromScaled(maxOverheadUnits);
  const minScore = fromScaled(minScoreUnits);
  const maxScore = fromScaled(maxScoreUnits);

  let deadline = null;
  if (hasText(answers.deadline)) {
    deadline = parseNewDeadline(answers.deadline, answers.version);
  }

  const maxHoursMinutes = hasText(answers.maxHours) ? parseHourMinutes(answers.maxHours, 'Max hours') : null;
  const maxHours = maxHoursMinutes == null ? null : fromMinutes(maxHoursMinutes);
  if (maxHours === 0) throw new Error('Max hours must be greater than 0.');
  if (!deadline && maxHours == null) throw new Error('Set a deadline and/or max hours.');

  const maxUsdCents = parseUsdCents(answers.maxUsd, 'Max USD');
  if (maxUsdCents == null) throw new Error('Max money budget is required.');
  const maxUsd = fromCents(maxUsdCents);

  const maxExtendHours = fromMinutes(parseHourMinutes(answers.maxExtendHours, 'Max extend hours'));
  const maxExtendUsd = fromCents(parseUsdCents(answers.maxExtendUsd, 'Max extend USD'));
  const maxExtendDays = parseWholeDays(answers.maxExtendDays, 'Max extend days');
  if (maxExtendHours == null || maxExtendUsd == null || maxExtendDays == null) {
    throw new Error('Freeze the maximum extension hours, USD, and days at init.');
  }
  if (!Number.isSafeInteger(maxExtendDays)) throw new Error('Max extend days must be an integer.');

  return {
    project: requiredText(answers.project, 'Project name'),
    question: requiredText(answers.question, 'Question'),
    proof: requiredText(answers.proof, 'Proof'),
    test: requiredText(answers.test, 'Test'),
    metric: requiredText(answers.metric, 'Metric'),
    direction,
    minGain,
    tooSmallGain,
    maxOverhead,
    aggregationReceipt,
    requireCost: requireCostText === 'yes',
    minScore,
    maxScore,
    deadline,
    maxHours,
    maxUsd,
    maxExtendHours,
    maxExtendUsd,
    maxExtendDays,
    dropIf: requiredText(answers.dropIf, 'Drop condition'),
  };
}

function requiredText(value, label) {
  if (!hasText(value)) throw new Error(`${label} is required.`);
  return String(value).trim();
}

async function cmdLog(rest, flags, io) {
  if (rest.length < 1) throw new Error('Usage: trialfuse log <hours> [--usd N] [--note TEXT]');
  const minutes = parseHourMinutes(rest[0], 'Hours');
  if (minutes == null || minutes < 0) throw new Error('Hours must be non-negative.');
  const hours = fromMinutes(minutes);
  const cents = flags.usd === undefined ? 0 : parseUsdCents(flags.usd, 'USD');
  if (flags.usd === true) throw new Error('USD needs a numeric value.');
  const usd = fromCents(cents ?? 0);
  if (minutes === 0 && !usd) throw new Error('Hours must be greater than 0 unless recording a positive cost.');
  const note = flags.note && flags.note !== true ? String(flags.note) : '';

  return withLock(io.cwd, async () => {
    const { state } = await loadReady(io);
    // At an exact cap nothing is decided yet, so time really spent must still be logged.
    await refuseIfTerminal(state, io, { allowAtCap: state.version === 2 });
    if (state.version === 2 && state.results.length && !state.extension) {
      throw new Error('No further spending until the frozen follow-up is approved via extend.');
    }
    refuseAmbiguousHours(rest[0], minutes, state);
    state.spend.push({
      at: new Date().toISOString(),
      hours,
      usd: usd ?? 0,
      note,
    });
    assertStorableAggregate(totals(state.spend), 'Total spend');
    await saveState(state, io.cwd);
    io.stdout.write(`Logged ${/[hm]/.test(rest[0]) ? rest[0].trim() : `${hours}h`}` + (usd ? ` and $${usd}` : '') + '.\n');
    if (state.version === 2) {
      const over = budgetOverrun(state);
      if (over.length) io.stdout.write(`Budget exceeded: ${over.join('; ')}. Stop new spending; run trialfuse check.\n`);
      else if (exhaustedCaps(state).length) io.stdout.write('Budget reached. Stop new spending; record only already-completed proof or run trialfuse check.\n');
    }
    return 0;
  });
}

// "log 30" for half an hour would end the contract for good. A bare whole number
// that breaks the hour limit has to be written with its unit.
function refuseAmbiguousHours(text, minutes, state) {
  const { maxHours } = effectiveBudget(state);
  if (maxHours == null || !/^\d+$/.test(text.trim())) return;
  if (totals(state.spend).minutes + minutes <= minutesFromStored(maxHours, 'maxHours')) return;
  const n = text.trim();
  throw new Error(`${n} means ${n} hours, which is over the limit of ${formatMinutes(minutesFromStored(maxHours, 'maxHours'))} hours. Write ${n}m for minutes, or ${n}h if you mean hours. Nothing was logged.`);
}

// Enforce this on new attempts only, not when reading historical decisions.
function requireAttemptTime(state, spent) {
  const previous = state.results.at(-1);
  // Before 0.3.0, v1 could be extended without hours although none were left.
  // New time would end such a follow-up over the limit, so it is taken without.
  if (state.version === 1 && state.extension && !state.extension.hours && exhaustedCaps(state).includes('hours')) return;
  const priorMinutes = previous ? minutesFromStored(previous.spendHours, 'previous trial hours') : 0;
  if (spent.minutes <= priorMinutes) {
    const reason = previous ? 'No new time is logged for this follow-up.' : 'No time is logged yet.';
    throw new Error(`${reason} Log the time this trial took first, for example: trialfuse log 20m. Nothing was recorded.`);
  }
}

async function cmdResult(rest, flags, io) {
  const outcome = rest[0] === 'fail' ? 'fail' : rest[0] === 'invalid' ? 'invalid' : 'scored';
  if (rest[0] && !['fail', 'invalid'].includes(rest[0])) {
    throw new Error('Usage: trialfuse result --baseline N --with-it N --used yes|no --note TEXT');
  }
  if (!hasText(flags.note)) throw new Error('result requires --note explaining the outcome.');

  return withLock(io.cwd, async () => {
    const { state } = await loadReady(io);
    if (state.version === 1 && ['validity', 'validityReason', 'assigned', 'completed', 'salvage'].some(k => flags[k] !== undefined)) throw new Error('Validity-first result flags require v2.');
    if (state.version === 1 && outcome === 'fail' && flags.evidence !== undefined) throw new Error('--evidence for result fail requires v2.');
    if (outcome === 'invalid' && state.version !== 2) throw new Error('result invalid needs v2.');
    await refuseIfTerminal(state, io, { allowAtCap: state.version === 2 });
    const independentStop = state.version === 2 && outcome === 'fail' && !state.extension && state.results.length === 1;
    if (!independentStop) await refuseIfFollowUpBlocked(state, io);

    const spent = totals(state.spend);
    assertStorableAggregate(spent, 'Total spend');
    // A decisive result closes the contract, and time logged after it is refused.
    // An independent hard stop can only DROP, and log is not open to it.
    if (!independentStop) requireAttemptTime(state, spent);
    const entry = {
      at: new Date().toISOString(),
      outcome,
      note: String(flags.note).trim(),
      spendHours: spent.hours,
      spendUsd: spent.usd,
      aggregationReceipt: state.contract.aggregationReceipt,
    };

    if (state.version === 2) {
      await fillV2Trial(entry, state, flags, io);
      await refuseUnverifiedTrial(entry, state, io);
      // A slow evidence read can cross the inclusive UTC deadline.
      entry.at = new Date().toISOString();
    }
    if (independentStop && (entry.validityClaim !== 'valid' || !entry.evidenceVerified)) {
      throw new Error('An independent hard stop after the first trial requires valid attestation and verified evidence.');
    }
    if (outcome === 'fail' || outcome === 'invalid') {
      state.results.push(entry);
      await persistDecision(state, io);
      await saveState(state, io.cwd);
      io.stdout.write(`Recorded result: ${outcome}.\n`);
      await writeOutcome(state, io);
      return 0;
    }

    const contract = state.contract;
    const baselineUnits = parseScaled(flags.baseline, 'Baseline');
    const withItUnits = parseScaled(flags.withIt, 'With-it');
    if (baselineUnits == null || withItUnits == null) {
      throw new Error('result requires --baseline and --with-it, or result fail.');
    }
    const baseline = fromScaled(baselineUnits);
    const withIt = fromScaled(withItUnits);
    assertScore(baselineUnits, 'Baseline', contract);
    assertScore(withItUnits, 'With-it', contract);

    const baselineTimeUnits = parseScaled(flags.baselineTime, 'Baseline time');
    const withItTimeUnits = parseScaled(flags.withItTime, 'With-it time');
    if (baselineTimeUnits == null || withItTimeUnits == null) {
      throw new Error('result requires a complete --baseline-time and --with-it-time pair.');
    }
    if (baselineTimeUnits < 0 || (baselineTimeUnits === 0 && !(state.version === 2 && contract.maxTrialTime != null))) {
      throw new Error(`Baseline time must be greater than 0 so the overhead ratio is defined.${state.version === 2 && baselineTimeUnits === 0 ? ' A baseline of 0 needs --max-trial-time, which can only be set at init.' : ''}`);
    }
    if (withItTimeUnits < 0) throw new Error('With-it time must be a number >= 0.');
    const baselineTime = fromScaled(baselineTimeUnits);
    const withItTime = fromScaled(withItTimeUnits);

    if (state.version === 2 && ['baselineUsd', 'withItUsd'].some(k => flags[k] !== undefined && !hasText(flags[k]))) {
      throw new Error('Cost measurement flags require values.');
    }
    const baselineUsd = flags.baselineUsd === undefined ? null : fromCents(parseUsdCents(flags.baselineUsd, 'Baseline USD'));
    const withItUsd = flags.withItUsd === undefined ? null : fromCents(parseUsdCents(flags.withItUsd, 'With-it USD'));
    if ((baselineUsd == null) !== (withItUsd == null)) {
      throw new Error('Cost measurements must be a complete --baseline-usd and --with-it-usd pair.');
    }
    if ((contract.requireCost || (state.version === 2 && contract.maxTrialUsd != null)) && (baselineUsd == null || withItUsd == null)) {
      throw new Error('This contract requires a complete cost pair.');
    }
    if (!hasText(flags.used)) throw new Error('result requires --used yes|no.');

    entry.baseline = baseline;
    entry.withIt = withIt;
    entry.baselineTime = baselineTime;
    entry.withItTime = withItTime;
    entry.baselineUsd = baselineUsd;
    entry.withItUsd = withItUsd;
    entry.used = parseUsed(flags.used);
    entry.aggregationReceipt = contract.aggregationReceipt;

    if (state.version !== 2 && flags.evidence !== undefined) {
      if (!hasText(flags.evidence)) {
        throw new Error('--evidence needs a file path.');
      }
      const evidencePath = String(flags.evidence);
      entry.evidence = await evidenceRecord(evidencePath, io);
    }

    state.results.push(entry);
    await persistDecision(state, io);
    await saveState(state, io.cwd);
    const gainUnits = contract.direction === 'lower' ? baselineUnits - withItUnits : withItUnits - baselineUnits;
    io.stdout.write(`Recorded result: baseline ${baseline}, with-it ${withIt}, gain ${fromScaled(gainUnits)}, used ${entry.used}.\n`);
    await writeOutcome(state, io);
    return 0;
  });
}

// result decides the contract as soon as it is recorded, so it says what it
// decided and which spend it counted.
async function writeOutcome(state, io) {
  const latest = state.results.at(-1);
  if (latest.observedValidity === 'INVALID') io.stdout.write(`Trial: INVALID; ${oneLine(latest.observedReason)} This attempt is used.\n`);
  const report = await evaluate(state, { cwd: io.cwd });
  io.stdout.write(`Decision: ${report.verdict}${state.decision ? ' (final)' : isTerminal(report.verdict) ? ' (run trialfuse check to save it)' : ''}. Spend counted: ${formatMinutes(minutesFromStored(latest.spendHours, 'hours'))} hours, $${latest.spendUsd}.\n`);
  const borderline = keepLineNote(report, state);
  if (borderline) io.stdout.write(`${borderline}\n`);
}

// A missing step or a changed file says nothing about the thing on trial, so it
// must not use up the attempt. Whoever means it can record result invalid.
async function refuseUnverifiedTrial(entry, state, io) {
  if (entry.validityClaim !== 'valid') return;
  const refuse = (what) => { throw new Error(`${what} Nothing was recorded. If the trial itself failed, use result invalid.`); };
  if (entry.outcome === 'scored' && !entry.calibrationVerified) {
    const calibration = state.calibrations.find(c => c.attempt === state.results.length);
    if (!calibration) refuse('This attempt has no calibration. Run trialfuse calibrate first.');
    refuse(`${(await evidenceStatus(calibration, io.cwd)).warning ?? 'Calibration evidence changed'}. It must be the exact file given to calibrate.`);
  }
  if ((state.contract.requireEvidence || entry.outcome === 'fail') && !entry.evidence) {
    refuse(`${entry.outcome === 'fail' ? 'A hard stop' : 'This contract'} requires evidence. Add --evidence FILE.`);
  }
  if (entry.evidence && !entry.evidenceVerified) refuse(`Evidence file changed while it was read: ${entry.evidence.path}.`);
}

function assertScore(valueUnits, label, contract) {
  const minUnits = parseScaled(contract.minScore, 'Min score');
  const maxUnits = parseScaled(contract.maxScore, 'Max score');
  if (valueUnits < minUnits || valueUnits > maxUnits) {
    throw new Error(`${label} must be between ${contract.minScore} and ${contract.maxScore}.`);
  }
}

function parseUsed(value) {
  const used = String(value).trim().toLowerCase();
  if (used !== 'yes' && used !== 'no') throw new Error('--used must be yes or no.');
  return used;
}

async function cmdCheck(io) {
  return withLock(io.cwd, async () => {
    const { state } = await loadReady(io);
    const report = await evaluate(state, { cwd: io.cwd });
    if (isTerminal(report.verdict) && !state.decision) {
      state.decision = {
        verdict: report.verdict,
        at: new Date().toISOString(),
        reason: report.reason,
      };
      await saveState(state, io.cwd);
    }
    io.stdout.write(formatCheck(report, state));
    return report.code;
  });
}

async function cmdExtend(flags, io) {
  if (!hasText(flags.reason)) {
    throw new Error('extend requires --reason so the extension is deliberate and visible.');
  }

  return withLock(io.cwd, async () => {
    const { state } = await loadReady(io);
    await refuseIfTerminal(state, io);
    if (state.extension) {
      throw new Error('Budget extensions are limited to 1. Further creep is refused.');
    }

    const report = await evaluate(state, { cwd: io.cwd });
    if (report.verdict !== 'INCONCLUSIVE') {
      throw new Error('extend is allowed only after the first INCONCLUSIVE result.');
    }

    const contract = state.contract;
    if (state.version === 2 && ['days', 'deadline', 'hours', 'usd'].some(k => flags[k] !== undefined && !hasText(flags[k]))) throw new Error('Extension flags require values.');
    if (state.version === 1 && flags.eligible !== undefined) throw new Error('--eligible requires v2.');
    if (flags.days !== undefined && flags.deadline !== undefined) throw new Error('Choose --days or --deadline, not both.');
    if (state.version === 2 && flags.eligible !== 'yes') throw new Error('extend requires --eligible yes attesting the frozen follow-up eligibility.');
    const extra = { hours: 0, usd: 0, days: 0, deadline: contract.deadline };

    if (hasText(flags.deadline)) {
      const deadline = parseDate(String(flags.deadline).trim());
      if (!deadline) throw new Error('Deadline must be YYYY-MM-DD.');
      extra.deadline = deadline;
    } else if (hasText(flags.days)) {
      const days = parseWholeDays(flags.days, 'Days');
      if (!days) throw new Error('Days must be greater than 0.');
      extra.days = days;
      const base = state.version === 2 && contract.deadline ? contract.deadline : contract.deadline && contract.deadline > todayISO() ? contract.deadline : todayISO();
      extra.deadline = addDays(base, days);
      if (!parseDate(extra.deadline)) throw new Error('Extension deadline is outside the supported calendar range.');
    }

    if (hasText(flags.hours)) {
      extra.hours = fromMinutes(parseHourMinutes(flags.hours, 'Hours'));
      if (!extra.hours) throw new Error('Hours must be greater than 0.');
    }
    if (hasText(flags.usd)) {
      extra.usd = fromCents(parseUsdCents(flags.usd, 'USD'));
    }

    if (state.version === 1) {
      // Adding hours to a contract without an hour limit would create one, below what is already spent.
      if (contract.maxHours == null && extra.hours) throw new Error('This contract has no hour limit to extend.');
      if (contract.deadline && daysBetweenSafe(contract.deadline, extra.deadline) < 0) throw new Error('Extension cannot shorten the deadline.');
      if (hasText(flags.deadline)) parseNewDeadline(flags.deadline);
      if (!contract.deadline && hasText(flags.deadline)) extra.days = daysBetweenSafe(todayISO(), extra.deadline);
      // A follow-up needs new time, so without new hours here it could only end over the limit.
      if (exhaustedCaps(state).includes('hours') && !extra.hours) {
        throw new Error('All hours are used, and a follow-up needs time. Add --hours.');
      }
    }
    if (state.version === 2) {
      if ((!contract.deadline && (flags.days !== undefined || flags.deadline !== undefined)) ||
          (contract.maxHours == null && extra.hours !== 0)) throw new Error('Cannot introduce an absent v2 budget limit during follow-up.');
      if (contract.deadline) {
        extra.days = daysBetweenSafe(contract.deadline, extra.deadline);
        if (!Number.isInteger(extra.days) || extra.days < 0) throw new Error('Extension cannot shorten the deadline.');
      }
      const hits = exhaustedCaps(state);
      if ((hits.includes('hours') && !extra.hours) || (hits.includes('money') && !extra.usd)) {
        throw new Error('Follow-up must have room under each exhausted cap.');
      }
    }
    if (state.version !== 2 && !extra.hours && !extra.usd && extra.deadline === contract.deadline) {
      throw new Error('extend needs at least one of --days, --deadline, --hours, or --usd.');
    }
    if (extra.hours > contract.maxExtendHours) {
      throw new Error(`Extension hours cannot exceed the frozen max of ${formatMinutes(minutesFromStored(contract.maxExtendHours, 'maxExtendHours'))}.`);
    }
    if (extra.usd > contract.maxExtendUsd) {
      throw new Error(`Extension USD cannot exceed the frozen max of ${contract.maxExtendUsd}.`);
    }
    if (extra.days > contract.maxExtendDays) {
      throw new Error(`Extension days cannot exceed the frozen max of ${contract.maxExtendDays}.`);
    }
    if (hasText(flags.deadline) && contract.deadline) {
      const added = daysBetweenSafe(contract.deadline, extra.deadline);
      if (added > contract.maxExtendDays) {
        throw new Error(`Extension days cannot exceed the frozen max of ${contract.maxExtendDays}.`);
      }
    }

    const first = state.results[0];
    first.frozenVerdict = 'INCONCLUSIVE';
    first.frozenReason = state.version === 2 ? report.trial.reason : report.reason;
    state.extension = {
      at: new Date().toISOString(),
      reason: String(flags.reason).trim(),
      ...(state.version === 2 ? { eligibility: contract.followUp } : {}),
      hours: extra.hours,
      usd: extra.usd,
      days: extra.days,
      deadline: extra.deadline,
    };
    assertStorableBudget(state);
    await saveState(state, io.cwd);
    const budget = effectiveBudget(state);
    io.stdout.write(`Extended. Reason recorded: ${oneLine(state.extension.reason)}\n`);
    io.stdout.write(`Budget now: hours ${budget.maxHours == null ? 'none' : formatMinutes(minutesFromStored(budget.maxHours, 'maxHours'))}, USD ${budget.maxUsd ?? 'none'}, deadline ${budget.deadline ?? 'none'}.\n`);
    return 0;
  });
}

function daysBetweenSafe(from, to) {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

async function loadReady(io) {
  const loaded = await loadState(io.cwd);
  await assertDecisionConsistent(loaded.state, io.cwd);
  return loaded;
}

async function refuseIfTerminal(state, io, { allowAtCap = false } = {}) {
  if (isTerminal(state.decision?.verdict)) {
    throw new Error(`${state.decision.verdict} is final. Further results, spend, or extensions are refused.`);
  }
  const report = await evaluate(state, { cwd: io.cwd, allowAtCap });
  if (isTerminal(report.verdict)) {
    throw new Error(`${report.verdict} is final. Further results, spend, or extensions are refused.`);
  }
}

async function refuseIfFollowUpBlocked(state, io) {
  if (state.results.length >= 2) {
    throw new Error('The follow-up limit is exhausted. No further trial may be recorded.');
  }
  if (state.results.length === 0) return;
  const report = await evaluate(state, { cwd: io.cwd, allowAtCap: state.version === 2 });
  if (report.verdict === 'INCONCLUSIVE' && !state.extension) {
    throw new Error('INCONCLUSIVE allows one follow-up only after trialfuse extend.');
  }
}

async function persistDecision(state, io) {
  if (state.version === 2 && state.results.length) {
    const index = state.results.length - 1;
    const latest = state.results[index];
    const trial = classifyV2Trial(latest, state, index);
    latest.observedValidity = trial.validity;
    latest.observedReason = trial.reason;
    latest.observedVerdict = trial.verdict;
  }
  const report = await evaluate(state, { cwd: io.cwd });
  if (report.verdict === 'DROP' || (state.version === 2 && isTerminal(report.verdict))) {
    state.decision = {
      verdict: report.verdict,
      at: new Date().toISOString(),
      reason: report.reason,
    };
  }
}

const V2_INIT_FLAGS = ['scope', 'baselineMethod', 'validityChecks', 'opportunity', 'minExposure',
  'requireEvidence', 'followUp', 'reopenWhen', 'nextInvestment', 'previous', 'reopenReason',
  'maxTrialTime', 'maxTrialUsd', 'dropMode'];

function parseWholeDays(value, label) {
  const n = parseNonNegativeNumber(value, label);
  if (n == null) return null;
  if (!Number.isSafeInteger(n) || !/^(?:0|[1-9]\d*)(?:\.0+)?$/.test(String(value).trim())) {
    throw new Error(`${label} must be an integer.`);
  }
  return n;
}

function integerFlag(value, label, min = 0) {
  const n = parseNumber(value, label);
  if (/\.\d*[1-9]/.test(String(value)) || !Number.isSafeInteger(n) || n < min) throw new Error(`${label} must be an integer >= ${min}.`);
  return n;
}

// v2 values that only flags can give, so init can check them before the prompts.
async function normalizeV2FlagsOnly(flags, io) {
  const maxTrialTime = flags.maxTrialTime === undefined ? null : fromScaled(parseScaled(requiredText(flags.maxTrialTime, 'Max trial time'), 'Max trial time'));
  const maxTrialUsd = flags.maxTrialUsd === undefined ? null : fromCents(parseUsdCents(requiredText(flags.maxTrialUsd, 'Max trial USD'), 'Max trial USD'));
  if (maxTrialTime != null && maxTrialTime < 0) throw new Error('Max trial time must be >= 0.');
  let parent = null;
  if (flags.previous !== undefined || flags.reopenReason !== undefined) {
    requiredText(flags.previous, 'Previous contract file');
    const previous = resolve(io.cwd, flags.previous);
    const reopenReason = requiredText(flags.reopenReason, 'Reopen reason (new evidence or different use case)');
    if (basename(previous) !== FILE_NAME || dirname(previous) === resolve(io.cwd)) throw new Error('Use a prior trialfuse.json in a distinct directory.');
    const { state } = await loadState(dirname(previous));
    await assertDecisionConsistent(state, dirname(previous));
    if (!state.decision || !isTerminal(state.decision.verdict)) throw new Error('Previous contract must have a recorded terminal decision; run check there first.');
    const spent = totals(state.spend);
    parent = { contractHash: state.contractHash, project: state.contract.project, verdict: state.decision.verdict,
      at: state.decision.at, reason: state.decision.reason, hours: spent.hours, usd: spent.usd, reopenReason };
  }
  return { maxTrialTime, maxTrialUsd, parent };
}

async function normalizeV2Contract(flags, base, io) {
  const dropMode = flags.dropMode === undefined ? 'both' : requiredText(flags.dropMode, 'Drop mode');
  if (!['both', 'gain', 'overhead', 'either'].includes(dropMode)) throw new Error('Drop mode must be both, gain, overhead, or either.');
  if (['gain', 'either'].includes(dropMode) && parseScaled(base.tooSmallGain, 'Too-small gain') >= parseScaled(base.minGain, 'Minimum gain')) throw new Error('Gain-only DROP and KEEP thresholds must not overlap.');
  const requireEvidence = parseUsed(requiredText(flags.requireEvidence, 'Require evidence')) === 'yes';
  const scoreRange = parseScaled(base.maxScore, 'Max score') - parseScaled(base.minScore, 'Min score');
  if (!Number.isSafeInteger(scoreRange) || parseScaled(base.minGain, 'Minimum gain') > scoreRange) throw new Error('Minimum gain exceeds the exact score range.');
  const { maxTrialTime, maxTrialUsd, parent } = await normalizeV2FlagsOnly(flags, io);
  return {
    schemaVersion: 2,
    scope: requiredText(flags.scope, 'Scope (problem, intended users and use case)'),
    baselineMethod: requiredText(flags.baselineMethod, 'Baseline method'),
    validityChecks: requiredText(flags.validityChecks, 'Validity checks'),
    opportunity: requiredText(flags.opportunity, 'Eligible opportunity'),
    minExposure: integerFlag(flags.minExposure, 'Minimum completed exposure', 1),
    requireEvidence,
    followUp: requiredText(flags.followUp, 'Follow-up eligibility (or none)').replace(/^none$/i, 'none'),
    reopenWhen: requiredText(flags.reopenWhen, 'Reopening condition'),
    nextInvestment: requiredText(flags.nextInvestment, 'Next bounded investment if KEEP'),
    maxTrialTime, maxTrialUsd, dropMode, parent,
  };
}

async function optionalEvidence(flags, io) {
  if (flags.evidence === undefined) return null;
  // Paths are literal. Trimming may select an entirely different file.
  return evidenceRecord(flags.evidence, io);
}

async function evidenceRecord(path, io) {
  const absolute = resolve(io.cwd, path);
  const target = await realpath(absolute);
  if (target === await realpath(filePath(io.cwd)) || target === await realpath(lockPath(io.cwd))) {
    throw new Error('Evidence must be separate from the active contract and lock.');
  }
  const info = await stat(absolute);
  if (info.isFile() && info.size === 0) throw new Error(`Evidence file is empty: ${path}. Nothing was recorded.`);
  return { path, sha256: await hashFile(absolute) };
}

async function fillV2Trial(entry, state, flags, io) {
  entry.validityClaim = entry.outcome === 'invalid' ? 'invalid' : requiredText(flags.validity, 'Validity claim');
  if (!['valid', 'invalid'].includes(entry.validityClaim)) throw new Error('--validity must be valid or invalid.');
  entry.validityReason = requiredText(flags.validityReason, 'Validity reason (address frozen criteria)');
  entry.assigned = integerFlag(flags.assigned, 'Assigned exposure');
  entry.completed = integerFlag(flags.completed, 'Completed eligible exposure');
  if (entry.completed > entry.assigned) throw new Error('Completed eligible exposure cannot exceed assigned.');
  entry.spendCount = state.spend.length;
  entry.salvage = flags.salvage === undefined ? '' : requiredText(flags.salvage, 'Salvage');
  entry.evidence = await optionalEvidence(flags, io);
  entry.evidenceVerified = Boolean(entry.evidence && (await evidenceStatus(entry, io.cwd)).ok);
  const calibration = state.calibrations.find(c => c.attempt === state.results.length);
  entry.calibrationVerified = entry.outcome === 'scored' && Boolean(calibration && (await evidenceStatus(calibration, io.cwd)).ok);
}

async function cmdCalibrate(flags, io) {
  const status = requiredText(flags.status, 'Calibration status');
  if (!['pass', 'fail'].includes(status)) throw new Error('--status must be pass or fail.');
  const note = requiredText(flags.note, 'Calibration note (baseline, controls, exposure)');
  return withLock(io.cwd, async () => {
    const { state } = await loadReady(io);
    if (state.version !== 2) throw new Error('calibrate requires a v2 contract.');
    await refuseIfTerminal(state, io, { allowAtCap: true });
    await refuseIfFollowUpBlocked(state, io);
    const attempt = state.results.length;
    if (state.calibrations.some(c => c.attempt === attempt)) throw new Error('This attempt already has a recorded calibration.');
    if (status === 'pass' && state.contract.requireEvidence && flags.evidence === undefined) {
      throw new Error('This contract requires evidence. Add --evidence FILE; nothing was recorded.');
    }
    const evidence = await optionalEvidence(flags, io);
    const verified = evidence && (await evidenceStatus({ evidence }, io.cwd)).ok;
    if (status === 'pass' && (!state.contract.requireEvidence || verified) && (!evidence || verified)) {
      state.calibrations.push({ at: new Date().toISOString(), attempt, note, evidence });
    } else {
      // Failed calibration consumes a bounded attempt, but is not a scored trial.
      const spent = totals(state.spend);
      assertStorableAggregate(spent, 'Total spend');
      requireAttemptTime(state, spent);
      state.results.push({ at: new Date().toISOString(), outcome: 'invalid', note,
        validityClaim: 'invalid', validityReason: status === 'fail' ? `Calibration failed: ${note}` : 'Calibration required evidence not verified.',
        spendHours: spent.hours, spendUsd: spent.usd, aggregationReceipt: state.contract.aggregationReceipt,
        assigned: 0, completed: 0, spendCount: state.spend.length, salvage: '', evidence,
        evidenceVerified: Boolean(verified), calibrationVerified: false });
      await persistDecision(state, io);
    }
    await saveState(state, io.cwd);
    io.stdout.write(`Calibration recorded for attempt ${attempt + 1}.\n`);
    if (state.results.length > attempt) await writeOutcome(state, io);
    return 0;
  });
}

async function cmdReceipt(io) {
  return withLock(io.cwd, async () => {
    const { state } = await loadReady(io);
    if (state.version !== 2) throw new Error('receipt requires a v2 contract.');
    const report = await evaluate(state, { cwd: io.cwd });
    // Exporting a receipt is observational. Only result/check/park may
    // persist a decision; an exact-cap result may still be admissible.
    const actionIsPreview = state.decision == null;
    const next = actionIsPreview && isTerminal(report.verdict)
      ? 'Stop new spending. Preview only; record any admissible completed proof before check closes the contract.'
      : report.verdict === 'KEEP'
        ? (report.evidenceIssue ? 'Review evidence warnings before relying on the historical KEEP; do not start the next investment until resolved.' : state.contract.nextInvestment)
        : isTerminal(report.verdict) ? 'Stop spending.' : 'Within contract only.';
    io.stdout.write(JSON.stringify({ ...state, budget: effectiveBudget(state), spent: totals(state.spend),
      action: report.verdict, actionIsPreview, reason: report.reason, trial: report.trial ?? null, warnings: report.warnings,
      display: decisionDisplay(report, state),
      next }, null, 2) + '\n');
    return 0;
  });
}

async function cmdAudit(flags, io) {
  const note = requiredText(flags.note, 'Audit note');
  return withLock(io.cwd, async () => {
    const { state } = await loadReady(io);
    if (state.version !== 2 || !state.decision) throw new Error('audit requires a recorded terminal v2 decision.');
    state.audits.push({ at: new Date().toISOString(), note, evidence: await optionalEvidence(flags, io) });
    await saveState(state, io.cwd);
    io.stdout.write('Audit appended; original decision unchanged.\n');
    return 0;
  });
}

async function cmdPark(flags, io) {
  const reason = requiredText(flags.reason, 'Park reason');
  return withLock(io.cwd, async () => {
    const { state } = await loadReady(io);
    if (state.version !== 2) throw new Error('park requires a v2 contract.');
    await refuseIfTerminal(state, io);
    state.park = { at: new Date().toISOString(), reason };
    const report = await evaluate(state, { cwd: io.cwd });
    if (report.verdict !== 'PARK') throw new Error('A decisive result cannot be manually parked.');
    state.decision = { verdict: 'PARK', at: state.park.at, reason: report.reason };
    await saveState(state, io.cwd);
    io.stdout.write('Parked. Stop further spending under this contract.\n');
    return 0;
  });
}
