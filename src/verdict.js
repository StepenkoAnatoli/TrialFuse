import { resolve } from 'node:path';
import {
  centsFromStored,
  daysBetween,
  DECIMAL_PLACES,
  effectiveBudget,
  formatMinutes,
  fromCents,
  fromMinutes,
  fromScaled,
  hashFile,
  minutesFromStored,
  scaledFromStored,
  todayISO,
  totals,
} from './store.js';

const SCALE = 10 ** DECIMAL_PLACES;

// zone: hours from UTC, to ask what the day was somewhere else.
function decisionDay(state, now, zone = null) {
  if (zone != null) return new Date(now.getTime() + zone * 3_600_000).toISOString().slice(0, 10);
  return state.version === 2 ? now.toISOString().slice(0, 10) : todayISO(now);
}

export function budgetSummary(state, now = new Date()) {
  const spent = totals(state.spend);
  const budget = effectiveBudget(state);
  const parts = [];

  if (budget.maxHours != null) {
    const maxMinutes = minutesFromStored(budget.maxHours, 'maxHours');
    const pct = maxMinutes === 0 ? (spent.minutes > 0 ? 100 : 0) : Math.round((spent.minutes / maxMinutes) * 100);
    parts.push(`${pct}% of hours`);
  } else if (spent.minutes > 0) {
    parts.push(spent.minutes % 3 === 0 ? `${formatMinutes(spent.minutes)} hours logged` : `${formatMinutes(spent.minutes)} logged`);
  }

  if (budget.deadline) {
    const left = daysBetween(decisionDay(state, now), budget.deadline);
    if (left > 1) parts.push(`${left} days left`);
    else if (left === 1) parts.push('1 day left');
    else if (left === 0) parts.push('deadline is today');
    else parts.push(`deadline passed ${Math.abs(left)} day${Math.abs(left) === 1 ? '' : 's'} ago`);
  }

  if (budget.maxUsd != null) {
    const maxCents = centsFromStored(budget.maxUsd, 'maxUsd');
    const pct = maxCents === 0 ? (spent.cents > 0 ? 100 : 0) : Math.round((spent.cents / maxCents) * 100);
    parts.push(`${pct}% of money`);
  } else if (spent.cents > 0) {
    parts.push(`$${formatNumber(spent.usd)} spent`);
  }

  return parts.join(', ') || 'no budget logged yet';
}

export function budgetGrowth(state) {
  const original = state.contract;
  const current = effectiveBudget(state);
  const parts = [];
  if (original.maxHours != null || current.maxHours != null) {
    parts.push(growthPart('hours', minutesFromStored(original.maxHours ?? 0, 'maxHours'), minutesFromStored(current.maxHours ?? 0, 'maxHours'), '', formatMinutes));
  }
  if (original.maxUsd != null || current.maxUsd != null) {
    parts.push(growthPart('money', original.maxUsd, current.maxUsd, '$'));
  }
  if (original.deadline || current.deadline) {
    if (original.deadline === current.deadline) {
      parts.push(`deadline ${current.deadline ?? 'none'} (unchanged)`);
    } else {
      parts.push(`deadline ${original.deadline ?? 'none'} → ${current.deadline ?? 'none'}`);
    }
  }
  return `${parts.join(', ') || 'no budget set'}${state.extension ? ' (1 extension)' : ''}`;
}

function growthPart(label, from, to, prefix, format = formatNumber) {
  const a = from ?? 0;
  const b = to ?? 0;
  if (a === b) return `${label} ${prefix}${format(a)} (unchanged)`;
  const delta = b - a;
  const sign = delta > 0 ? '+' : '';
  return `${label} ${prefix}${format(a)} → ${prefix}${format(b)} (${sign}${prefix}${format(delta)})`;
}

export function gainOf(result, contract) {
  if (result.baseline == null || result.withIt == null) return null;
  const baseline = scaledFromStored(result.baseline, 'baseline');
  const withIt = scaledFromStored(result.withIt, 'withIt');
  return contract.direction === 'lower' ? baseline - withIt : withIt - baseline;
}

export function overheadOf(result) {
  const time = ratio(result.withItTime, result.baselineTime);
  const hasCost = result.baselineUsd != null && result.withItUsd != null;
  const cost = hasCost ? ratio(result.withItUsd, result.baselineUsd) : null;
  if (time == null) return cost;
  if (cost == null) return time;
  return Math.max(time, cost);
}

function ratio(withIt, baseline) {
  if (baseline == null || withIt == null) return null;
  if (baseline === 0) return withIt === 0 ? null : Infinity;
  return withIt / baseline;
}

function ratioVsMax(withItUnits, baselineUnits, maxUnits) {
  if (baselineUnits === 0) return withItUnits === 0 ? 'lte' : 'gt';
  const left = BigInt(withItUnits) * BigInt(SCALE);
  const right = BigInt(baselineUnits) * BigInt(maxUnits);
  if (left > right) return 'gt';
  if (left === right) return 'eq';
  return 'lt';
}

export function overheadFlags(result, contract) {
  const maxUnits = scaledFromStored(contract.maxOverhead, 'maxOverhead');
  const time = ratioVsMax(
    scaledFromStored(result.withItTime, 'withItTime'),
    scaledFromStored(result.baselineTime, 'baselineTime'),
    maxUnits,
  );
  let worst = time;
  if (result.baselineUsd != null && result.withItUsd != null) {
    const cost = ratioVsMax(
      centsFromStored(result.withItUsd, 'withItUsd'),
      centsFromStored(result.baselineUsd, 'baselineUsd'),
      maxUnits,
    );
    if (cost === 'gt' || (cost === 'eq' && worst !== 'gt')) worst = cost;
  }
  return {
    lteMax: worst !== 'gt',
    gtMax: worst === 'gt',
    display: overheadOf(result),
  };
}

export function classifyScore(gainUnits, overhead, contract) {
  if (gainUnits == null || overhead == null) return 'INCONCLUSIVE';
  const minGain = scaledFromStored(contract.minGain, 'minGain');
  const tooSmall = scaledFromStored(contract.tooSmallGain, 'tooSmallGain');
  if (gainUnits >= minGain && overhead.lteMax) return 'KEEP';
  if (gainUnits <= tooSmall && overhead.gtMax) return 'DROP';
  return 'INCONCLUSIVE';
}

export function budgetOverrun(state, now = new Date(), spend = totals(state.spend), zone = null) {
  const budget = effectiveBudget(state);
  const minutes = spend.minutes ?? minutesFromStored(spend.hours ?? 0, 'hours');
  const cents = spend.cents ?? centsFromStored(spend.usd ?? 0, 'usd');
  const over = [];
  if (budget.deadline && decisionDay(state, now, zone) > budget.deadline) {
    over.push(`deadline ${budget.deadline} passed`);
  }
  if (budget.maxHours != null && minutes > minutesFromStored(budget.maxHours, 'maxHours')) {
    over.push(`hours budget exceeded (${formatMinutes(minutes)}/${formatMinutes(minutesFromStored(budget.maxHours, 'maxHours'))})`);
  }
  if (budget.maxUsd != null && cents > centsFromStored(budget.maxUsd, 'maxUsd')) {
    over.push(`money budget exceeded ($${formatNumber(fromCents(cents))}/$${formatNumber(budget.maxUsd)})`);
  }
  return over;
}

export async function evidenceStatus(result, cwd = process.cwd()) {
  if (!result?.evidence) return { ok: true };
  const path = resolve(cwd, result.evidence.path);
  try {
    const current = await hashFile(path);
    if (current !== result.evidence.sha256) {
      return { ok: false, warning: `Evidence file changed: ${result.evidence.path}` };
    }
    return { ok: true };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { ok: false, warning: `Evidence file deleted: ${result.evidence.path}` };
    }
    return { ok: false, warning: `Evidence file unreadable: ${result.evidence.path}` };
  }
}

export function ceilingWarning(result, contract) {
  if (result?.baseline == null) return null;
  const baseline = scaledFromStored(result.baseline, 'baseline');
  const headroom = contract.direction === 'lower'
    ? baseline - scaledFromStored(contract.minScore, 'minScore')
    : scaledFromStored(contract.maxScore, 'maxScore') - baseline;
  if (headroom < scaledFromStored(contract.minGain, 'minGain')) return 'test too easy to show a gain';
  return null;
}

async function trialVerdict(result, state, { cwd, zone, evidenceAs }) {
  const contract = state.contract;
  if (result.outcome === 'fail') {
    return { verdict: 'DROP', reason: `Drop condition hit: ${contract.dropIf}.` };
  }
  if (result.used === 'no') {
    return { verdict: 'INCONCLUSIVE', reason: 'Failed adoption test: the thing was not used.' };
  }

  const evidence = !result.evidence ? { ok: true }
    : evidenceAs ? { ok: evidenceAs === 'ok' } : await evidenceStatus(result, cwd);
  const gain = gainOf(result, contract);
  const overhead = overheadFlags(result, contract);
  let verdict = classifyScore(gain, overhead, contract);
  if (!evidence.ok && verdict === 'KEEP') verdict = 'INCONCLUSIVE';

  if (verdict === 'KEEP') {
    const atResult = budgetOverrun(state, new Date(result.at), {
      hours: result.spendHours,
      usd: result.spendUsd,
      minutes: minutesFromStored(result.spendHours, 'spendHours'),
      cents: centsFromStored(result.spendUsd, 'spendUsd'),
    }, zone);
    if (atResult.length > 0) {
      return {
        verdict: 'DROP',
        reason: `Proof was recorded after the budget was exceeded. ${atResult.join('; ')}.`,
        gain,
        overhead,
        evidence,
      };
    }
    return {
      verdict: 'KEEP',
      reason: `Gain ${formatGain(fromScaled(gain))} ${contract.metric} >= ${contract.minGain} and overhead ${formatOverhead(overhead.display)} <= ${contract.maxOverhead}x.`,
      gain,
      overhead,
      evidence,
    };
  }

  if (verdict === 'DROP') {
    return {
      verdict: 'DROP',
      reason: `Gain ${formatGain(fromScaled(gain))} ${contract.metric} <= ${contract.tooSmallGain} and overhead ${formatOverhead(overhead.display)} > ${contract.maxOverhead}x.`,
      gain,
      overhead,
      evidence,
    };
  }

  const why = !evidence.ok
    ? 'Evidence is missing or changed, so KEEP cannot be proved.'
    : `Gain ${formatGain(fromScaled(gain))} ${contract.metric}, overhead ${formatOverhead(overhead.display)}. In between KEEP and DROP.`;
  return { verdict: 'INCONCLUSIVE', reason: why, gain, overhead, evidence };
}

export async function evaluate(state, { now = new Date(), cwd = process.cwd(), ignoreDecision = false, allowAtCap = false, zone = null, evidenceAs = null } = {}) {
  if (state.version === 2) return evaluateV2(state, { now, cwd, ignoreDecision, allowAtCap });
  const contract = state.contract;
  const warnings = [];
  const budget = budgetSummary(state, now);
  const growth = budgetGrowth(state);

  const latest = state.results.at(-1) ?? null;
  if (latest?.evidence) {
    const evidence = await evidenceStatus(latest, cwd);
    if (!evidence.ok) warnings.push(evidence.warning);
  }

  if (!ignoreDecision && (state.decision?.verdict === 'KEEP' || state.decision?.verdict === 'DROP')) {
    return finish(state.decision.verdict, state.decision.verdict === 'KEEP' ? 0 : 1, state.decision.reason, {
      budget, growth, warnings, contract,
    });
  }

  const ceiling = ceilingWarning(latest, contract);
  if (ceiling) warnings.push(ceiling);
  if (latest?.aggregationReceipt) {
    warnings.push(`Aggregation receipt: ${latest.aggregationReceipt}`);
  }

  const over = budgetOverrun(state, now, undefined, zone);
  const trials = state.results.length;

  if (trials === 0) {
    if (over.length > 0) {
      return terminal('DROP', `Forced drop: ${over.join('; ')} without the proof met.`, {
        budget, growth, warnings, contract,
      });
    }
    return finish('TESTING', 2, 'No result yet. Still within budget.', {
      budget, growth, warnings, contract,
    });
  }

  const current = latest.frozenVerdict
    ? { verdict: latest.frozenVerdict, reason: latest.frozenReason }
    : await trialVerdict(latest, state, { cwd, zone, evidenceAs });

  if (trials >= 2) {
    if (current.verdict === 'KEEP') {
      return terminal('KEEP', current.reason, { budget, growth, warnings, contract });
    }
    if (current.verdict === 'DROP' && latest.outcome === 'fail') {
      return terminal('DROP', current.reason, { budget, growth, warnings, contract });
    }
    return terminal(
      'DROP',
      `Second unsuccessful trial. ${current.reason} Follow-up is exhausted.`,
      { budget, growth, warnings, contract },
    );
  }

  if (current.verdict === 'KEEP' || current.verdict === 'DROP') {
    return terminal(current.verdict, current.reason, { budget, growth, warnings, contract });
  }

  if (over.length > 0) {
    return terminal('DROP', `Forced drop: ${over.join('; ')} without the proof met.`, {
      budget, growth, warnings, contract,
    });
  }

  const follow = state.extension
    ? ' Follow-up budget is in use.'
    : ' One finite follow-up is allowed via trialfuse extend.';
  return finish('INCONCLUSIVE', 3, `${current.reason}${follow}`, {
    budget, growth, warnings, contract,
  });
}

export async function assertDecisionConsistent(state, cwd = process.cwd()) {
  if (state.version === 2) {
    for (const [i, r] of state.results.entries()) {
      const trial = classifyV2Trial(r, state, i);
      if (trial.validity !== r.observedValidity || trial.reason !== r.observedReason || trial.verdict !== r.observedVerdict) {
        throw new Error('trialfuse.json trial classification is not re-derivable from the records.');
      }
    }
    if (state.results.length === 2 && classifyV2Trial(state.results[0], state, 0).verdict !== 'INCONCLUSIVE') {
      throw new Error('trialfuse.json has a second result after a decisive first trial.');
    }
    if (state.extension) {
      const first = classifyV2Trial(state.results[0], state, 0);
      if (first.verdict !== 'INCONCLUSIVE' || state.results[0].frozenReason !== first.reason) {
        throw new Error('trialfuse.json extended a decisive or altered first trial.');
      }
    }
  }
  if (!state.decision) return;
  const { decision } = state;
  const derived = await evaluate(state, { cwd, ignoreDecision: true, ...(state.version === 2 ? { now: new Date(decision.at) } : {}) });
  if (state.version === 1 && derived.verdict !== decision.verdict && Date.parse(decision.at) <= Date.now()) {
    // A v1 day is the local day of whoever recorded it, and its evidence was checked
    // then. Neither a trip nor a later change of the file undoes the decision, but
    // on this path the saved reason has to match as well.
    for (const zone of [null, -12, 0, 14]) {
      for (const evidenceAs of ['ok', 'changed']) {
        const then = await evaluate(state, { cwd, ignoreDecision: true, now: new Date(decision.at), zone, evidenceAs });
        if (then.verdict === decision.verdict && then.reason === decision.reason) return;
      }
    }
  }
  if (derived.verdict !== state.decision.verdict || (state.version === 2 && derived.reason !== state.decision.reason)) {
    throw new Error(`${'trialfuse.json'} cached decision is not re-derivable from the records.`);
  }
}

function terminal(verdict, reason, extra) {
  return finish(verdict, verdict === 'KEEP' ? 0 : 1, reason, extra);
}

function finish(verdict, code, reason, extra) {
  return { verdict, code, reason, ...extra };
}

// Presentation only. The legacy reason strings remain the inputs to
// assertDecisionConsistent and are never rewritten in historical state.
export function decisionDisplay(report, state) {
  let reason = report.reason;
  let trialReason = report.trial?.reason ?? null;
  const comparisons = [];
  const result = state?.results.at(-1);
  if (result?.outcome !== 'scored' || result.used !== 'yes' ||
      (state.version === 2 && report.trial?.validity !== 'VALID')) {
    return { reason, trialReason, comparisons };
  }
  const c = state.contract;
  const max = scaledFromStored(c.maxOverhead, 'maxOverhead');
  const overhead = state.version === 2 ? overheadFlagsV2(result, c) : overheadFlags(result, c);
  const guardrails = overhead.lteMax ? 'met' : 'exceeded';
  const gain = fromScaled(gainOf(result, c));
  const exactGain = `${gain > 0 ? '+' : ''}${gain}`;
  const relation = { gt: '>', eq: '=', lt: '<', lte: '<=' };

  function compare(label, before, after, absolute, units, prefix = '') {
    const base = units(before, `${label} baseline`);
    const value = units(after, `${label} with-it`);
    const cap = absolute == null ? null : units(absolute, `${label} absolute cap`);
    if (base === 0) {
      if (cap != null) {
        comparisons.push(`${label} ratio: not applicable (zero baseline; absolute cap applies).`);
      } else {
        comparisons.push(`${label} ratio: undefined (${prefix}${after} / ${prefix}${before}); ${value === 0 ? 'no increase (met)' : 'positive increase (exceeded); treated as infinite overhead'}.`);
      }
    } else {
      const rel = ratioVsMax(value, base, max);
      comparisons.push(`${label} ratio: ${prefix}${after} / ${prefix}${before} ${relation[rel]} ${c.maxOverhead}x (${rel === 'gt' ? 'exceeded' : 'met'}).`);
    }
    if (cap != null) {
      const rel = value > cap ? '>' : value === cap ? '=' : '<';
      comparisons.push(`${label} absolute: ${prefix}${after} ${rel} ${prefix}${absolute} (${value > cap ? 'exceeded' : 'met'}).`);
    }
  }

  compare('Time', result.baselineTime, result.withItTime, state.version === 2 ? c.maxTrialTime : null, scaledFromStored);
  if (result.baselineUsd != null && result.withItUsd != null) {
    compare('Cost', result.baselineUsd, result.withItUsd, state.version === 2 ? c.maxTrialUsd : null, centsFromStored, '$');
  }
  if (state.version === 2) {
    // The report's trial reason is still the original verified string. Only
    // replace a scored VALID reason in the displayed copy.
    trialReason = `Gain ${exactGain} ${c.metric}; guardrails ${guardrails} (DROP mode: ${c.dropMode}); eligible exposure ${result.completed}/${result.assigned}.`;
    if (reason === report.trial.reason) reason = trialReason;
  } else {
    // Match complete historical generated score phrases, including their
    // known wrappers; don't edit arbitrary owner-supplied text.
    const oldGain = `Gain ${formatGain(gain)} ${c.metric}`;
    const newGain = `Gain ${exactGain} ${c.metric}`;
    const oldOver = formatOverhead(overhead.display);
    const variants = [
      [`${oldGain} >= ${c.minGain} and overhead ${oldOver} <= ${c.maxOverhead}x.`,
       `${newGain} >= ${c.minGain}; guardrails met.`],
      [`${oldGain} <= ${c.tooSmallGain} and overhead ${oldOver} > ${c.maxOverhead}x.`,
       `${newGain} <= ${c.tooSmallGain}; guardrails exceeded.`],
      [`${oldGain}, overhead ${oldOver}. In between KEEP and DROP.`,
       `${newGain}; guardrails ${guardrails}. In between KEEP and DROP.`],
    ];
    for (const [oldText, newText] of variants) {
      for (const [prefix, suffix] of [
        ['', ''],
        ['', ' One finite follow-up is allowed via trialfuse extend.'],
        ['', ' Follow-up budget is in use.'],
        ['Second unsuccessful trial. ', ' Follow-up is exhausted.'],
      ]) {
        if (reason === prefix + oldText + suffix) reason = prefix + newText + suffix;
      }
    }
  }
  return { reason, trialReason, comparisons };
}

export function formatCheck(report, state) {
  const display = decisionDisplay(report, state);
  // The stored reason keeps its old words; the screen must not offer what extend refuses.
  if (state.version === 1 && v1FollowUp(state.contract) === 'none') {
    display.reason = display.reason.replace(/ One finite follow-up is allowed via trialfuse extend\.$/,
      ' No follow-up is possible, because the frozen extension adds nothing.');
  }
  const lines = [`Question: ${report.contract.question}`, report.verdict, display.reason];
  lines.push(`Budget: ${report.budget}`);
  lines.push(`Budget growth: ${report.growth}`);
  if (report.trial) lines.push(`Trial: ${report.trial.validity}; ${display.trialReason}`);
  lines.push(...display.comparisons);
  if (state.results.length === 2) {
    const [first] = state.results;
    lines.push(`First trial: ${first.observedValidity === 'INVALID' ? 'INVALID' : first.outcome === 'scored' ? `gain ${fromScaled(gainOf(first, state.contract))}` : first.outcome}; this verdict comes from ${state.extension ? 'the follow-up' : 'a later hard stop'}.`);
  }
  const borderline = keepLineNote(report, state);
  if (borderline) lines.push(borderline);
  const parent = state.contract.parent;
  if (parent) lines.push(`Reopened after ${parent.verdict}: ${parent.reopenReason}`);
  for (const warning of report.warnings) lines.push(`Warning: ${warning}`);
  return `${lines.map(oneLine).join('\n')}\n`;
}

// Two scorers of the same finding often differ by a step, so a KEEP that holds
// only at this exact gain says so. Text only: it is not part of the verdict, the
// saved reason or the receipt.
export function keepLineNote(report, state) {
  const result = state.results.at(-1);
  if (report.verdict !== 'KEEP' || result?.outcome !== 'scored') return null;
  if (gainOf(result, state.contract) !== scaledFromStored(state.contract.minGain, 'minGain')) return null;
  return `Borderline: a gain of ${state.contract.minGain} is exactly the minimum for KEEP. Any smaller gain would not be KEEP, so have someone else score it too before relying on it.`;
}

// A v1 extend has to change something. Without a deadline it can always set one for
// today, which adds 0 days.
function v1FollowUp(c) {
  if (c.maxExtendDays > 0 || c.maxExtendUsd > 0 || (c.maxHours != null && c.maxExtendHours > 0)) return 'room';
  return c.deadline ? 'none' : 'today';
}

// What the frozen numbers will do, in words, for init. The rules themselves are in
// classifyScore and classifyV2Trial; keep this text in step with them.
export function explainContract({ version, contract: c }) {
  const v2 = version === 2;
  const lower = c.direction === 'lower';
  const min = scaledFromStored(c.minScore, 'minScore');
  const max = scaledFromStored(c.maxScore, 'maxScore');
  const minGain = scaledFromStored(c.minGain, 'minGain');
  const small = `a gain of ${c.tooSmallGain} or less`;
  const drop = {
    both: `${small} together with overhead above the limit. A small gain alone is not enough.`,
    gain: `${small}, whatever the overhead.`,
    overhead: 'overhead above the limit, whatever the gain.',
    either: `${small}, or overhead above the limit.`,
  }[v2 ? c.dropMode : 'both'];
  const other = v2
    ? (c.followUp === 'none' ? 'PARK.' : 'one follow-up if eligible, when the budget or its frozen extension has room and extend is run before a limit is passed. Otherwise PARK.')
    : {
      room: 'one follow-up. It is DROP if that is not KEEP, or if the budget is exceeded first.',
      today: 'one follow-up, only by running extend --deadline with that day\'s date and finishing the same day. It is DROP if that is not KEEP, or if the budget is exceeded first.',
      none: 'no follow-up, because the frozen extension adds nothing. It is DROP once the budget is exceeded.',
    }[v1FollowUp(c)];
  let limit = `${c.requireCost || c.maxTrialUsd != null ? 'time and cost' : 'time (and cost, if recorded)'} at most ${c.maxOverhead}x the baseline`;
  if (c.maxTrialTime != null) limit += `; time also at most ${c.maxTrialTime}, the only time limit if the baseline time is 0`;
  if (c.maxTrialUsd != null) limit += `; cost also at most $${c.maxTrialUsd}, the only cost limit if the baseline cost is $0`;
  const lines = [
    'What a scored trial will take:',
    `  KEEP: a gain of ${c.minGain} or more${lower ? ' (the score going down)' : ''}, with overhead within the limit.`,
    `  DROP: ${drop} The drop condition above also means DROP${v2 ? ', with an evidence file that shows it' : ''}.`,
    `  Anything else: ${other}`,
    `  Overhead limit: ${limit}.`,
    v2 ? `  A score counts only if recorded as valid, after a passed calibration, with the thing used, at least ${c.minExposure} completed${c.requireEvidence ? ', evidence attached' : ''} and the budget not exceeded.`
      : '  A score counts only with the thing used and the budget not exceeded. If you attach an evidence file, KEEP also needs it unchanged when check saves the decision.',
  ];
  // Only v1 can freeze a gain that doesn't fit the scale; v2 refuses it.
  if (minGain > max - min) {
    lines.push(`Warning: KEEP can't be reached. A gain of ${c.minGain} doesn't fit scores from ${c.minScore} to ${c.maxScore}, so this contract can only end as DROP. Nothing is logged yet: to change the numbers, remove trialfuse.json and run init again.`);
    return lines;
  }
  const bound = lower ? min + minGain : max - minGain;
  const exact = bound === (lower ? max : min);
  lines.push(`  Baseline score: ${exact ? 'exactly' : lower ? 'at least' : 'at most'} ${fromScaled(bound)}. ${lower ? 'Below' : 'Above'} that there is no room for the gain, ${v2 ? 'and the score does not count' : 'so KEEP is out of reach'}.`);
  return lines;
}

// Stored text is printed on one line without control characters, so that a note
// cannot look like a verdict.
export function oneLine(text) {
  return String(text).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, (c) => (
    c === '\n' ? '\\n' : `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`));
}

function formatNumber(n) {
  if (!Number.isFinite(n)) return String(n);
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

function formatGain(n) {
  if (n == null) return 'unknown';
  const rounded = Math.round(n * 100) / 100;
  return `${rounded > 0 ? '+' : ''}${rounded}`;
}

function formatOverhead(n) {
  if (n == null) return 'unknown';
  if (!Number.isFinite(n)) return 'infinite';
  return `${Math.round(n * 100) / 100}x`;
}

// V2 evaluation uses the observation fixed at result-recording time. A later
// audit of a missing evidence file is visible but cannot rewrite the decision.
export function isTerminal(verdict) {
  return ['KEEP', 'DROP', 'PARK'].includes(verdict);
}

export function classifyV2Trial(result, state, index) {
  const c = state.contract;
  const invalid = reason => ({ verdict: 'INCONCLUSIVE', validity: 'INVALID', reason });
  if (result.validityClaim === 'invalid' || result.outcome === 'invalid') return invalid(result.validityReason);
  if ((c.requireEvidence || result.evidence || result.outcome === 'fail') && !result.evidenceVerified) {
    return invalid('Required or supplied evidence was not verified at recording.');
  }
  if (result.outcome === 'fail') {
    return { verdict: 'DROP', validity: 'VALID', reason: `Verified hard stop (owner attestation): ${c.dropIf}. ${result.note}` };
  }
  if (!result.calibrationVerified) return invalid('No verified calibration for this attempt.');
  if (result.used !== 'yes') return invalid('Tool not used; efficacy not tested. Adoption can be a separately frozen hard stop.');
  if (result.completed < c.minExposure) {
    return invalid(`Insufficient eligible exposure: ${result.completed}/${result.assigned} completed; minimum ${c.minExposure}.`);
  }
  if (ceilingWarning(result, c)) return invalid('Test lacks headroom for frozen minimum gain.');
  const spent = { minutes: minutesFromStored(result.spendHours, 'trial hours'), cents: centsFromStored(result.spendUsd, 'trial USD') };
  const atTrial = index === 0 ? { ...state, extension: null } : state;
  const over = budgetOverrun(atTrial, new Date(result.at), spent);
  if (over.length) return invalid(`Late evidence: ${over.join('; ')}.`);
  const gain = gainOf(result, c);
  const overhead = overheadFlagsV2(result, c);
  const small = gain <= scaledFromStored(c.tooSmallGain, 'too-small gain');
  const overGuardrail = overhead.gtMax;
  const negative = { both: small && overGuardrail, gain: small, overhead: overGuardrail, either: small || overGuardrail }[c.dropMode];
  const verdict = gain >= scaledFromStored(c.minGain, 'min gain') && overhead.lteMax ? 'KEEP' : negative ? 'DROP' : 'INCONCLUSIVE';
  return {
    verdict, validity: 'VALID',
    reason: `Gain ${fromScaled(gain) > 0 ? '+' : ''}${fromScaled(gain)} ${c.metric}; measured overhead ${formatOverhead(overhead.display)}; guardrails ${overhead.lteMax ? 'met' : 'exceeded'} (DROP mode: ${c.dropMode}); eligible exposure ${result.completed}/${result.assigned}.`,
  };
}

// At a monetary budget of zero, free work is still allowed. Days are inclusive.
// At an exact positive cap a result already completed may be recorded before
// check closes the contract; new discretionary work is not authorized.
export function exhaustedCaps(state) {
  const budget = effectiveBudget(state);
  const spent = totals(state.spend);
  const hits = [];
  if (budget.maxHours != null && spent.minutes === minutesFromStored(budget.maxHours, 'hours')) hits.push('hours');
  if (budget.maxUsd > 0 && spent.cents === centsFromStored(budget.maxUsd, 'USD')) hits.push('money');
  return hits;
}

function followUpAvailable(state) {
  if (state.results.length !== 1 || state.extension || state.contract.followUp === 'none') return false;
  const hits = exhaustedCaps(state);
  return (!hits.includes('hours') || state.contract.maxExtendHours > 0) &&
         (!hits.includes('money') || state.contract.maxExtendUsd > 0);
}

async function evaluateV2(state, { now, cwd, ignoreDecision, allowAtCap }) {
  const contract = state.contract;
  const warnings = [];
  const extra = { budget: budgetSummary(state, now), growth: budgetGrowth(state), warnings, contract };
  for (const r of [...state.calibrations, ...state.results, ...state.audits]) {
    if (!r.evidence) continue;
    const e = await evidenceStatus(r, cwd);
    if (!e.ok) {
      extra.evidenceIssue = true;
      warnings.push(`${e.warning} (historical receipt preserved; review before relying on it).`);
    }
  }
  for (const a of state.audits) warnings.push(`Audit ${a.at}: ${a.note}`);
  const latest = state.results.at(-1);
  const trial = latest ? classifyV2Trial(latest, state, state.results.length - 1) : null;
  if (trial) extra.trial = trial;
  const action = (verdict, reason) => finish(verdict, { KEEP: 0, DROP: 1, TESTING: 2, INCONCLUSIVE: 3, PARK: 5 }[verdict], reason, extra);
  if (!ignoreDecision && state.decision) return action(state.decision.verdict, state.decision.reason);
  if (trial && (trial.verdict === 'KEEP' || trial.verdict === 'DROP')) return action(trial.verdict, trial.reason);
  if (state.park) return action('PARK', `Owner parked: ${state.park.reason}`);
  const over = budgetOverrun(state, now);
  const exhausted = exhaustedCaps(state);
  if (over.length) return action('PARK', `Budget exhausted without decisive valid proof: ${over.join('; ')}.`);
  if (state.results.length === 2) return action('PARK', 'Follow-up exhausted without decisive valid proof.');
  if (state.results.length === 1) {
    if (state.extension) {
      if (exhausted.length && !allowAtCap) return action('PARK', `Follow-up budget exhausted: ${exhausted.join(', ')}.`);
      return action('INCONCLUSIVE', 'One approved follow-up: complete calibration and record its result within budget.');
    }
    if (followUpAvailable(state)) return action('INCONCLUSIVE', 'One bounded follow-up is available if the frozen eligibility condition is met.');
    return action('PARK', 'No eligible follow-up remains; insufficient evidence is not efficacy failure.');
  }
  if (exhausted.length && !allowAtCap) return action('PARK', `Budget exhausted without proof: ${exhausted.join(', ')}.`);
  return action('TESTING', state.calibrations.length ? 'Calibrated. Record the bounded trial.' : 'Calibrate the first test before scoring efficacy.');
}

// For a zero baseline, a predeclared absolute cap can replace the undefined
// ratio for that measurement. Otherwise retain ratio AND absolute limits.
function overheadFlagsV2(result, c) {
  const max = scaledFromStored(c.maxOverhead, 'maxOverhead');
  const bt = scaledFromStored(result.baselineTime, 'baseline time');
  const wt = scaledFromStored(result.withItTime, 'with-it time');
  const timeLimit = c.maxTrialTime == null ? null : scaledFromStored(c.maxTrialTime, 'max trial time');
  const costLimit = c.maxTrialUsd == null ? null : centsFromStored(c.maxTrialUsd, 'max trial USD');
  const exceeded = (base, withIt, absolute) =>
    (absolute != null && withIt > absolute) ||
    (!(base === 0 && absolute != null) && ratioVsMax(withIt, base, max) === 'gt');
  const time = exceeded(bt, wt, timeLimit);
  const cost = result.baselineUsd != null && exceeded(centsFromStored(result.baselineUsd, 'baseline USD'),
    centsFromStored(result.withItUsd, 'with-it USD'), costLimit);
  return { lteMax: !(time || cost), gtMax: Boolean(time || cost), display: overheadOf(result) };
}
