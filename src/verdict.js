import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  centsFromStored,
  daysBetween,
  DECIMAL_PLACES,
  effectiveBudget,
  fromCents,
  fromMinutes,
  fromScaled,
  hashBytes,
  minutesFromStored,
  scaledFromStored,
  todayISO,
  totals,
} from './store.js';

const SCALE = 10 ** DECIMAL_PLACES;

export function budgetSummary(state, now = new Date()) {
  const spent = totals(state.spend);
  const budget = effectiveBudget(state);
  const parts = [];

  if (budget.maxHours != null) {
    const maxMinutes = minutesFromStored(budget.maxHours, 'maxHours');
    const pct = maxMinutes === 0 ? (spent.minutes > 0 ? 100 : 0) : Math.round((spent.minutes / maxMinutes) * 100);
    parts.push(`${pct}% of hours`);
  } else if (spent.minutes > 0) {
    parts.push(`${formatNumber(spent.hours)} hours logged`);
  }

  if (budget.deadline) {
    const left = daysBetween(todayISO(now), budget.deadline);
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
    parts.push(growthPart('hours', original.maxHours, current.maxHours, ''));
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
  const suffix = state.extension ? '1 extension' : 'unchanged from original';
  return `${parts.join(', ') || 'no budget set'} (${suffix})`;
}

function growthPart(label, from, to, prefix) {
  const a = from ?? 0;
  const b = to ?? 0;
  if (a === b) return `${label} ${prefix}${formatNumber(a)} (unchanged)`;
  const delta = b - a;
  const sign = delta > 0 ? '+' : '';
  return `${label} ${prefix}${formatNumber(a)} → ${prefix}${formatNumber(b)} (${sign}${prefix}${formatNumber(delta)})`;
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

export function budgetOverrun(state, now = new Date(), spend = totals(state.spend)) {
  const budget = effectiveBudget(state);
  const minutes = spend.minutes ?? minutesFromStored(spend.hours ?? 0, 'hours');
  const cents = spend.cents ?? centsFromStored(spend.usd ?? 0, 'usd');
  const over = [];
  if (budget.deadline && todayISO(now) > budget.deadline) {
    over.push(`deadline ${budget.deadline} passed`);
  }
  if (budget.maxHours != null && minutes > minutesFromStored(budget.maxHours, 'maxHours')) {
    over.push(`hours budget exceeded (${formatNumber(fromMinutes(minutes))}/${formatNumber(budget.maxHours)})`);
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
    const current = hashBytes(await readFile(path));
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

async function trialVerdict(result, state, { now, cwd }) {
  const contract = state.contract;
  if (result.outcome === 'fail') {
    return { verdict: 'DROP', reason: `Drop condition hit: ${contract.dropIf}.` };
  }
  if (result.used === 'no') {
    return { verdict: 'INCONCLUSIVE', reason: 'Failed adoption test: the thing was not used.' };
  }

  const evidence = result.evidence ? await evidenceStatus(result, cwd) : { ok: true };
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
    });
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

export async function evaluate(state, { now = new Date(), cwd = process.cwd(), ignoreDecision = false } = {}) {
  const contract = state.contract;
  const warnings = [];
  const budget = budgetSummary(state, now);
  const growth = budgetGrowth(state);

  if (!ignoreDecision && (state.decision?.verdict === 'KEEP' || state.decision?.verdict === 'DROP')) {
    return finish(state.decision.verdict, state.decision.verdict === 'KEEP' ? 0 : 1, state.decision.reason, {
      budget, growth, warnings, contract,
    });
  }

  const latest = state.results.at(-1) ?? null;
  const ceiling = ceilingWarning(latest, contract);
  if (ceiling) warnings.push(ceiling);

  if (latest?.evidence) {
    const evidence = await evidenceStatus(latest, cwd);
    if (!evidence.ok) warnings.push(evidence.warning);
  }
  if (latest?.aggregationReceipt) {
    warnings.push(`Aggregation receipt: ${latest.aggregationReceipt}`);
  }

  const over = budgetOverrun(state, now);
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
    : await trialVerdict(latest, state, { now, cwd });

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
    : ' One finite follow-up is allowed via killswitch extend.';
  return finish('INCONCLUSIVE', 3, `${current.reason}${follow}`, {
    budget, growth, warnings, contract,
  });
}

export async function assertDecisionConsistent(state, cwd = process.cwd()) {
  if (!state.decision) return;
  const derived = await evaluate(state, { cwd, ignoreDecision: true });
  if (derived.verdict !== state.decision.verdict) {
    throw new Error(`${'killswitch.json'} cached decision is not re-derivable from the records.`);
  }
}

function terminal(verdict, reason, extra) {
  return finish(verdict, verdict === 'KEEP' ? 0 : 1, reason, extra);
}

function finish(verdict, code, reason, extra) {
  return { verdict, code, reason, ...extra };
}

export function formatCheck(report) {
  const lines = [`Question: ${report.contract.question}`, report.verdict, report.reason];
  lines.push(`Budget: ${report.budget}`);
  lines.push(`Budget growth: ${report.growth}`);
  for (const warning of report.warnings) lines.push(`Warning: ${warning}`);
  return `${lines.join('\n')}\n`;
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
