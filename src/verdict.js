import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { daysBetween, effectiveBudget, hashBytes, todayISO, totals } from './store.js';

export function budgetSummary(state, now = new Date()) {
  const { hours, usd } = totals(state.spend);
  const budget = effectiveBudget(state);
  const parts = [];

  if (budget.maxHours != null) {
    const pct = budget.maxHours === 0 ? (hours > 0 ? 100 : 0) : Math.round((hours / budget.maxHours) * 100);
    parts.push(`${pct}% of hours`);
  } else if (hours > 0) {
    parts.push(`${formatNumber(hours)} hours logged`);
  }

  if (budget.deadline) {
    const left = daysBetween(todayISO(now), budget.deadline);
    if (left > 1) parts.push(`${left} days left`);
    else if (left === 1) parts.push('1 day left');
    else if (left === 0) parts.push('deadline is today');
    else parts.push(`deadline passed ${Math.abs(left)} day${Math.abs(left) === 1 ? '' : 's'} ago`);
  }

  if (budget.maxUsd != null) {
    const pct = budget.maxUsd === 0 ? (usd > 0 ? 100 : 0) : Math.round((usd / budget.maxUsd) * 100);
    parts.push(`${pct}% of money`);
  } else if (usd > 0) {
    parts.push(`$${formatNumber(usd)} spent`);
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
  return contract.direction === 'lower'
    ? result.baseline - result.withIt
    : result.withIt - result.baseline;
}

export function overheadOf(result, contract) {
  const time = pairRatio(result.baselineTime, result.withItTime, contract.overheadMethod);
  const hasCost = result.baselineUsd != null && result.withItUsd != null;
  const cost = hasCost ? pairRatio(result.baselineUsd, result.withItUsd, contract.overheadMethod) : null;
  if (time == null) return cost;
  if (cost == null) return time;
  return Math.max(time, cost);
}

function pairRatio(baseline, withIt, method) {
  if (baseline == null || withIt == null) return null;
  // One recorded trial: median-of-ratios and ratio-of-totals are the same ratio.
  void method;
  return ratio(withIt, baseline);
}

function ratio(withIt, baseline) {
  if (baseline === 0) return withIt === 0 ? 1 : Infinity;
  return withIt / baseline;
}

export function classifyScore(gain, overhead, contract) {
  if (gain == null || overhead == null) return 'INCONCLUSIVE';
  if (gain >= contract.minGain && overhead <= contract.maxOverhead) return 'KEEP';
  if (gain <= contract.tooSmallGain && overhead > contract.maxOverhead) return 'DROP';
  return 'INCONCLUSIVE';
}

export function budgetOverrun(state, now = new Date(), spend = totals(state.spend)) {
  const budget = effectiveBudget(state);
  const over = [];
  if (budget.deadline && todayISO(now) > budget.deadline) {
    over.push(`deadline ${budget.deadline} passed`);
  }
  if (budget.maxHours != null && spend.hours > budget.maxHours) {
    over.push(`hours budget exceeded (${formatNumber(spend.hours)}/${formatNumber(budget.maxHours)})`);
  }
  if (budget.maxUsd != null && spend.usd > budget.maxUsd) {
    over.push(`money budget exceeded ($${formatNumber(spend.usd)}/$${formatNumber(budget.maxUsd)})`);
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
  const headroom = contract.direction === 'lower'
    ? result.baseline - contract.minScore
    : contract.maxScore - result.baseline;
  if (headroom < contract.minGain) return 'test too easy to show a gain';
  return null;
}

export function scoredYes(state) {
  return state.results.filter((result) => result.outcome === 'scored' && result.used === 'yes');
}

export async function evaluate(state, { now = new Date(), cwd = process.cwd() } = {}) {
  const contract = state.contract;
  const warnings = [];
  const budget = budgetSummary(state, now);
  const growth = budgetGrowth(state);

  if (state.decision?.verdict === 'KEEP' || state.decision?.verdict === 'DROP') {
    return finish(state.decision.verdict, state.decision.verdict === 'KEEP' ? 0 : 1, state.decision.reason, {
      budget, growth, warnings, contract,
    });
  }

  const latest = state.results.at(-1) ?? null;
  const ceiling = ceilingWarning(latest, contract);
  if (ceiling) warnings.push(ceiling);

  let evidence = { ok: true };
  if (latest?.evidence) {
    evidence = await evidenceStatus(latest, cwd);
    if (!evidence.ok) warnings.push(evidence.warning);
  }

  const over = budgetOverrun(state, now);
  const unused = state.results.filter((result) => result.used === 'no');

  if (latest?.outcome === 'fail') {
    return terminal('DROP', `Drop condition hit: ${contract.dropIf}.`, { budget, growth, warnings, contract });
  }

  if (latest?.used === 'no') {
    if (unused.length >= 2 || state.extension) {
      return terminal('DROP', 'Failed adoption test: the thing was not used. Follow-up is exhausted.', {
        budget, growth, warnings, contract,
      });
    }
    if (over.length > 0) {
      return terminal('DROP', `Forced drop: ${over.join('; ')} without the proof met.`, {
        budget, growth, warnings, contract,
      });
    }
    return finish(
      'INCONCLUSIVE',
      3,
      'Failed adoption test: the thing was not used. One finite follow-up is allowed via killswitch extend.',
      { budget, growth, warnings, contract },
    );
  }

  if (latest?.outcome === 'scored' && latest.used === 'yes') {
    const gain = gainOf(latest, contract);
    const overhead = overheadOf(latest, contract);
    let verdict = classifyScore(gain, overhead, contract);
    if (!evidence.ok && verdict === 'KEEP') verdict = 'INCONCLUSIVE';

    const priorInconclusive = state.results.slice(0, -1).filter((result) => {
      if (result.used === 'no') return true;
      if (result.outcome !== 'scored') return false;
      return classifyScore(gainOf(result, contract), overheadOf(result, contract), contract) === 'INCONCLUSIVE';
    }).length;

    if (verdict === 'KEEP') {
      const atResult = budgetOverrun(state, new Date(latest.at), {
        hours: latest.spendHours ?? 0,
        usd: latest.spendUsd ?? 0,
      });
      if (atResult.length > 0) {
        return terminal('DROP', `Proof was recorded after the budget was exceeded. ${atResult.join('; ')}.`, {
          budget, growth, warnings, contract,
        });
      }
      return terminal(
        'KEEP',
        `Gain ${formatGain(gain)} ${contract.metric} >= ${contract.minGain} and overhead ${formatOverhead(overhead)} <= ${contract.maxOverhead}x.`,
        { budget, growth, warnings, contract },
      );
    }

    if (verdict === 'DROP') {
      return terminal(
        'DROP',
        `Gain ${formatGain(gain)} ${contract.metric} <= ${contract.tooSmallGain} and overhead ${formatOverhead(overhead)} > ${contract.maxOverhead}x.`,
        { budget, growth, warnings, contract },
      );
    }

    if (priorInconclusive >= 1) {
      return terminal(
        'DROP',
        `Second INCONCLUSIVE result. Gain ${formatGain(gain)} ${contract.metric}, overhead ${formatOverhead(overhead)}. Follow-up is exhausted.`,
        { budget, growth, warnings, contract },
      );
    }

    if (over.length > 0) {
      return terminal('DROP', `Forced drop: ${over.join('; ')} without the proof met.`, {
        budget, growth, warnings, contract,
      });
    }

    const why = !evidence.ok
      ? 'Evidence is missing or changed, so KEEP cannot be proved.'
      : `Gain ${formatGain(gain)} ${contract.metric}, overhead ${formatOverhead(overhead)}. In between KEEP and DROP.`;
    const follow = state.extension
      ? ' Follow-up budget is in use.'
      : ' One finite follow-up is allowed via killswitch extend.';
    return finish('INCONCLUSIVE', 3, `${why}${follow}`, { budget, growth, warnings, contract });
  }

  if (over.length > 0) {
    return terminal('DROP', `Forced drop: ${over.join('; ')} without the proof met.`, {
      budget, growth, warnings, contract,
    });
  }

  return finish('TESTING', 2, 'No result yet. Still within budget.', {
    budget, growth, warnings, contract,
  });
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
