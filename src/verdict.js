import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { daysBetween, hashBytes, todayISO } from './store.js';

export function totals(state) {
  const hours = state.spend.reduce((sum, entry) => sum + (Number(entry.hours) || 0), 0);
  const usd = state.spend.reduce((sum, entry) => sum + (Number(entry.usd) || 0), 0);
  return { hours, usd };
}

export function countedResults(state) {
  return state.results.filter((result) => result.used !== 'no' && result.counts !== false);
}

export function budgetSummary(state, now = new Date()) {
  const { hours, usd } = totals(state);
  const parts = [];
  const { maxHours, maxUsd, deadline } = state.criteria;

  if (maxHours != null) {
    const pct = maxHours === 0 ? (hours > 0 ? 100 : 0) : Math.round((hours / maxHours) * 100);
    parts.push(`${pct}% of hours`);
  } else if (hours > 0) {
    parts.push(`${formatNumber(hours)} hours logged`);
  }

  if (deadline) {
    const left = daysBetween(todayISO(now), deadline);
    if (left > 1) parts.push(`${left} days left`);
    else if (left === 1) parts.push('1 day left');
    else if (left === 0) parts.push('deadline is today');
    else parts.push(`deadline passed ${Math.abs(left)} day${Math.abs(left) === 1 ? '' : 's'} ago`);
  }

  if (maxUsd != null) {
    const pct = maxUsd === 0 ? (usd > 0 ? 100 : 0) : Math.round((usd / maxUsd) * 100);
    parts.push(`${pct}% of money`);
  } else if (usd > 0) {
    parts.push(`$${formatNumber(usd)} spent`);
  }

  return parts.join(', ') || 'no budget logged yet';
}

export function budgetGrowth(state) {
  const original = state.originalBudget ?? {};
  const current = state.criteria;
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

  const extensions = state.extensions.length;
  const suffix = extensions === 0
    ? 'unchanged from original'
    : `${extensions} extension${extensions === 1 ? '' : 's'}`;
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

export function scoreResult(result, criteria) {
  if (result.baseline == null || result.withIt == null) {
    return { gain: null, overhead: null };
  }
  const gain = result.withIt - result.baseline;
  const ratios = [];
  if (result.baselineTime != null && result.withItTime != null) {
    ratios.push(ratio(result.withItTime, result.baselineTime));
  }
  if (result.baselineUsd != null && result.withItUsd != null) {
    ratios.push(ratio(result.withItUsd, result.baselineUsd));
  }
  const overhead = ratios.length === 0 ? null : Math.max(...ratios);
  return { gain, overhead, minGain: criteria.minGain, tooSmallGain: criteria.tooSmallGain, maxOverhead: criteria.maxOverhead };
}

function ratio(withIt, baseline) {
  if (baseline === 0) return withIt === 0 ? 1 : Infinity;
  return withIt / baseline;
}

export function classifyScore(score) {
  const { gain, overhead, minGain, tooSmallGain, maxOverhead } = score;
  if (gain == null) return 'INCONCLUSIVE';
  const overheadOk = overhead != null && overhead <= maxOverhead;
  const overheadHigh = overhead != null && overhead > maxOverhead;
  if (gain >= minGain && overheadOk) return 'KEEP';
  if (gain <= tooSmallGain && overheadHigh) return 'DROP';
  return 'INCONCLUSIVE';
}

export function budgetExceeded(state, now = new Date()) {
  const { hours, usd } = totals(state);
  const { maxHours, maxUsd, deadline } = state.criteria;
  const over = [];
  if (deadline && todayISO(now) > deadline) {
    over.push(`deadline ${deadline} passed`);
  }
  if (maxHours != null && hours >= maxHours) {
    over.push(`hours budget used (${formatNumber(hours)}/${formatNumber(maxHours)})`);
  }
  if (maxUsd != null && usd >= maxUsd && (maxUsd > 0 || usd > 0)) {
    over.push(`money budget used ($${formatNumber(usd)}/$${formatNumber(maxUsd)})`);
  }
  return over;
}

export async function evidenceWarnings(state, cwd = process.cwd()) {
  const warnings = [];
  for (const result of state.results) {
    if (!result.evidence) continue;
    const path = resolve(cwd, result.evidence.path);
    try {
      const buf = await readFile(path);
      const current = hashBytes(buf);
      if (current !== result.evidence.sha256) {
        warnings.push(`Evidence file changed: ${result.evidence.path}`);
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        warnings.push(`Evidence file deleted: ${result.evidence.path}`);
      } else {
        warnings.push(`Evidence file unreadable: ${result.evidence.path}`);
      }
    }
  }
  return warnings;
}

export function ceilingWarning(result, criteria) {
  if (result?.baseline == null || criteria.maxScore == null) return null;
  if (result.baseline >= 0.9 * criteria.maxScore) {
    return 'test too easy to show a gain';
  }
  return null;
}

export async function evaluate(state, { now = new Date(), cwd = process.cwd(), edited = false } = {}) {
  const warnings = [];
  const labels = [];
  const criteria = state.criteria;
  const budget = budgetSummary(state, now);
  const growth = budgetGrowth(state);
  const unused = state.results.filter((result) => result.used === 'no');
  if (unused.length > 0) {
    warnings.push('The thing was never actually used in the test; that result does not count.');
  }

  const evidence = await evidenceWarnings(state, cwd);
  warnings.push(...evidence);

  if (edited) {
    warnings.push('Criteria hash does not match the frozen SHA-256; the change is in history.');
  }
  if (state.movedGoalposts) {
    labels.push('criteria changed after results');
  }

  const counted = countedResults(state);
  const latest = counted.at(-1) ?? null;
  const ceiling = ceilingWarning(latest ?? state.results.at(-1), criteria);
  if (ceiling) warnings.push(ceiling);

  const over = budgetExceeded(state, now);

  if (latest?.outcome === 'fail') {
    return finish('DROP', 1, `Drop condition hit: ${criteria.dropIf}.`, { budget, growth, warnings, labels, criteria });
  }

  if (latest && latest.baseline != null && latest.withIt != null) {
    const score = scoreResult(latest, criteria);
    let verdict = classifyScore(score);
    const priorInconclusive = counted
      .slice(0, -1)
      .filter((result) => result.baseline != null && result.withIt != null)
      .filter((result) => classifyScore(scoreResult(result, criteria)) === 'INCONCLUSIVE').length;

    if (verdict === 'INCONCLUSIVE' && priorInconclusive >= 1) {
      return finish(
        'DROP',
        1,
        `Second INCONCLUSIVE result. Gain ${formatGain(score.gain)} ${criteria.metric}, overhead ${formatOverhead(score.overhead)}. Follow-up is exhausted.`,
        { budget, growth, warnings, labels, criteria, score },
      );
    }

    if (verdict === 'KEEP') {
      return finish(
        'KEEP',
        0,
        `Gain ${formatGain(score.gain)} ${criteria.metric} >= ${criteria.minGain} and overhead ${formatOverhead(score.overhead)} <= ${criteria.maxOverhead}x.`,
        { budget, growth, warnings, labels, criteria, score },
      );
    }

    if (verdict === 'DROP') {
      return finish(
        'DROP',
        1,
        `Gain ${formatGain(score.gain)} ${criteria.metric} <= ${criteria.tooSmallGain} and overhead ${formatOverhead(score.overhead)} > ${criteria.maxOverhead}x.`,
        { budget, growth, warnings, labels, criteria, score },
      );
    }

    if (over.length > 0) {
      return finish(
        'DROP',
        1,
        `Forced drop: ${over.join('; ')} without the proof met. No extensions by default.`,
        { budget, growth, warnings, labels, criteria, score },
      );
    }

    const follow = state.extensions.length === 0
      ? ' One finite follow-up is allowed via killswitch extend.'
      : ' Follow-up budget is in use.';
    return finish(
      'INCONCLUSIVE',
      3,
      `Gain ${formatGain(score.gain)} ${criteria.metric}, overhead ${formatOverhead(score.overhead)}. In between KEEP and DROP.${follow}`,
      { budget, growth, warnings, labels, criteria, score },
    );
  }

  if (over.length > 0) {
    return finish(
      'DROP',
      1,
      `Forced drop: ${over.join('; ')} without the proof met. No extensions by default.`,
      { budget, growth, warnings, labels, criteria },
    );
  }

  const waiting = unused.length > 0 && counted.length === 0
    ? 'No counted result yet.'
    : 'No result yet.';
  return finish('TESTING', 2, `${waiting} Still within budget.`, {
    budget,
    growth,
    warnings,
    labels,
    criteria,
  });
}

function finish(verdict, code, reason, extra) {
  return { verdict, code, reason, ...extra };
}

export function formatCheck(report) {
  const lines = [`Question: ${report.criteria.question}`];
  lines.push(report.verdict);
  if (report.labels.length > 0) {
    lines.push(report.labels.join('; '));
  }
  lines.push(report.reason);
  lines.push(`Budget: ${report.budget}`);
  lines.push(`Budget growth: ${report.growth}`);
  for (const warning of report.warnings) {
    lines.push(`Warning: ${warning}`);
  }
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
