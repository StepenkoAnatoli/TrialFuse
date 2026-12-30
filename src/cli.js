import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  addDays,
  criteriaOf,
  FILE_NAME,
  filePath,
  hashCriteria,
  hashFile,
  loadState,
  parseDate,
  parseNonNegativeNumber,
  parseNumber,
  saveState,
  todayISO,
} from './store.js';
import { evaluate, formatCheck } from './verdict.js';

const HELP = `killswitch — decide early whether to keep or drop a project

Usage:
  killswitch init [flags]
  killswitch log <hours> [--usd N] [--note TEXT]
  killswitch result --baseline N --with-it N --used yes|no --note TEXT [options]
  killswitch result fail --note TEXT
  killswitch check
  killswitch extend --reason TEXT [--days N] [--hours N] [--usd N] [--deadline YYYY-MM-DD]
  killswitch help

result options:
  --baseline-time N --with-it-time N
  --baseline-usd N --with-it-usd N
  --evidence FILE

init flags (non-interactive):
  --project NAME
  --question TEXT
  --proof TEXT
  --test TEXT
  --metric NAME
  --min-gain N
  --too-small N
  --max-overhead N
  --max-score N
  --deadline YYYY-MM-DD
  --max-hours N
  --max-usd N
  --drop-if TEXT

check exit codes: 0 KEEP, 1 DROP, 2 TESTING, 3 INCONCLUSIVE
`;

export async function main(argv, io = defaultIo()) {
  try {
    const { command, flags, rest } = parseArgv(argv);

    if (!command || command === 'help' || flags.help || flags.h) {
      io.stdout.write(HELP);
      return 0;
    }

    if (command === 'init') return await cmdInit(flags, io);
    if (command === 'log') return await cmdLog(rest, flags, io);
    if (command === 'result') return await cmdResult(rest, flags, io);
    if (command === 'check') return await cmdCheck(io);
    if (command === 'extend') return await cmdExtend(flags, io);

    io.stderr.write(`Unknown command: ${command}\n\n${HELP}`);
    return 1;
  } catch (err) {
    io.stderr.write(`${err.message || err}\n`);
    return 1;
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

function parseArgv(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      rest.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const body = arg.slice(2);
      const eq = body.indexOf('=');
      if (eq !== -1) {
        flags[camel(body.slice(0, eq))] = body.slice(eq + 1);
        continue;
      }
      const key = camel(body);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
      continue;
    }
    if (arg.startsWith('-') && arg.length === 2) {
      flags[arg.slice(1)] = true;
      continue;
    }
    rest.push(arg);
  }
  const command = rest.shift();
  return { command, flags, rest };
}

function camel(flag) {
  return flag.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

async function cmdInit(flags, io) {
  const path = filePath(io.cwd);
  try {
    await access(path);
    throw new Error(`${FILE_NAME} already exists. Criteria are meant to be frozen; edit the file only if you must.`);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  const answers = await collectInitAnswers(flags, io);
  const criteria = normalizeCriteria(answers);
  const now = new Date().toISOString();
  const hash = hashCriteria(criteria);
  const state = {
    version: 1,
    createdAt: now,
    criteria,
    frozenCriteria: { ...criteria },
    criteriaHash: hash,
    authorizedHash: hash,
    originalBudget: {
      deadline: criteria.deadline,
      maxHours: criteria.maxHours,
      maxUsd: criteria.maxUsd,
    },
    criteriaHistory: [],
    spend: [],
    results: [],
    extensions: [],
    maxExtensions: 1,
  };
  await saveState(state, io.cwd);
  io.stdout.write(`Wrote ${FILE_NAME} for ${criteria.project}. Criteria frozen as of ${now}.\n`);
  io.stdout.write(`SHA-256: ${hash}\n`);
  io.stdout.write(`Question: ${criteria.question}\n`);
  io.stdout.write(`Proof: ${criteria.proof}\n`);
  io.stdout.write(`Test: ${criteria.test}\n`);
  io.stdout.write(`Drop if: ${criteria.dropIf}\n`);
  return 0;
}

async function collectInitAnswers(flags, io) {
  const needed = {
    project: flags.project,
    question: flags.question,
    proof: flags.proof,
    test: flags.test,
    metric: flags.metric,
    minGain: flags.minGain,
    tooSmall: flags.tooSmall,
    maxOverhead: flags.maxOverhead,
    maxScore: flags.maxScore,
    deadline: flags.deadline,
    maxHours: flags.maxHours,
    maxUsd: flags.maxUsd,
    dropIf: flags.dropIf,
  };

  const required = [
    'project',
    'question',
    'proof',
    'test',
    'metric',
    'minGain',
    'tooSmall',
    'maxOverhead',
    'maxScore',
    'dropIf',
  ];
  const missingRequired = required.filter((key) => !hasText(needed[key]));
  const hasBudgetFlag = hasText(needed.deadline) || hasText(needed.maxHours);
  const interactive = Boolean(io.stdin.isTTY);

  if ((missingRequired.length > 0 || !hasBudgetFlag || !hasText(needed.maxUsd)) && !interactive) {
    const missing = [...missingRequired];
    if (!hasBudgetFlag) missing.push('deadline and/or max-hours');
    if (!hasText(needed.maxUsd)) missing.push('max-usd');
    throw new Error(
      `init needs flags when stdin is not a TTY. Missing: ${missing.join(', ')}.`,
    );
  }

  if (!interactive) return needed;

  const rl = createInterface({ input: io.stdin, output: io.stdout });
  try {
    needed.project = await ask(rl, 'Project name', needed.project);
    needed.question = await ask(rl, 'One-sentence question being tested', needed.question);
    needed.proof = await ask(rl, 'The one result that would prove this is worth continuing', needed.proof);
    needed.test = await ask(rl, 'Cheapest test of that proof', needed.test);
    needed.metric = await ask(rl, 'Metric name', needed.metric);
    needed.minGain = await ask(rl, 'Minimum gain that counts', needed.minGain);
    needed.tooSmall = await ask(rl, 'Gain at or below this is too small', needed.tooSmall);
    needed.maxOverhead = await ask(rl, 'Maximum overhead ratio (e.g. 1.5)', needed.maxOverhead);
    needed.maxScore = await ask(rl, 'Maximum possible score on the metric', needed.maxScore);
    needed.deadline = await ask(rl, 'Deadline (YYYY-MM-DD, empty to skip)', needed.deadline, { optional: true });
    needed.maxHours = await ask(rl, 'Max hours (empty to skip)', needed.maxHours, { optional: true });
    needed.maxUsd = await ask(rl, 'Max money budget (USD)', needed.maxUsd);
    needed.dropIf = await ask(rl, 'Drop condition', needed.dropIf);
  } finally {
    rl.close();
  }
  return needed;
}

async function ask(rl, label, preset, { optional = false } = {}) {
  if (hasText(preset)) return String(preset);
  const answer = (await rl.question(`${label}: `)).trim();
  if (!answer && !optional) {
    throw new Error(`${label} is required.`);
  }
  return answer;
}

function hasText(value) {
  return value !== undefined && value !== null && value !== true && String(value).trim() !== '';
}

function normalizeCriteria(answers) {
  const project = requiredText(answers.project, 'Project name');
  const question = requiredText(answers.question, 'Question');
  const proof = requiredText(answers.proof, 'Proof');
  const test = requiredText(answers.test, 'Test');
  const metric = requiredText(answers.metric, 'Metric');
  const dropIf = requiredText(answers.dropIf, 'Drop condition');

  const minGain = parseNumber(answers.minGain, 'Minimum gain');
  const tooSmallGain = parseNumber(answers.tooSmall, 'Too-small gain');
  const maxOverhead = parseNonNegativeNumber(answers.maxOverhead, 'Max overhead');
  const maxScore = parseNonNegativeNumber(answers.maxScore, 'Max score');
  if (minGain == null) throw new Error('Minimum gain is required.');
  if (tooSmallGain == null) throw new Error('Too-small gain is required.');
  if (maxOverhead == null || maxOverhead <= 0) throw new Error('Max overhead must be greater than 0.');
  if (maxScore == null || maxScore <= 0) throw new Error('Max score must be greater than 0.');
  if (tooSmallGain > minGain) throw new Error('Too-small gain cannot exceed minimum gain.');

  let deadline = null;
  if (hasText(answers.deadline)) {
    deadline = parseDate(String(answers.deadline).trim());
    if (!deadline) throw new Error('Deadline must be YYYY-MM-DD.');
  }

  const maxHours = hasText(answers.maxHours)
    ? parseNonNegativeNumber(answers.maxHours, 'Max hours')
    : null;
  if (maxHours === 0) throw new Error('Max hours must be greater than 0.');

  if (!deadline && maxHours == null) {
    throw new Error('Set a deadline and/or max hours.');
  }

  const maxUsd = parseNonNegativeNumber(answers.maxUsd, 'Max USD');
  if (maxUsd == null) throw new Error('Max money budget is required.');

  return {
    project,
    question,
    proof,
    test,
    metric,
    minGain,
    tooSmallGain,
    maxOverhead,
    maxScore,
    deadline,
    maxHours,
    maxUsd,
    dropIf,
  };
}

function requiredText(value, label) {
  if (!hasText(value)) throw new Error(`${label} is required.`);
  return String(value).trim();
}

async function cmdLog(rest, flags, io) {
  if (rest.length < 1) throw new Error('Usage: killswitch log <hours> [--usd N] [--note TEXT]');
  const hours = parseNonNegativeNumber(rest[0], 'Hours');
  if (hours == null || hours <= 0) throw new Error('Hours must be greater than 0.');
  const usd = flags.usd === undefined ? 0 : parseNonNegativeNumber(flags.usd, 'USD');
  const note = flags.note && flags.note !== true ? String(flags.note) : '';

  const { state, edited } = await loadState(io.cwd);
  warnIfEdited(edited, io);
  state.spend.push({
    at: new Date().toISOString(),
    hours,
    usd: usd ?? 0,
    note,
  });
  await saveState(state, io.cwd);
  io.stdout.write(`Logged ${hours}h` + (usd ? ` and $${usd}` : '') + '.\n');
  return 0;
}

async function cmdResult(rest, flags, io) {
  const outcome = rest[0] === 'fail' ? 'fail' : 'scored';
  if (rest[0] && rest[0] !== 'fail') {
    throw new Error('Usage: killswitch result --baseline N --with-it N --used yes|no --note TEXT');
  }
  if (!hasText(flags.note)) {
    throw new Error('result requires --note explaining the outcome.');
  }

  const { state, edited } = await loadState(io.cwd);
  warnIfEdited(edited, io);

  const entry = {
    at: new Date().toISOString(),
    outcome,
    note: String(flags.note).trim(),
  };

  if (outcome === 'fail') {
    if (hasText(flags.used)) entry.used = parseUsed(flags.used);
    state.results.push(entry);
    await saveState(state, io.cwd);
    io.stdout.write('Recorded result: fail.\n');
    return 0;
  }

  const baseline = parseNumber(flags.baseline, 'Baseline');
  const withIt = parseNumber(flags.withIt, 'With-it');
  if (baseline == null || withIt == null) {
    throw new Error('result requires --baseline and --with-it, or result fail.');
  }
  if (!hasText(flags.used)) {
    throw new Error('result requires --used yes|no.');
  }

  entry.baseline = baseline;
  entry.withIt = withIt;
  entry.used = parseUsed(flags.used);
  entry.counts = entry.used !== 'no';
  entry.baselineTime = parseNonNegativeNumber(flags.baselineTime, 'Baseline time');
  entry.withItTime = parseNonNegativeNumber(flags.withItTime, 'With-it time');
  entry.baselineUsd = parseNonNegativeNumber(flags.baselineUsd, 'Baseline USD');
  entry.withItUsd = parseNonNegativeNumber(flags.withItUsd, 'With-it USD');

  if (hasText(flags.evidence)) {
    const evidencePath = String(flags.evidence);
    const abs = resolve(io.cwd, evidencePath);
    const sha256 = await hashFile(abs);
    entry.evidence = { path: evidencePath, sha256 };
  }

  state.results.push(entry);
  await saveState(state, io.cwd);
  const gain = withIt - baseline;
  io.stdout.write(
    `Recorded result: baseline ${baseline}, with-it ${withIt}, gain ${gain}, used ${entry.used}.\n`,
  );
  return 0;
}

function parseUsed(value) {
  const used = String(value).trim().toLowerCase();
  if (used !== 'yes' && used !== 'no') {
    throw new Error('--used must be yes or no.');
  }
  return used;
}

async function cmdCheck(io) {
  const { state, edited } = await loadState(io.cwd);
  warnIfEdited(edited, io);
  const report = await evaluate(state, { cwd: io.cwd, edited });
  io.stdout.write(formatCheck(report));
  return report.code;
}

async function cmdExtend(flags, io) {
  if (!hasText(flags.reason)) {
    throw new Error('extend requires --reason so the extension is deliberate and visible.');
  }

  const { state, edited } = await loadState(io.cwd);
  warnIfEdited(edited, io);

  const limit = state.maxExtensions ?? 1;
  if (state.extensions.length >= limit) {
    throw new Error(`Budget extensions are limited to ${limit}. Further creep is refused.`);
  }

  const next = { ...criteriaOf(state) };
  let changed = false;

  if (hasText(flags.deadline)) {
    const deadline = parseDate(String(flags.deadline).trim());
    if (!deadline) throw new Error('Deadline must be YYYY-MM-DD.');
    next.deadline = deadline;
    changed = true;
  } else if (hasText(flags.days)) {
    const days = parseNonNegativeNumber(flags.days, 'Days');
    if (!days) throw new Error('Days must be greater than 0.');
    const base = next.deadline && next.deadline > todayISO() ? next.deadline : todayISO();
    next.deadline = addDays(base, days);
    changed = true;
  }

  if (hasText(flags.hours)) {
    const hours = parseNonNegativeNumber(flags.hours, 'Hours');
    if (!hours) throw new Error('Hours must be greater than 0.');
    next.maxHours = (next.maxHours ?? 0) + hours;
    changed = true;
  }

  if (hasText(flags.usd)) {
    const usd = parseNonNegativeNumber(flags.usd, 'USD');
    if (usd == null) throw new Error('USD must be a number >= 0.');
    next.maxUsd = (next.maxUsd ?? 0) + usd;
    changed = true;
  }

  if (!changed) {
    throw new Error('extend needs at least one of --days, --deadline, --hours, or --usd.');
  }

  const record = {
    at: new Date().toISOString(),
    reason: String(flags.reason).trim(),
    from: criteriaOf(state),
    to: next,
  };
  state.extensions.push(record);
  state.criteriaHistory.push({
    at: record.at,
    unauthorized: false,
    reason: record.reason,
    from: record.from,
    to: next,
  });
  state.criteria = next;
  state.authorizedHash = hashCriteria(next);
  await saveState(state, io.cwd);
  io.stdout.write(`Extended. Reason recorded: ${record.reason}\n`);
  return 0;
}

function warnIfEdited(edited, io) {
  if (!edited) return;
  io.stderr.write(
    'Warning: kill criteria were edited after init. Criteria are meant to be frozen. The change was recorded in criteriaHistory.\n',
  );
}
