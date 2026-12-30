import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, budgetOverrun } from '../src/verdict.js';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'killswitch.js');
const INIT = ['init', '--version', '2', '--project', 'Demo', '--question', 'Does this improve useful work?',
  '--proof', '15 points at 1.5x', '--test', 'Matched trials', '--metric', 'points',
  '--direction', 'higher', '--min-gain', '15', '--too-small', '5', '--max-overhead', '1.5',
  '--aggregation', 'paired trial; seconds', '--require-cost', 'no', '--max-score', '100',
  '--max-hours', '2', '--max-usd', '1', '--max-extend-hours', '1', '--max-extend-usd', '1',
  '--max-extend-days', '0', '--drop-if', 'Verified operational harm',
  '--scope', 'Users with a costly recurring problem', '--baseline-method', 'Ordinary workflow',
  '--validity-checks', 'Matched controls and representative evidence', '--opportunity', 'eligible handoff',
  '--min-exposure', '20', '--require-evidence', 'no', '--follow-up', 'Resolve named uncertainty',
  '--reopen-when', 'Material new evidence', '--next-investment', '1 hour, $0'];
const CAL = ['calibrate', '--status', 'pass', '--note', 'Baseline and controls verified'];
const WIN = ['result', '--baseline', '70', '--with-it', '88', '--baseline-time', '10',
  '--with-it-time', '12', '--used', 'yes', '--note', 'paired evidence', '--validity', 'valid',
  '--validity-reason', 'frozen validity conditions met', '--assigned', '20', '--completed', '20'];
const EXT = ['extend', '--eligible', 'yes', '--reason', 'Resolve named uncertainty'];
const set = (args, flag, value) => args.includes(flag) ? args.map((x, i) => args[i - 1] === flag ? value : x) : [...args, flag, value];
const mid = set(WIN, '--with-it', '78');
const negative = set(set(WIN, '--with-it', '73'), '--with-it-time', '20');
function run(cwd, args) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' });
}
function ok(cwd, args) {
  const r = run(cwd, args);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r;
}
function verdict(cwd, name, code) {
  const r = run(cwd, ['check']);
  assert.equal(r.status, code, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp('^' + name + '$', 'm'));
  return r;
}
async function state(cwd) { return JSON.parse(await readFile(join(cwd, 'killswitch.json'), 'utf8')); }

describe('validity-first v2 CLI', () => {
  let cwd;
  beforeEach(async () => { cwd = await mkdtemp(join(tmpdir(), 'killswitch-v2-')); });
  afterEach(async () => { await rm(cwd, { recursive: true, force: true }); });
  it('valid timely win is terminal, evidence receipt and next cap preserved', async () => {
    ok(cwd, INIT); verdict(cwd, 'TESTING', 2);
    ok(cwd, CAL); ok(cwd, WIN); verdict(cwd, 'KEEP', 0);
    const original = await state(cwd);
    assert.equal(original.version, 2);
    assert.equal(original.decision.verdict, 'KEEP');
    assert.equal((await evaluate(original, { cwd, now: new Date('2099-01-01') })).verdict, 'KEEP');
    assert.equal(run(cwd, WIN).status, 4);
    assert.equal(run(cwd, ['log', '1']).status, 4);
    assert.equal(run(cwd, EXT).status, 4);
    const receipt = JSON.parse(ok(cwd, ['receipt']).stdout);
    assert.equal(receipt.next, '1 hour, $0');
    assert.equal(receipt.trial.validity, 'VALID');
  });
  it('decisive negative trial produces terminal DROP, not PARK', () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, negative); verdict(cwd, 'DROP', 1);
    assert.equal(run(cwd, WIN).status, 4);
  });
  it('ceilinged baseline invalidates high-overhead negative, no eligible follow-up means PARK', () => {
    ok(cwd, set(INIT, '--follow-up', 'none')); ok(cwd, CAL);
    ok(cwd, set(set(negative, '--baseline', '98'), '--with-it', '100'));
    assert.match(verdict(cwd, 'PARK', 5).stdout, /headroom/);
  });
  it('zero catches below frozen exposure minimum cannot DROP', () => {
    ok(cwd, set(INIT, '--follow-up', 'none')); ok(cwd, CAL);
    ok(cwd, set(negative, '--completed', '19'));
    assert.match(verdict(cwd, 'PARK', 5).stdout, /19\/20 completed; minimum 20/);
    const receipt = JSON.parse(ok(cwd, ['receipt']).stdout);
    assert.equal(receipt.results[0].assigned, 20);
    assert.equal(receipt.results[0].completed, 19);
    assert.equal(receipt.trial.validity, 'INVALID');
  });
  it('missing required evidence prevents apparently winning trial', async () => {
    await writeFile(join(cwd, 'cal.txt'), 'controls');
    ok(cwd, set(set(INIT, '--require-evidence', 'yes'), '--follow-up', 'none'));
    ok(cwd, [...CAL, '--evidence', 'cal.txt']);
    ok(cwd, WIN);
    assert.match(verdict(cwd, 'PARK', 5).stdout, /evidence was not verified/);
  });
  it('non-use invalidates efficacy but verified hard stop can DROP without calibration', async () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, set(WIN, '--used', 'no'));
    assert.match(verdict(cwd, 'INCONCLUSIVE', 3).stdout, /efficacy not tested/);
    const next = join(cwd, 'adoption'); await mkdir(next);
    await writeFile(join(next, 'evidence.txt'), 'record of failed adoption');
    ok(next, set(INIT, '--drop-if', 'No adoption in a representative deployment'));
    ok(next, ['result', 'fail', '--validity', 'valid', '--validity-reason', 'independently checked',
      '--assigned', '20', '--completed', '20', '--note', 'zero users adopted', '--evidence', 'evidence.txt']);
    verdict(next, 'DROP', 1);
  });
  it('hard stop without evidence is not a verified negative', () => {
    ok(cwd, set(INIT, '--follow-up', 'none'));
    ok(cwd, ['result', 'fail', '--validity', 'valid', '--validity-reason', 'claim only',
      '--assigned', '20', '--completed', '20', '--note', 'not proved']);
    verdict(cwd, 'PARK', 5);
  });
  it('overspend ends investment with PARK; late win and extension refused', () => {
    ok(cwd, INIT); ok(cwd, ['log', '1', '--usd', '2']);
    verdict(cwd, 'PARK', 5);
    assert.equal(run(cwd, WIN).status, 4);
    assert.equal(run(cwd, EXT).status, 4);
  });
  it('already completed proof at the exact cap is accepted before check closes it', () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, ['log', '2', '--usd', '1']);
    ok(cwd, WIN); verdict(cwd, 'KEEP', 0);
  });
  it('exact cap with no proof PARKs and does not authorize further spend', () => {
    ok(cwd, INIT); ok(cwd, ['log', '2', '--usd', '1']); verdict(cwd, 'PARK', 5);
    assert.equal(run(cwd, ['log', '1']).status, 4);
  });
  it('a zero USD cap allows free work against remaining hours', () => {
    ok(cwd, set(INIT, '--max-usd', '0')); verdict(cwd, 'TESTING', 2);
    ok(cwd, ['log', '1']); ok(cwd, CAL); ok(cwd, WIN); verdict(cwd, 'KEEP', 0);
  });
  it('one bounded follow-up can resolve an inconclusive test without budget growth', async () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, mid); verdict(cwd, 'INCONCLUSIVE', 3);
    assert.equal(run(cwd, WIN).status, 4);
    assert.equal(run(cwd, ['log', '1']).status, 4);
    assert.equal(run(cwd, ['extend', '--reason', 'unattested']).status, 4);
    ok(cwd, EXT);
    ok(cwd, CAL); ok(cwd, WIN); verdict(cwd, 'KEEP', 0);
    assert.equal((await state(cwd)).results[0].frozenVerdict, 'INCONCLUSIVE');
    assert.equal(run(cwd, EXT).status, 4);
  });
  it('failed calibration consumes bounded attempt; follow-up failure PARKs', () => {
    ok(cwd, INIT);
    ok(cwd, ['calibrate', '--status', 'fail', '--note', 'ceiling in pilot']);
    assert.match(verdict(cwd, 'INCONCLUSIVE', 3).stdout, /Calibration failed/);
    ok(cwd, EXT);
    ok(cwd, ['calibrate', '--status', 'fail', '--note', 'still not representative']);
    assert.match(verdict(cwd, 'PARK', 5).stdout, /Follow-up exhausted/);
    assert.equal(run(cwd, EXT).status, 4);
  });
  it('second inconclusive trial PARKs while a valid negative follow-up DROPs', async () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, mid); ok(cwd, EXT); ok(cwd, CAL); ok(cwd, mid);
    verdict(cwd, 'PARK', 5); assert.equal(run(cwd, WIN).status, 4);
    const next = join(cwd, 'negative'); await mkdir(next);
    ok(next, INIT); ok(next, CAL); ok(next, mid); ok(next, EXT); ok(next, CAL);
    ok(next, negative); verdict(next, 'DROP', 1);
  });
  it('no first calibration never authorizes a large apparent win', () => {
    ok(cwd, set(INIT, '--follow-up', 'none')); ok(cwd, WIN);
    assert.match(verdict(cwd, 'PARK', 5).stdout, /No verified calibration/);
  });
  it('historical terminal decision survives evidence loss; audit is visible', async () => {
    await writeFile(join(cwd, 'evidence.txt'), 'controls and result');
    ok(cwd, set(INIT, '--require-evidence', 'yes'));
    ok(cwd, [...CAL, '--evidence', 'evidence.txt']);
    ok(cwd, [...WIN, '--evidence', 'evidence.txt']);
    verdict(cwd, 'KEEP', 0); const old = (await state(cwd)).decision;
    await rm(join(cwd, 'evidence.txt'));
    assert.match(verdict(cwd, 'KEEP', 0).stdout, /Evidence file deleted/);
    ok(cwd, ['audit', '--note', 'Suspend reliance pending restoration']);
    assert.deepEqual((await state(cwd)).decision, old);
    assert.match(verdict(cwd, 'KEEP', 0).stdout, /Suspend reliance/);
  });
  it('modified calibration evidence before scoring makes trial invalid', async () => {
    await writeFile(join(cwd, 'cal.txt'), 'controls');
    ok(cwd, set(INIT, '--follow-up', 'none'));
    ok(cwd, [...CAL, '--evidence', 'cal.txt']);
    await writeFile(join(cwd, 'cal.txt'), 'changed');
    ok(cwd, WIN); assert.match(verdict(cwd, 'PARK', 5).stdout, /No verified calibration/);
  });
  it('v2 absolute caps handle zero baseline measurements when frozen', () => {
    const init = [...INIT, '--max-trial-time', '5', '--max-trial-usd', '0.20'];
    ok(cwd, init); ok(cwd, CAL);
    const win = set(set(WIN, '--baseline-time', '0'), '--with-it-time', '3');
    ok(cwd, [...win, '--baseline-usd', '0', '--with-it-usd', '0.10']);
    verdict(cwd, 'KEEP', 0);
  });
  it('linked reopening requires a recorded terminal contract and leaves prior state intact', async () => {
    ok(cwd, set(INIT, '--follow-up', 'none')); ok(cwd, CAL); ok(cwd, mid); verdict(cwd, 'PARK', 5);
    const original = await readFile(join(cwd, 'killswitch.json'), 'utf8');
    const next = join(cwd, 'new'); await mkdir(next);
    ok(next, [...INIT, '--previous', '../killswitch.json', '--reopen-reason', 'New representative incident'],
    );
    const linked = await state(next);
    assert.equal(linked.contract.parent.contractHash, JSON.parse(original).contractHash);
    assert.equal(linked.contract.parent.verdict, 'PARK');
    assert.equal(linked.contract.parent.reopenReason, 'New representative incident');
    assert.equal(await readFile(join(cwd, 'killswitch.json'), 'utf8'), original);
  });
  it('invalid saved exposure and modified frozen validity fields fail closed', async () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, mid);
    const original = await state(cwd);
    const changed = structuredClone(original);
    changed.contract.minExposure = 1;
    await writeFile(join(cwd, 'killswitch.json'), JSON.stringify(changed));
    assert.equal(run(cwd, ['check']).status, 4);
    const broken = structuredClone(original);
    broken.results[0].completed = 21;
    await writeFile(join(cwd, 'killswitch.json'), JSON.stringify(broken));
    assert.equal(run(cwd, ['check']).status, 4);
  });
  it('v2 extension cannot introduce an unbounded absent deadline or overshoot caps', () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, mid);
    assert.equal(run(cwd, [...EXT, '--deadline', '2099-01-01']).status, 4);
    assert.equal(run(cwd, [...EXT, '--hours', '2']).status, 4);
    ok(cwd, EXT);
  });
  it('persisted PARK reason cannot be changed into a cached KEEP', async () => {
    ok(cwd, set(INIT, '--follow-up', 'none')); ok(cwd, CAL); ok(cwd, mid); verdict(cwd, 'PARK', 5);
    const modified = await state(cwd); modified.decision.verdict = 'KEEP';
    await writeFile(join(cwd, 'killswitch.json'), JSON.stringify(modified));
    assert.equal(run(cwd, ['check']).status, 4);
  });
  it('owner may decline follow-up and PARK without pretending the trial failed', () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, mid); verdict(cwd, 'INCONCLUSIVE', 3);
    ok(cwd, ['park', '--reason', 'No informative follow-up within budget']);
    assert.match(verdict(cwd, 'PARK', 5).stdout, /No informative follow-up/);
    assert.equal(run(cwd, EXT).status, 4);
  });
  it('independently verified hard stop after an unresolved trial requires no research extension', async () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, mid);
    await writeFile(join(cwd, 'harm.txt'), 'record of operational harm');
    ok(cwd, ['result', 'fail', '--validity', 'valid', '--validity-reason', 'Verified independently',
      '--assigned', '1', '--completed', '1', '--note', 'harm observed', '--evidence', 'harm.txt']);
    verdict(cwd, 'DROP', 1);
    assert.equal((await state(cwd)).extension, null);
  });
  it('deadline expiry without timely proof PARKs; v2 trial observation cannot be rewritten', async () => {
    ok(cwd, [...INIT, '--deadline', '2000-01-01']);
    verdict(cwd, 'PARK', 5);
    assert.equal(run(cwd, WIN).status, 4);
    const second = join(cwd, 'new'); await mkdir(second);
    ok(second, INIT); ok(second, CAL); ok(second, mid);
    const altered = await state(second); altered.results[0].observedValidity = 'INVALID';
    await writeFile(join(second, 'killswitch.json'), JSON.stringify(altered));
    assert.equal(run(second, ['check']).status, 4);
  });
  it('explicit invalid trial with no scores cannot become DROP; records blocked exposure', () => {
    ok(cwd, set(INIT, '--follow-up', 'none'));
    ok(cwd, ['result', 'invalid', '--validity-reason', 'transport unavailable', '--assigned', '20',
      '--completed', '0', '--note', 'No comparable sources']);
    assert.match(verdict(cwd, 'PARK', 5).stdout, /transport unavailable/);
  });
  it('follow-up at exact cap must raise that exhausted limit within its frozen amount', () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, ['log', '2', '--usd', '1']); ok(cwd, mid);
    verdict(cwd, 'INCONCLUSIVE', 3);
    assert.equal(run(cwd, EXT).status, 4);
    assert.equal(run(cwd, [...EXT, '--hours', '1']).status, 4);
    ok(cwd, [...EXT, '--hours', '1', '--usd', '1']); ok(cwd, CAL); ok(cwd, WIN);
    verdict(cwd, 'KEEP', 0);
  });
  it('rejects extension date with absent deadline, fractional days, and bare flags', () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, mid);
    assert.equal(run(cwd, [...EXT, '--days', '1.5']).status, 4);
    assert.equal(run(cwd, [...EXT, '--usd']).status, 4);
    assert.equal(run(cwd, [...EXT, '--deadline', '2099-01-01']).status, 4);
  });

  it('frozen gain-only negative bar can DROP zero value at reasonable overhead only with adequate exposure', async () => {
    const init = set(set(INIT, '--drop-mode', 'gain'), '--follow-up', 'none');
    ok(cwd, init); ok(cwd, CAL);
    ok(cwd, set(WIN, '--with-it', '70'));
    verdict(cwd, 'DROP', 1);
    const next = join(cwd, 'insufficient'); await mkdir(next);
    ok(next, init); ok(next, CAL);
    ok(next, set(set(WIN, '--with-it', '70'), '--completed', '19'));
    verdict(next, 'PARK', 5);
  });
  it('v2 exact decimal gain equal to negative threshold is DROP in both mode', () => {
    const init = set(set(set(INIT, '--max-score', '1'), '--min-gain', '0.15'), '--too-small', '0.1');
    ok(cwd, init); ok(cwd, CAL);
    ok(cwd, set(set(set(WIN, '--baseline', '0.7'), '--with-it', '0.8'), '--with-it-time', '20'));
    assert.match(verdict(cwd, 'DROP', 1).stdout, /Gain \+0.1/);
  });
  it('lower-is-better tests with insufficient headroom cannot DROP', () => {
    ok(cwd, set(set(INIT, '--direction', 'lower'), '--follow-up', 'none')); ok(cwd, CAL);
    ok(cwd, set(set(negative, '--baseline', '5'), '--with-it', '8'));
    assert.match(verdict(cwd, 'PARK', 5).stdout, /headroom/);
  });

  it('v2 deadline boundary is UTC independent of the checking timezone', async () => {
    ok(cwd, [...INIT, '--deadline', '2027-01-01']);
    const frozen = await state(cwd);
    const originalTZ = process.env.TZ;
    try {
      for (const tz of ['Pacific/Kiritimati', 'Pacific/Honolulu']) {
        process.env.TZ = tz;
        assert.deepEqual(budgetOverrun(frozen, new Date('2027-01-01T23:59:59Z')), []);
        assert.match(budgetOverrun(frozen, new Date('2027-01-02T00:00:00Z'))[0], /deadline/);
      }
    } finally {
      if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ;
    }
  });

  it('refuses a misspelled frozen absolute cap instead of accepting a winning result without it', async () => {
    const typo = run(cwd, [...INIT, '--max-trial-tme', '11']);
    assert.equal(typo.status, 4, typo.stdout + typo.stderr);
    assert.match(typo.stderr, /Unknown flag.*--max-trial-tme/);
    await assert.rejects(readFile(join(cwd, 'killswitch.json')), { code: 'ENOENT' });
    ok(cwd, [...INIT, '--max-trial-time', '11']);
    assert.equal((await state(cwd)).contract.maxTrialTime, 11);
    ok(cwd, CAL); ok(cwd, WIN);
    verdict(cwd, 'INCONCLUSIVE', 3);
  });

  it('receipt is a read-only preview at an exact cap and cannot invalidate completed proof', async () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, ['log', '2', '--usd', '1']);
    const path = join(cwd, 'killswitch.json');
    const before = await readFile(path, 'utf8');
    const dryRun = run(cwd, ['check', '--dry-run']);
    assert.equal(dryRun.status, 4, dryRun.stdout + dryRun.stderr);
    assert.match(dryRun.stderr, /Unknown flag.*--dry-run/);
    assert.equal(await readFile(path, 'utf8'), before, 'a mistaken preview flag must not close the contract');
    const preview = JSON.parse(ok(cwd, ['receipt']).stdout);
    assert.equal(preview.action, 'PARK');
    assert.equal(await readFile(path, 'utf8'), before, 'receipt must not close the contract');
    assert.equal(preview.decision, null);
    assert.equal(preview.actionIsPreview, true);
    ok(cwd, WIN); verdict(cwd, 'KEEP', 0);
    const terminal = await readFile(path, 'utf8');
    const receipt = JSON.parse(ok(cwd, ['receipt']).stdout);
    assert.equal(receipt.actionIsPreview, false);
    assert.equal(receipt.decision.verdict, 'KEEP');
    assert.equal(await readFile(path, 'utf8'), terminal);
  });

});
