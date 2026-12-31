import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, budgetOverrun } from '../src/verdict.js';
import { hashContract } from '../src/store.js';
import { logFirst } from './log-first.js';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'trialfuse.js');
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
  logFirst(BIN, cwd, args);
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
function refused(cwd, args) {
  logFirst(BIN, cwd, args);
  const before = readFileSync(join(cwd, 'trialfuse.json'), 'utf8');
  const r = run(cwd, args);
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.equal(readFileSync(join(cwd, 'trialfuse.json'), 'utf8'), before);
  return r.stderr;
}
async function state(cwd) { return JSON.parse(await readFile(join(cwd, 'trialfuse.json'), 'utf8')); }

describe('validity-first v2 CLI', () => {
  let cwd;
  beforeEach(async () => { cwd = await mkdtemp(join(tmpdir(), 'trialfuse-v2-')); });
  afterEach(async () => { await rm(cwd, { recursive: true, force: true }); });
  it('rejects fractional exposure even when Number would round it up to the minimum', async () => {
    ok(cwd, INIT);
    ok(cwd, CAL);
    const result = run(cwd, set(WIN, '--completed', '19.9999999999999999'));
    assert.equal(result.status, 4, result.stdout);
    assert.equal((await state(cwd)).results.length, 0);
    ok(cwd, set(WIN, '--completed', '20.00'));
  });

  it('does not round up fractional days before validating them', () => {
    assert.equal(run(cwd, set(INIT, '--max-extend-days', '0.99999999999999999')).status, 4);
    ok(cwd, set(set(INIT, '--max-extend-days', '1'), '--deadline', '2098-12-31'));
    ok(cwd, CAL);
    ok(cwd, mid);
    assert.equal(run(cwd, [...EXT, '--days', '0.99999999999999999']).status, 4);
  });

  it('rejects sub-minute residues but accepts exact decimal hours with trailing zeros', async () => {
    ok(cwd, INIT);
    assert.equal(run(cwd, ['log', '0.19999999999999998']).status, 4);
    ok(cwd, ['log', '0.2' + '0'.repeat(350)]);
    assert.equal((await state(cwd)).spend[0].hours, 0.2);
  });

  it('does not turn a one-cent extension into two cents', async () => {
    ok(cwd, set(INIT, '--max-usd', '70368744177664'));
    ok(cwd, CAL);
    ok(cwd, mid);
    const result = run(cwd, [...EXT, '--usd', '0.01']);
    assert.equal(result.status, 4, result.stdout);
    assert.equal((await state(cwd)).extension, null);
    ok(cwd, [...EXT, '--usd', '0.02']);
  });

  it('rejects unrepresentable aggregate spend before it strands a scored trial', async () => {
    ok(cwd, set(INIT, '--max-usd', '70368744177665'));
    ok(cwd, ['log', '1m', '--usd', '70368744177664']);
    assert.equal(run(cwd, ['log', '1m', '--usd', '0.01']).status, 4);
    assert.equal((await state(cwd)).spend.length, 1);
    ok(cwd, CAL);
    ok(cwd, WIN);
  });

  it('binds the exact evidence filename even with leading spaces', async () => {
    await writeFile(join(cwd, ' proof'), 'selected');
    await writeFile(join(cwd, 'proof'), 'different file');
    ok(cwd, INIT);
    ok(cwd, [...CAL, '--evidence', ' proof']);
    await writeFile(join(cwd, ' proof'), 'changed');
    assert.match(refused(cwd, WIN), /Evidence file changed:  proof\./);
    assert.equal((await state(cwd)).calibrations[0].evidence.path, ' proof');
  });

  it('refuses evidence that the command itself will replace or unlink', async () => {
    ok(cwd, INIT);
    ok(cwd, CAL);
    for (const name of ['./trialfuse.json', 'trialfuse.json.lock']) {
      const result = run(cwd, [...WIN, '--evidence', name]);
      assert.equal(result.status, 4, result.stdout);
      assert.equal((await state(cwd)).results.length, 0);
    }
    ok(cwd, WIN);
  });

  it('dates a score after the required evidence was checked across UTC midnight', async () => {
    ok(cwd, set(INIT, '--deadline', '2098-12-31'));
    ok(cwd, CAL); ok(cwd, ['log', '1m']);
    await writeFile(join(cwd, 'proof'), 'result');
    // Advance the clock on first opening the proof, leaving real I/O intact.
    await writeFile(join(cwd, 'clock.cjs'), `
      const fs = require('node:fs/promises');
      const original = fs.open;
      const RealDate = Date;
      let now = '2098-12-31T23:59:59.999Z';
      global.Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : [now])); }
      };
      fs.open = async function (path, ...args) {
        const handle = await original(path, ...args);
        if (require('node:path').basename(path) === 'proof') now = '2099-01-01T00:00:00.000Z';
        return handle;
      };
      require('node:module').syncBuiltinESMExports();
    `);
    const result = spawnSync(process.execPath, ['--require', './clock.cjs', BIN, ...WIN, '--evidence', 'proof'],
      { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const r = JSON.parse(ok(cwd, ['receipt']).stdout);
    assert.equal(r.action, 'PARK', r.reason);
    assert.match(r.trial.reason, /Late evidence/);
  });

  it('never publishes an unreadable extended time budget', async () => {
    ok(cwd, set(INIT, '--max-hours', '1125899906842624m'));
    ok(cwd, CAL);
    ok(cwd, mid);
    const result = run(cwd, [...EXT, '--hours', '1m']);
    assert.equal(result.status, 4);
    assert.equal((await state(cwd)).extension, null);
    verdict(cwd, 'INCONCLUSIVE', 3);
  });

  it('cannot use the temporary lock as hard-stop evidence', async () => {
    ok(cwd, INIT);
    const result = run(cwd, ['result', 'fail', '--validity', 'valid', '--assigned', '0',
      '--completed', '0', '--validity-reason', 'observed', '--note', 'stop', '--evidence', 'trialfuse.json.lock']);
    assert.equal(result.status, 4, result.stdout);
    assert.equal((await state(cwd)).decision, null);
  });

  it('links the requested previous directory even when its name begins with a space', async () => {
    for (const dir of ['old', ' old']) {
      const previous = join(cwd, dir);
      await mkdir(previous);
      ok(previous, set(INIT, '--project', dir === 'old' ? 'Other' : 'Selected'));
      ok(previous, ['park', '--reason', 'done']);
    }
    ok(cwd, [...INIT, '--previous', join(' old', 'trialfuse.json'), '--reopen-reason', 'new']);
    assert.equal((await state(cwd)).contract.parent.project, 'Selected');
  });

  it('accounts for separate bills before completed proof at the time limit', async () => {
    ok(cwd, INIT);
    ok(cwd, CAL);
    ok(cwd, ['log', '2h']);
    assert.equal(run(cwd, ['log', '0m', '--usd', '0']).status, 4);
    ok(cwd, ['log', '0m', '--usd', '1.01']);
    const r = JSON.parse(ok(cwd, ['receipt']).stdout);
    assert.deepEqual([r.spent.minutes, r.spent.cents], [120, 101]);
    assert.equal(run(cwd, WIN).status, 4);
    verdict(cwd, 'PARK', 5);
  });

  it('also rejects fractional extension limits before writing legacy contracts', () => {
    const legacy = ['init', ...INIT.slice(3, INIT.indexOf('--scope'))];
    assert.equal(run(cwd, set(legacy, '--max-extend-days', '0.5')).status, 4);
    ok(cwd, set(legacy, '--max-extend-days', '1.00'));
  });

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
    assert.match(refused(cwd, WIN), /requires evidence.*Nothing was recorded/);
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
    assert.match(refused(cwd, ['result', 'fail', '--validity', 'valid', '--validity-reason', 'claim only',
      '--assigned', '20', '--completed', '20', '--note', 'not proved']), /hard stop requires evidence/);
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
    ok(cwd, ['log', '1m']); ok(cwd, CAL); ok(cwd, WIN); verdict(cwd, 'KEEP', 0);
    assert.equal((await state(cwd)).results[0].frozenVerdict, 'INCONCLUSIVE');
    assert.equal(run(cwd, EXT).status, 4);
  });
  it('failed calibration consumes bounded attempt; follow-up failure PARKs', () => {
    ok(cwd, INIT);
    ok(cwd, ['log', '1m']);
    ok(cwd, ['calibrate', '--status', 'fail', '--note', 'ceiling in pilot']);
    assert.match(verdict(cwd, 'INCONCLUSIVE', 3).stdout, /Calibration failed/);
    ok(cwd, EXT);
    ok(cwd, ['log', '1m']);
    ok(cwd, ['calibrate', '--status', 'fail', '--note', 'still not representative']);
    assert.match(verdict(cwd, 'PARK', 5).stdout, /Follow-up exhausted/);
    assert.equal(run(cwd, EXT).status, 4);
  });
  it('second inconclusive trial PARKs while a valid negative follow-up DROPs', async () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, mid); ok(cwd, EXT); ok(cwd, ['log', '1m']); ok(cwd, CAL); ok(cwd, mid);
    verdict(cwd, 'PARK', 5); assert.equal(run(cwd, WIN).status, 4);
    const next = join(cwd, 'negative'); await mkdir(next);
    ok(next, INIT); ok(next, CAL); ok(next, mid); ok(next, EXT); ok(next, ['log', '1m']); ok(next, CAL);
    ok(next, negative); verdict(next, 'DROP', 1);
  });
  it('no first calibration never authorizes a large apparent win', () => {
    ok(cwd, set(INIT, '--follow-up', 'none'));
    assert.match(refused(cwd, WIN), /no calibration/);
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
  it('modified calibration evidence refuses the score until the exact file is back', async () => {
    await writeFile(join(cwd, 'cal.txt'), 'controls');
    ok(cwd, set(INIT, '--follow-up', 'none'));
    ok(cwd, [...CAL, '--evidence', 'cal.txt']);
    await writeFile(join(cwd, 'cal.txt'), 'changed');
    assert.match(refused(cwd, WIN), /Evidence file changed: cal\.txt.*Nothing was recorded/);
    await writeFile(join(cwd, 'cal.txt'), 'controls');
    ok(cwd, WIN); verdict(cwd, 'KEEP', 0);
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
    const original = await readFile(join(cwd, 'trialfuse.json'), 'utf8');
    const next = join(cwd, 'new'); await mkdir(next);
    ok(next, [...INIT, '--previous', '../trialfuse.json', '--reopen-reason', 'New representative incident'],
    );
    const linked = await state(next);
    assert.equal(linked.contract.parent.contractHash, JSON.parse(original).contractHash);
    assert.equal(linked.contract.parent.verdict, 'PARK');
    assert.equal(linked.contract.parent.reopenReason, 'New representative incident');
    assert.equal(await readFile(join(cwd, 'trialfuse.json'), 'utf8'), original);
  });
  it('invalid saved exposure and modified frozen validity fields fail closed', async () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, mid);
    const original = await state(cwd);
    const changed = structuredClone(original);
    changed.contract.minExposure = 1;
    await writeFile(join(cwd, 'trialfuse.json'), JSON.stringify(changed));
    assert.equal(run(cwd, ['check']).status, 4);
    const broken = structuredClone(original);
    broken.results[0].completed = 21;
    await writeFile(join(cwd, 'trialfuse.json'), JSON.stringify(broken));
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
    await writeFile(join(cwd, 'trialfuse.json'), JSON.stringify(modified));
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
    ok(cwd, [...INIT, '--deadline', '2999-01-01']);
    // init refuses a past deadline, so age the contract on disk.
    const aged = await state(cwd); aged.contract.deadline = '2000-01-01'; aged.contractHash = hashContract(aged.contract);
    await writeFile(join(cwd, 'trialfuse.json'), JSON.stringify(aged));
    verdict(cwd, 'PARK', 5);
    assert.equal(run(cwd, WIN).status, 4);
    const second = join(cwd, 'new'); await mkdir(second);
    ok(second, INIT); ok(second, CAL); ok(second, mid);
    const altered = await state(second); altered.results[0].observedValidity = 'INVALID';
    await writeFile(join(second, 'trialfuse.json'), JSON.stringify(altered));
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
    ok(cwd, [...EXT, '--hours', '1', '--usd', '1']); ok(cwd, ['log', '1m']); ok(cwd, CAL); ok(cwd, WIN);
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

  it('explains exact time comparisons below, at and above the ratio boundary', async () => {
    for (const [time, relation, action, code, status] of [
      ['14.99999', '<', 'INCONCLUSIVE', 3, 'met'],
      ['15', '=', 'INCONCLUSIVE', 3, 'met'],
      ['15.00001', '>', 'DROP', 1, 'exceeded'],
    ]) {
      const dir = join(cwd, time); await mkdir(dir);
      ok(dir, INIT); ok(dir, CAL);
      ok(dir, set(set(WIN, '--with-it', '72'), '--with-it-time', time));
      const check = verdict(dir, action, code);
      assert.ok(check.stdout.includes(`Time ratio: ${time} / 10 ${relation} 1.5x (${status}).`), check.stdout);
      assert.doesNotMatch(check.stdout, /measured overhead 1\.5x/);
      const r = JSON.parse(ok(dir, ['receipt']).stdout);
      assert.ok(r.display.comparisons.includes(`Time ratio: ${time} / 10 ${relation} 1.5x (${status}).`));
      assert.match(r.trial.reason, /measured overhead 1\.5x/); // original persisted reason unchanged
      assert.doesNotMatch(r.display.trialReason, /measured overhead/);
    }
  });

  it('separates exact cost-only, absolute, and zero-baseline guardrails', async () => {
    ok(cwd, INIT); ok(cwd, CAL);
    ok(cwd, [...set(set(WIN, '--with-it', '72'), '--with-it-time', '10'),
      '--baseline-usd', '1', '--with-it-usd', '1.51']);
    const cost = verdict(cwd, 'DROP', 1).stdout;
    assert.match(cost, /Time ratio: 10 \/ 10 < 1\.5x \(met\)/);
    assert.match(cost, /Cost ratio: \$1\.51 \/ \$1 > 1\.5x \(exceeded\)/);

    const absolute = join(cwd, 'absolute'); await mkdir(absolute);
    ok(absolute, [...INIT, '--max-trial-time', '11', '--max-trial-usd', '1']);
    ok(absolute, CAL);
    ok(absolute, [...set(set(set(WIN, '--with-it', '72'), '--baseline-time', '0'), '--with-it-time', '11'),
      '--baseline-usd', '0', '--with-it-usd', '1.01']);
    const capped = verdict(absolute, 'DROP', 1).stdout;
    assert.match(capped, /Time ratio: not applicable \(zero baseline; absolute cap applies\)/);
    assert.match(capped, /Time absolute: 11 = 11 \(met\)/);
    assert.match(capped, /Cost ratio: not applicable \(zero baseline; absolute cap applies\)/);
    assert.match(capped, /Cost absolute: \$1\.01 > \$1 \(exceeded\)/);

    const ratioAndAbsolute = join(cwd, 'ratio-plus-cap'); await mkdir(ratioAndAbsolute);
    ok(ratioAndAbsolute, [...INIT, '--max-trial-time', '11']);
    ok(ratioAndAbsolute, CAL);
    ok(ratioAndAbsolute, set(WIN, '--with-it', '72'));
    const cappedTime = verdict(ratioAndAbsolute, 'DROP', 1).stdout;
    assert.match(cappedTime, /Time ratio: 12 \/ 10 < 1\.5x \(met\)/);
    assert.match(cappedTime, /Time absolute: 12 > 11 \(exceeded\)/);
  });

  it('explains cost ratios with zero baseline and no absolute cap without pretending 0/0 is a ratio', async () => {
    ok(cwd, INIT); ok(cwd, CAL);
    ok(cwd, [...set(WIN, '--with-it', '72'), '--baseline-usd', '0', '--with-it-usd', '0']);
    assert.match(verdict(cwd, 'INCONCLUSIVE', 3).stdout, /Cost ratio: undefined \(\$0 \/ \$0\); no increase \(met\)/);
    const positive = join(cwd, 'positive'); await mkdir(positive);
    ok(positive, INIT); ok(positive, CAL);
    ok(positive, [...set(WIN, '--with-it', '72'), '--baseline-usd', '0', '--with-it-usd', '0.01']);
    assert.match(verdict(positive, 'DROP', 1).stdout, /Cost ratio: undefined \(\$0\.01 \/ \$0\); positive increase \(exceeded\)/);
  });

  it('refuses a misspelled frozen absolute cap instead of accepting a winning result without it', async () => {
    const typo = run(cwd, [...INIT, '--max-trial-tme', '11']);
    assert.equal(typo.status, 4, typo.stdout + typo.stderr);
    assert.match(typo.stderr, /Unknown flag.*--max-trial-tme/);
    await assert.rejects(readFile(join(cwd, 'trialfuse.json')), { code: 'ENOENT' });
    ok(cwd, [...INIT, '--max-trial-time', '11']);
    assert.equal((await state(cwd)).contract.maxTrialTime, 11);
    ok(cwd, CAL); ok(cwd, WIN);
    verdict(cwd, 'INCONCLUSIVE', 3);
  });

  it('receipt is a read-only preview at an exact cap and cannot invalidate completed proof', async () => {
    ok(cwd, INIT); ok(cwd, CAL); ok(cwd, ['log', '2', '--usd', '1']);
    const path = join(cwd, 'trialfuse.json');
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
