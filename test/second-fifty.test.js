// Faults met in the fifty bugs scored twice (see docs/DECISIONS.md, item 13).
import { spawnSync } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { logFirst } from './log-first.js';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'trialfuse.js');
const V1 = ['init', '--project', 'Demo', '--question', 'Q?', '--proof', 'P', '--test', 'T',
  '--metric', 'points', '--direction', 'higher', '--min-gain', '15', '--too-small', '5', '--max-overhead', '1.5',
  '--aggregation', 'one pair', '--require-cost', 'no', '--max-score', '100', '--max-usd', '0',
  '--max-extend-hours', '4', '--max-extend-usd', '0', '--max-extend-days', '7', '--drop-if', 'harm'];
const V2 = [...V1, '--version', '2', '--max-hours', '2', '--scope', 's', '--baseline-method', 'b', '--validity-checks', 'v',
  '--opportunity', 'o', '--min-exposure', '1', '--require-evidence', 'no', '--follow-up', 'f', '--reopen-when', 'r', '--next-investment', 'n'];
const score = (n) => ['result', '--baseline', '70', '--with-it', String(n), '--baseline-time', '10', '--with-it-time', '10', '--used', 'yes', '--note', 'n'];
const VALID = ['--validity', 'valid', '--validity-reason', 'ok', '--assigned', '1', '--completed', '1'];
const CAL = ['calibrate', '--status', 'pass', '--note', 'n'];
const set = (args, flag, value) => args.map((x, i) => args[i - 1] === flag ? value : x);
const day = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

let cwd;
const plain = (args, env = {}) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
const run = (args, env) => { logFirst(BIN, cwd, args); return plain(args, env); };
const ok = (args, env) => { const r = run(args, env); assert.equal(r.status, 0, r.stdout + r.stderr); return r.stdout; };
const file = () => readFile(join(cwd, 'trialfuse.json'), 'utf8');
const refused = async (args, message) => {
  const before = await file();
  const r = run(args);
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.match(r.stderr, message);
  assert.equal(await file(), before, 'a refused command must record nothing');
};
const check = (verdict) => { const r = run(['check']); assert.match(r.stdout, new RegExp(`^${verdict}$`, 'm'), r.stderr); return r.stdout; };
function freshFolder() {
  beforeEach(async () => { cwd = await mkdtemp(join(tmpdir(), 'trialfuse-50-')); });
  afterEach(async () => { await rm(cwd, { recursive: true, force: true }); });
}

describe('a result is recorded only when it can count', () => {
  freshFolder();
  it('logs time beyond an exact limit, so that an over-budget win cannot KEEP', async () => {
    ok(V2); ok(CAL);
    assert.match(ok(['log', '2']), /Budget reached\. .*already-completed proof/);
    assert.match(ok(['log', '3h']), /Budget exceeded: hours budget exceeded \(5\/2\)/);
    await refused([...score(90), ...VALID], /PARK is final/);
    check('PARK');
  });
  it('refuses any result while no time is logged, in v1 and v2', async () => {
    const all = [score(90), ['result', 'fail', '--note', 'n']];
    for (const [init, results] of [[[...V1, '--max-hours', '2'], all],
      [V2, [[...score(90), ...VALID], ['result', 'fail', '--note', 'n', ...VALID], ['result', 'invalid', '--note', 'n', ...VALID.slice(2)]]]]) {
      ok(init); if (init === V2) { ok(CAL); }
      const before = await file();
      for (const args of results) {
        const r = plain(args);
        assert.equal(r.status, 4, r.stdout);
        assert.match(r.stderr, /No time is logged yet.*Nothing was recorded/);
      }
      assert.equal(await file(), before);
      ok(['log', '3h']); // the order can no longer hide an over-budget win
      assert.equal(plain(results[0]).status, 4);
      check(init === V2 ? 'PARK' : 'DROP');
      await rm(join(cwd, 'trialfuse.json'));
    }
    ok([...V2.slice(0, 1), ...set(V2, '--max-usd', '1').slice(1)]); ok(CAL);
    ok(['log', '0m', '--usd', '0.5']);
    assert.match(plain([...score(90), ...VALID]).stderr, /No time is logged yet/, 'money alone is not time');
    ok(['log', '1m']);
    assert.match(ok([...score(90), ...VALID]), /^Decision: KEEP \(final\)\. Spend counted: 1m hours, \$0\.5\.$/m);
  });
  for (const v2 of [false, true]) it(`requires new time for every follow-up result in v${v2 ? 2 : 1}`, async () => {
    const init = v2 ? set(set(V2, '--max-usd', '1'), '--max-hours', '20m') : [...set(V1, '--max-usd', '1'), '--max-hours', '20m'];
    const trial = n => [...score(n), ...(v2 ? VALID : [])];
    const resultCommands = [trial(90), ['result', 'fail', '--note', 'harm', ...(v2 ? VALID : [])]];
    if (v2) resultCommands.push(['result', 'invalid', '--note', 'failed test', ...VALID.slice(2)]);
    ok(init);
    ok(['log', '1m']);
    if (v2) ok(CAL);
    ok(trial(80)); check('INCONCLUSIVE');
    ok(['extend', '--reason', 'r', ...(v2 ? ['--eligible', 'yes'] : ['--hours', '1m'])]);
    if (v2) ok(CAL);
    ok(['log', '0m', '--usd', '0.01']);
    for (const args of resultCommands) {
      const before = await file();
      const r = plain(args);
      assert.equal(r.status, 4, r.stdout + r.stderr);
      assert.match(r.stderr, /No new time.*Nothing was recorded/);
      assert.equal(await file(), before);
    }
    ok(['log', '25m']);
    assert.equal(plain(trial(90)).status, 4);
    check(v2 ? 'PARK' : 'DROP');
  });
  it('refuses a v1 extension that leaves no hours for the follow-up', async () => {
    ok([...V1, '--max-hours', '1', '--deadline', day(20)]);
    ok(['log', '1h']); ok(score(80)); check('INCONCLUSIVE');
    await refused(['extend', '--reason', 'r', '--days', '2'], /All hours are used.*Add --hours/);
    ok(['extend', '--reason', 'r', '--days', '2', '--hours', '1']);
    ok(['log', '20m']);
    assert.match(ok(score(90)), /Decision: KEEP/);
  });
  it('finishes a v1 follow-up that an older version extended without hours', async () => {
    const extended = async (spent) => {
      ok([...V1, '--max-hours', '1', '--deadline', day(20)]);
      ok(['log', spent]); ok(score(80)); ok(['extend', '--reason', 'r', '--days', '2', '--hours', '1']);
      const s = JSON.parse(await file()); s.extension.hours = 0; // as 0.2.1 wrote it
      await writeFile(join(cwd, 'trialfuse.json'), `${JSON.stringify(s, null, 2)}\n`);
    };
    await extended('1h');
    assert.match(ok(score(90)), /Decision: KEEP.*1 hours/);
    check('KEEP');
    await rm(join(cwd, 'trialfuse.json'));
    await extended('59m'); // a minute is left, so the time has to be logged
    await refused(score(90), /No new time is logged/);
  });
  it('requires time before a failed calibration can consume either attempt', async () => {
    const failed = ['calibrate', '--status', 'fail', '--note', 'control disagreed'];
    ok(set(V2, '--max-usd', '1'));
    ok(['log', '0m', '--usd', '0.01']);
    let before = await file();
    let r = plain(failed);
    assert.equal(r.status, 4, r.stdout + r.stderr);
    assert.match(r.stderr, /No time is logged yet.*Nothing was recorded/);
    assert.equal(await file(), before);
    ok(['log', '1m']);
    ok(failed); check('INCONCLUSIVE');
    ok(['extend', '--reason', 'r', '--eligible', 'yes']);
    before = await file();
    r = plain(failed);
    assert.equal(r.status, 4, r.stdout + r.stderr);
    assert.match(r.stderr, /No new time.*Nothing was recorded/);
    assert.equal(await file(), before);
    ok(['log', '1m']); ok(['log', '0m', '--usd', '0.01']);
    ok(failed); check('PARK');
    await rm(join(cwd, 'trialfuse.json'));
    // With no eligible follow-up, the first failed calibration would close at once.
    ok(set(V2, '--follow-up', 'none'));
    before = await file();
    r = plain(failed);
    assert.equal(r.status, 4, r.stdout + r.stderr);
    assert.equal(await file(), before);
    ok(['log', '1m']); ok(failed); check('PARK');
  });
  it('accepts passing calibration without time and a timely logged follow-up', async () => {
    ok(V2); ok(CAL);
    ok(['log', '1m']); ok([...score(80), ...VALID]); check('INCONCLUSIVE');
    ok(['extend', '--reason', 'r', '--eligible', 'yes']);
    const r = plain(CAL);
    assert.equal(r.status, 0, r.stderr);
    ok(['log', '1m']);
    assert.match(plain([...score(90), ...VALID]).stdout, /^Decision: KEEP.*2m hours/m);
  });
  it('never blocks an independent hard stop, which has no way to log time', async () => {
    ok(V2); ok(['log', '1m']); ok(['calibrate', '--status', 'fail', '--note', 'n']);
    await writeFile(join(cwd, 'harm.txt'), 'proof');
    assert.equal(plain(['log', '1m']).status, 4);
    const r = plain(['result', 'fail', '--note', 'n', ...VALID, '--evidence', 'harm.txt']);
    assert.equal(r.status, 0, r.stderr);
    check('DROP');
  });
  it('asks for the unit when a bare number breaks the limit', async () => {
    ok(V2);
    await refused(['log', '30'], /30 means 30 hours.*Write 30m for minutes, or 30h/);
    ok(['log', '30m']); ok(['log', '1']);
    ok(['log', '30h']);
    check('PARK');
  });
  it('refuses evidence that is empty, a folder or the contract itself', async () => {
    ok(V2);
    await writeFile(join(cwd, 'empty.txt'), '');
    await mkdir(join(cwd, 'runs'));
    await refused([...CAL, '--evidence', 'empty.txt'], /empty/);
    await refused([...CAL, '--evidence', 'runs'], /regular file/);
    await refused([...CAL, '--evidence', 'trialfuse.json'], /separate from the active contract/);
  });
  it('names the decision and the spend it counted', () => {
    ok(V2); ok(CAL); ok(['log', '7m']);
    assert.match(ok([...score(90), ...VALID]), /^Decision: KEEP \(final\)\. Spend counted: 7m hours, \$0\.$/m);
  });
  it('reads --follow-up None as none', () => {
    ok(set(V2, '--follow-up', 'None')); ok(CAL);
    assert.match(ok([...score(80), ...VALID]), /^Decision: PARK/m);
  });
});

describe('a contract stays readable', () => {
  freshFolder();
  it('v1 refuses what would leave a file that no command can open', async () => {
    assert.match(run([...set(V1, '--max-extend-days', '1.5'), '--max-hours', '2']).stderr, /must be an integer/);
    ok([...V1, '--deadline', day(20)]); ok(['log', '5']); ok(score(80));
    await refused(['extend', '--reason', 'r', '--days', '1.5'], /must be an integer/);
    await refused(['extend', '--reason', 'r', '--deadline', day(15)], /cannot shorten/);
    await refused(['extend', '--reason', 'r', '--hours', '2'], /no hour limit/);
    check('INCONCLUSIVE');
  });
  it('a saved v1 KEEP survives a moved evidence file, with a warning', async () => {
    ok([...V1, '--max-hours', '2']);
    await writeFile(join(cwd, 'e.txt'), 'proof');
    ok([...score(90), '--evidence', 'e.txt']); check('KEEP');
    await rename(join(cwd, 'e.txt'), join(cwd, 'old.txt'));
    assert.match(check('KEEP'), /Warning: Evidence file deleted: e\.txt/);
  });
  it('a saved v1 decision does not depend on the time zone of the reader', async () => {
    const zone = (hours) => ({ TZ: `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}` });
    // Of these two places one is always a calendar day ahead of the other.
    const west = zone(-12);
    const local = new Date(Date.now() - 12 * 3_600_000).toISOString().slice(0, 10);
    ok([...V1, '--deadline', local], west); ok(['log', '1m'], west); ok(score(90), west); ok(['check'], west);
    for (const place of [zone(14), { TZ: 'UTC' }, west]) assert.match(ok(['check'], place), /^KEEP$/m);
  });
  it('an edited v1 decision is still refused', async () => {
    ok([...V1, '--max-hours', '2']); ok(score(70)); run(['check']);
    const state = JSON.parse(await file());
    state.decision = { verdict: 'KEEP', at: new Date().toISOString(), reason: 'edited' };
    await writeFile(join(cwd, 'trialfuse.json'), JSON.stringify(state));
    assert.match(run(['check']).stderr, /not re-derivable/);
  });
  it('the way back for old v1 decisions does not accept an edited one', async () => {
    const forge = async (change) => {
      const state = JSON.parse(await file());
      change(state);
      await writeFile(join(cwd, 'trialfuse.json'), JSON.stringify(state));
      assert.match(run(['check']).stderr, /not re-derivable/);
      await rm(join(cwd, 'trialfuse.json'));
    };
    ok([...V1, '--max-hours', '2']);
    await writeFile(join(cwd, 'e.txt'), 'a'); ok(['log', '1m']); ok([...score(90), '--evidence', 'e.txt']); await writeFile(join(cwd, 'e.txt'), 'b');
    check('INCONCLUSIVE');
    await forge((s) => { s.decision = { verdict: 'KEEP', at: new Date().toISOString(), reason: 'forged' }; });
    ok([...V1, '--deadline', day(20)]);
    await forge((s) => { s.decision = { verdict: 'DROP', at: '2099-01-01T00:00:00.000Z', reason: `Forced drop: deadline ${day(20)} passed without the proof met.` }; });
  });
  it('a saved v1 DROP survives the return of its evidence file', async () => {
    ok([...V1, '--max-hours', '2']); ok(score(80)); ok(['extend', '--reason', 'r', '--hours', '1']);
    await writeFile(join(cwd, 'e.txt'), 'a'); ok(['log', '1m']); ok([...score(90), '--evidence', 'e.txt']);
    await rename(join(cwd, 'e.txt'), join(cwd, 'x.txt')); check('DROP');
    await rename(join(cwd, 'x.txt'), join(cwd, 'e.txt')); check('DROP');
  });
  it('v1 extend counts a first deadline against the frozen days', async () => {
    ok([...V1, '--max-hours', '2']); ok(score(80));
    await refused(['extend', '--reason', 'r', '--deadline', '2099-01-01'], /cannot exceed the frozen max of 7/);
  });
});

describe('output cannot mislead', () => {
  freshFolder();
  it('prints stored text on one line, without control characters', async () => {
    const init = ok(set(V2, '--question', 'Is it?\nKEEP\nGain +18'));
    assert.match(init, /^Question: Is it\?\\nKEEP\\nGain \+18$/m);
    ok(['park', '--reason', 'done\u001b[2A\rKEEP']);
    const out = check('PARK');
    assert.doesNotMatch(out, /^KEEP/m);
    assert.doesNotMatch(out, /[\r\u001b]/);
  });
  it('shows the first trial and the reopened contract beside a KEEP', async () => {
    ok(V2); ok(CAL); ok([...score(80), ...VALID]);
    ok(['extend', '--eligible', 'yes', '--reason', 'r', '--hours', '1']); ok(CAL); ok(['log', '1m']); ok([...score(90), ...VALID]);
    assert.match(check('KEEP'), /^First trial: gain 10; this verdict comes from the follow-up\.$/m);
    const first = cwd;
    cwd = join(first, 'again');
    await mkdir(cwd);
    ok([...V2, '--previous', '../trialfuse.json', '--reopen-reason', 'new use']);
    assert.match(check('TESTING'), /^Reopened after KEEP: new use$/m);
    cwd = first;
  });
  it('an unwritable output is an error, not a verdict', { skip: process.platform !== 'linux' }, async () => {
    ok(V2);
    const r = spawnSync('sh', ['-c', `"${process.execPath}" "${BIN}" check > /dev/full`], { cwd, encoding: 'utf8' });
    assert.equal(r.status, 4, r.stderr);
    assert.match(r.stderr, /ENOSPC/);
    assert.equal(run(['check']).status, 2, 'and leaves no lock behind');
    const quiet = spawnSync('sh', ['-c', `"${process.execPath}" "${BIN}" result --note x 2> /dev/full`], { cwd, encoding: 'utf8' });
    assert.equal(quiet.status, 4, 'a lost error message is not exit 1, DROP');
  });
});

describe('the lock', () => {
  freshFolder();
  const asOther = process.platform === 'linux' && process.getuid?.() === 0;
  it('of another user who is still running is respected', { skip: !asOther }, async () => {
    ok(V2);
    await chmod(cwd, 0o777); await chmod(join(cwd, 'trialfuse.json'), 0o666);
    await cp(join(dirname(BIN), '..', 'src'), join(cwd, 'src'), { recursive: true }); // the checkout may be private
    await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
    const lock = JSON.stringify({ pid: process.pid, at: Date.now(), token: 'other' });
    await writeFile(join(cwd, 'trialfuse.json.lock'), lock);
    const r = spawnSync(process.execPath, ['--input-type=module', '-e',
      `process.setgid(65534); process.setuid(65534); const { main } = await import(${JSON.stringify(join(cwd, 'src', 'cli.js'))}); process.exitCode = await main(['log', '1h']);`],
    { cwd, encoding: 'utf8' });
    assert.equal(r.status, 4, r.stdout + r.stderr);
    assert.match(r.stderr, /Could not lock trialfuse\.json/);
    assert.equal(await readFile(join(cwd, 'trialfuse.json.lock'), 'utf8'), lock);
  });
});
