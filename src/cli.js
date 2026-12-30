import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  addDays,
  createState,
  effectiveBudget,
  FILE_NAME,
  filePath,
  hashContract,
  hashFile,
  loadState,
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
import { assertDecisionConsistent, evaluate, formatCheck } from './verdict.js';

export const EXIT_ERROR = 4;

const HELP = `killswitch — decide early whether to keep or drop a project

Usage:
  killswitch init [flags]
  killswitch log <hours> [--usd N] [--note TEXT]
  killswitch result --baseline N --with-it N --baseline-time N --with-it-time N --used yes|no --note TEXT [options]
  killswitch result fail --note TEXT
  killswitch check
  killswitch extend --reason TEXT [--days N] [--hours N] [--usd N] [--deadline YYYY-MM-DD]
  killswitch help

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

check exit codes: 0 KEEP, 1 DROP, 2 TESTING, 3 INCONCLUSIVE, 4 error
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
    return EXIT_ERROR;
  } catch (err) {
    io.stderr.write(`${err.message || err}\n`);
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
  const answers = await collectInitAnswers(flags, io);
  const contract = normalizeContract(answers);
  const now = new Date().toISOString();
  const hash = hashContract(contract);
  const state = {
    version: 1,
    createdAt: now,
    contract,
    contractHash: hash,
    spend: [],
    results: [],
    extension: null,
    decision: null,
  };

  return withLock(io.cwd, async () => {
    try {
      await access(filePath(io.cwd));
      throw new Error(`${FILE_NAME} already exists. Criteria are frozen at init.`);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    await createState(state, io.cwd);
    io.stdout.write(`Wrote ${FILE_NAME} for ${contract.project}. Criteria frozen as of ${now}.\n`);
    io.stdout.write(`SHA-256: ${hash}\n`);
    io.stdout.write(`Question: ${contract.question}\n`);
    io.stdout.write(`Proof: ${contract.proof}\n`);
    io.stdout.write(`Test: ${contract.test}\n`);
    io.stdout.write(`Drop if: ${contract.dropIf}\n`);
    return 0;
  }, io.stderr);
}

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
  };

  const required = [
    'project', 'question', 'proof', 'test', 'metric', 'direction',
    'minGain', 'tooSmall', 'maxOverhead', 'aggregation', 'requireCost',
    'maxScore', 'dropIf', 'maxExtendHours', 'maxExtendUsd', 'maxExtendDays',
  ];
  const missingRequired = required.filter((key) => !hasText(needed[key]));
  const hasBudgetFlag = hasText(needed.deadline) || hasText(needed.maxHours);
  const interactive = Boolean(io.stdin.isTTY);

  if ((missingRequired.length > 0 || !hasBudgetFlag || !hasText(needed.maxUsd)) && !interactive) {
    const missing = [...missingRequired];
    if (!hasBudgetFlag) missing.push('deadline and/or max-hours');
    if (!hasText(needed.maxUsd)) missing.push('max-usd');
    throw new Error(`init needs flags when stdin is not a TTY. Missing: ${missing.join(', ')}.`);
  }

  if (!interactive) return needed;

  const rl = createInterface({ input: io.stdin, output: io.stdout });
  try {
    needed.project = await ask(rl, 'Project name', needed.project);
    needed.question = await ask(rl, 'One-sentence question being tested', needed.question);
    needed.proof = await ask(rl, 'The one result that would prove this is worth continuing', needed.proof);
    needed.test = await ask(rl, 'Cheapest test of that proof', needed.test);
    needed.metric = await ask(rl, 'Metric name', needed.metric);
    needed.direction = await ask(rl, 'Metric direction (higher or lower is better)', needed.direction);
    needed.minGain = await ask(rl, 'Minimum gain that counts (example: 15)', needed.minGain);
    needed.tooSmall = await ask(rl, 'Gain at or below this is too small (example: 5)', needed.tooSmall);
    needed.maxOverhead = await ask(rl, 'Maximum overhead ratio (example: 1.5)', needed.maxOverhead);
    needed.aggregation = await ask(rl, 'How the external time/cost numbers were aggregated', needed.aggregation);
    needed.requireCost = await ask(rl, 'Require a cost pair? (yes or no)', needed.requireCost);
    needed.minScore = await ask(rl, 'Minimum possible score (empty for 0)', needed.minScore, { optional: true });
    needed.maxScore = await ask(rl, 'Maximum possible score on the metric', needed.maxScore);
    needed.deadline = await ask(rl, 'Deadline (YYYY-MM-DD, empty to skip)', needed.deadline, { optional: true });
    needed.maxHours = await ask(rl, 'Max hours (empty to skip)', needed.maxHours, { optional: true });
    needed.maxUsd = await ask(rl, 'Max money budget (USD)', needed.maxUsd);
    needed.maxExtendHours = await ask(rl, 'Max extra hours the one follow-up may add', needed.maxExtendHours);
    needed.maxExtendUsd = await ask(rl, 'Max extra USD the one follow-up may add', needed.maxExtendUsd);
    needed.maxExtendDays = await ask(rl, 'Max extra days the one follow-up may add', needed.maxExtendDays);
    needed.dropIf = await ask(rl, 'Drop condition', needed.dropIf);
  } finally {
    rl.close();
  }
  return needed;
}

async function ask(rl, label, preset, { optional = false } = {}) {
  if (hasText(preset)) return String(preset);
  const answer = (await rl.question(`${label}: `)).trim();
  if (!answer && !optional) throw new Error(`${label} is required.`);
  return answer;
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
    deadline = parseDate(String(answers.deadline).trim());
    if (!deadline) throw new Error('Deadline must be YYYY-MM-DD.');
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
  const maxExtendDays = parseNonNegativeNumber(answers.maxExtendDays, 'Max extend days');
  if (maxExtendHours == null || maxExtendUsd == null || maxExtendDays == null) {
    throw new Error('Freeze the maximum extension hours, USD, and days at init.');
  }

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
  if (rest.length < 1) throw new Error('Usage: killswitch log <hours> [--usd N] [--note TEXT]');
  const minutes = parseHourMinutes(rest[0], 'Hours');
  if (minutes == null || minutes <= 0) throw new Error('Hours must be greater than 0.');
  const hours = fromMinutes(minutes);
  const cents = flags.usd === undefined ? 0 : parseUsdCents(flags.usd, 'USD');
  if (flags.usd === true) throw new Error('USD needs a numeric value.');
  const usd = fromCents(cents ?? 0);
  const note = flags.note && flags.note !== true ? String(flags.note) : '';

  return withLock(io.cwd, async () => {
    const { state } = await loadReady(io);
    await refuseIfTerminal(state, io);
    state.spend.push({
      at: new Date().toISOString(),
      hours,
      usd: usd ?? 0,
      note,
    });
    await saveState(state, io.cwd);
    io.stdout.write(`Logged ${hours}h` + (usd ? ` and $${usd}` : '') + '.\n');
    return 0;
  });
}

async function cmdResult(rest, flags, io) {
  const outcome = rest[0] === 'fail' ? 'fail' : 'scored';
  if (rest[0] && rest[0] !== 'fail') {
    throw new Error('Usage: killswitch result --baseline N --with-it N --used yes|no --note TEXT');
  }
  if (!hasText(flags.note)) throw new Error('result requires --note explaining the outcome.');

  return withLock(io.cwd, async () => {
    const { state } = await loadReady(io);
    await refuseIfTerminal(state, io);
    await refuseIfFollowUpBlocked(state, io);

    const spent = totals(state.spend);
    const entry = {
      at: new Date().toISOString(),
      outcome,
      note: String(flags.note).trim(),
      spendHours: spent.hours,
      spendUsd: spent.usd,
      aggregationReceipt: state.contract.aggregationReceipt,
    };

    if (outcome === 'fail') {
      state.results.push(entry);
      await persistDecision(state, io);
      await saveState(state, io.cwd);
      io.stdout.write('Recorded result: fail.\n');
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
    if (baselineTimeUnits <= 0) {
      throw new Error('Baseline time must be greater than 0 so the overhead ratio is defined.');
    }
    if (withItTimeUnits < 0) throw new Error('With-it time must be a number >= 0.');
    const baselineTime = fromScaled(baselineTimeUnits);
    const withItTime = fromScaled(withItTimeUnits);

    const baselineUsd = flags.baselineUsd === undefined ? null : fromCents(parseUsdCents(flags.baselineUsd, 'Baseline USD'));
    const withItUsd = flags.withItUsd === undefined ? null : fromCents(parseUsdCents(flags.withItUsd, 'With-it USD'));
    if ((baselineUsd == null) !== (withItUsd == null)) {
      throw new Error('Cost measurements must be a complete --baseline-usd and --with-it-usd pair.');
    }
    if (contract.requireCost && (baselineUsd == null || withItUsd == null)) {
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

    if (flags.evidence !== undefined) {
      if (!hasText(flags.evidence)) {
        throw new Error('--evidence needs a file path.');
      }
      const evidencePath = String(flags.evidence);
      entry.evidence = { path: evidencePath, sha256: await hashFile(resolve(io.cwd, evidencePath)) };
    }

    state.results.push(entry);
    await persistDecision(state, io);
    await saveState(state, io.cwd);
    const gainUnits = contract.direction === 'lower' ? baselineUnits - withItUnits : withItUnits - baselineUnits;
    io.stdout.write(`Recorded result: baseline ${baseline}, with-it ${withIt}, gain ${fromScaled(gainUnits)}, used ${entry.used}.\n`);
    return 0;
  });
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
    if ((report.verdict === 'KEEP' || report.verdict === 'DROP') && !state.decision) {
      state.decision = {
        verdict: report.verdict,
        at: new Date().toISOString(),
        reason: report.reason,
      };
      await saveState(state, io.cwd);
    }
    io.stdout.write(formatCheck(report));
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
    const extra = { hours: 0, usd: 0, days: 0, deadline: contract.deadline };

    if (hasText(flags.deadline)) {
      const deadline = parseDate(String(flags.deadline).trim());
      if (!deadline) throw new Error('Deadline must be YYYY-MM-DD.');
      extra.deadline = deadline;
    } else if (hasText(flags.days)) {
      const days = parseNonNegativeNumber(flags.days, 'Days');
      if (!days) throw new Error('Days must be greater than 0.');
      extra.days = days;
      const base = contract.deadline && contract.deadline > todayISO() ? contract.deadline : todayISO();
      extra.deadline = addDays(base, days);
    }

    if (hasText(flags.hours)) {
      extra.hours = fromMinutes(parseHourMinutes(flags.hours, 'Hours'));
      if (!extra.hours) throw new Error('Hours must be greater than 0.');
    }
    if (hasText(flags.usd)) {
      extra.usd = fromCents(parseUsdCents(flags.usd, 'USD'));
    }

    if (!extra.hours && !extra.usd && extra.deadline === contract.deadline) {
      throw new Error('extend needs at least one of --days, --deadline, --hours, or --usd.');
    }
    if (extra.hours > contract.maxExtendHours) {
      throw new Error(`Extension hours cannot exceed the frozen max of ${contract.maxExtendHours}.`);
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
    first.frozenReason = report.reason;
    state.extension = {
      at: new Date().toISOString(),
      reason: String(flags.reason).trim(),
      hours: extra.hours,
      usd: extra.usd,
      days: extra.days,
      deadline: extra.deadline,
    };
    await saveState(state, io.cwd);
    const budget = effectiveBudget(state);
    io.stdout.write(`Extended. Reason recorded: ${state.extension.reason}\n`);
    io.stdout.write(`Budget now: hours ${budget.maxHours ?? 'none'}, USD ${budget.maxUsd ?? 'none'}, deadline ${budget.deadline ?? 'none'}.\n`);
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

async function refuseIfTerminal(state, io) {
  if (state.decision?.verdict === 'KEEP' || state.decision?.verdict === 'DROP') {
    throw new Error(`${state.decision.verdict} is final. Further results, spend, or extensions are refused.`);
  }
  const report = await evaluate(state, { cwd: io.cwd });
  if (report.verdict === 'KEEP' || report.verdict === 'DROP') {
    throw new Error(`${report.verdict} is final. Further results, spend, or extensions are refused.`);
  }
}

async function refuseIfFollowUpBlocked(state, io) {
  if (state.results.length >= 2) {
    throw new Error('The follow-up limit is exhausted. No further trial may be recorded.');
  }
  if (state.results.length === 0) return;
  const report = await evaluate(state, { cwd: io.cwd });
  if (report.verdict === 'INCONCLUSIVE' && !state.extension) {
    throw new Error('INCONCLUSIVE allows one follow-up only after killswitch extend.');
  }
}

async function persistDecision(state, io) {
  const report = await evaluate(state, { cwd: io.cwd });
  if (report.verdict === 'DROP') {
    state.decision = {
      verdict: report.verdict,
      at: new Date().toISOString(),
      reason: report.reason,
    };
  }
}
