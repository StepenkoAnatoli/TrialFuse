// Problems met in the first real use of v2 (see docs/DECISIONS.md, item 8).
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { main } from '../src/cli.js';
import { formatMinutes, fromMinutes, minutesFromStored, parseHourMinutes, withLock } from '../src/store.js';
import { logFirst } from './log-first.js';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'trialfuse.js');
const INIT = ['init', '--version', '2', '--project', 'Demo', '--question', 'Q?', '--proof', 'P', '--test', 'T',
  '--metric', 'points', '--direction', 'higher', '--min-gain', '15', '--too-small', '5', '--max-overhead', '1.5',
  '--aggregation', 'one pair', '--require-cost', 'no', '--max-score', '100', '--max-hours', '2', '--max-usd', '0',
  '--max-extend-hours', '1', '--max-extend-usd', '0', '--max-extend-days', '0', '--drop-if', 'harm',
  '--scope', 's', '--baseline-method', 'b', '--validity-checks', 'v', '--opportunity', 'o', '--min-exposure', '1',
  '--require-evidence', 'no', '--follow-up', 'f', '--reopen-when', 'r', '--next-investment', 'n'];
const set = (args, flag, value) => args.map((x, i) => args[i - 1] === flag ? value : x);

let cwd;
// Registered in each suite: Node 20.0.0 runs file-level hooks once, not per test.
function freshFolder() {
  beforeEach(async () => { cwd = await mkdtemp(join(tmpdir(), 'trialfuse-use-')); });
  afterEach(async () => { await rm(cwd, { recursive: true, force: true }); });
}
const run = (args) => { logFirst(BIN, cwd, args); return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' }); };
const ok = (args) => { const r = run(args); assert.equal(r.status, 0, r.stdout + r.stderr); return r; };
const state = async () => JSON.parse(await readFile(join(cwd, 'trialfuse.json'), 'utf8'));

describe('hours and minutes', () => {
  freshFolder();
  it('logs minutes that are not finite decimal hours and counts them exactly', async () => {
    ok(INIT);
    assert.equal(ok(['log', '7m']).stdout, 'Logged 7m.\n');
    assert.equal(ok(['log', '1h31m']).stdout, 'Logged 1h31m.\n');
    assert.equal(ok(['log', '0.05']).stdout, 'Logged 0.05h.\n');
    assert.equal(run(['check']).status, 2);
    assert.equal(JSON.parse(ok(['receipt']).stdout).spent.minutes, 101);
    ok(['log', '19m']);
    assert.match(run(['check']).stdout, /^PARK$/m, '120 of 120 minutes is the exact cap');
  });

  it('keeps refusing inexact or malformed hours, and names the minute form', async () => {
    ok(INIT);
    for (const bad of ['0.12', '0.116667']) assert.match(run(['log', bad]).stderr, /too precise.*7m or 1h30m/);
    for (const bad of ['0:07', '7 m', 'm', 'h', '1m1h', '01m', '1.5h', '0m']) assert.equal(run(['log', bad]).status, 4, bad);
    assert.equal((await state()).spend.length, 0);
  });

  it('takes the same forms for frozen and extension limits', async () => {
    ok(set(set(INIT, '--max-hours', '50m'), '--max-extend-hours', '10m'));
    ok(['log', '1m']);
    ok(['calibrate', '--status', 'fail', '--note', 'n']);
    assert.match(run(['extend', '--eligible', 'yes', '--reason', 'r', '--hours', '11m']).stderr, /cannot exceed/);
    ok(['extend', '--eligible', 'yes', '--reason', 'r', '--hours', '10m']);
    ok(['log', '58m']);
    assert.equal(run(['check']).status, 3);
    ok(['log', '1m']);
    assert.equal(run(['check']).status, 5);
  });

  it('shows minute limits exactly, never as rounded hours', async () => {
    ok(set(set(INIT, '--max-hours', '50m'), '--max-extend-hours', '10m'));
    assert.match(run(['check']).stdout, /Budget growth: hours 50m \(unchanged\)/);
    ok(['log', '49m']);
    ok(['calibrate', '--status', 'fail', '--note', 'n']);
    assert.match(run(['extend', '--eligible', 'yes', '--reason', 'r', '--hours', '11m']).stderr, /frozen max of 10m\./);
    assert.match(ok(['extend', '--eligible', 'yes', '--reason', 'r', '--hours', '10m']).stdout, /Budget now: hours 1,/);
    assert.match(run(['check']).stdout, /hours 50m → 1 \(\+10m\)/);
    ok(['log', '12m']);
    assert.match(run(['check']).stdout, /hours budget exceeded \(1h1m\/1\)/);
  });

  it('refuses amounts too large to store exactly before writing anything', async () => {
    const v1 = INIT.slice(0, INIT.indexOf('--scope')).filter((x, i, a) => x !== '--version' && a[i - 1] !== '--version');
    ok(v1);
    const before = await readFile(join(cwd, 'trialfuse.json'), 'utf8');
    for (const big of ['200000000000000', '200000000000000h', '9007199254740993m', '1000000000000000']) {
      assert.match(run(['log', big]).stderr, /too large to store exactly/, big);
    }
    assert.equal(await readFile(join(cwd, 'trialfuse.json'), 'utf8'), before);
    assert.equal(run(['check']).status, 2);
    await rm(join(cwd, 'trialfuse.json'));
    assert.equal(run(set(v1, '--max-hours', '200000000000000')).status, 4);
    assert.equal(run(['check']).status, 4);
  });

  it('still reads huge hours that an earlier version stored', () => {
    assert.equal(minutesFromStored(1e15, 'x'), 6e16);
    assert.equal(minutesFromStored(2e14, 'x'), 1.2e16);
    for (const m of [2 ** 50, 2 ** 50 - 1, 2 ** 50 - 7]) assert.equal(minutesFromStored(fromMinutes(m), 'x'), m);
  });

  it('round-trips every whole minute and rejects any other stored value', () => {
    for (let m = 0; m <= 6000; m += 1) assert.equal(minutesFromStored(JSON.parse(JSON.stringify(fromMinutes(m))), 'x'), m);
    for (const bad of [0.12, 0.116667, -1, NaN, Infinity, 1e-9, '1', null]) assert.throws(() => minutesFromStored(bad, 'x'));
    assert.equal(parseHourMinutes('2h', 'x'), 120);
    for (const [m, text] of [[0, '0'], [3, '0.05'], [120, '2'], [90, '1.5'], [61, '1h1m'], [10, '10m'], [-10, '-10m']]) assert.equal(formatMinutes(m), text);
  });
});

describe('folders without hard links', () => {
  freshFolder();
  // Loaded into the CLI process: hard links fail as they do in a synced folder.
  const NO_LINKS = `const fs = require('node:fs');
fs.promises.link = async () => { throw Object.assign(new Error('operation not supported'), { code: 'ENOTSUP' }); };
require('node:module').syncBuiltinESMExports();\n`;
  const preload = async () => { await writeFile(join(cwd, 'no-links.cjs'), NO_LINKS); };
  const start = (args) => new Promise((resolve) => {
    const child = spawn(process.execPath, ['--require', './no-links.cjs', BIN, ...args], { cwd });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (status) => resolve({ status, err }));
  });

  it('runs a contract there and never overwrites an existing one', async () => {
    await preload();
    const first = await start(INIT);
    assert.equal(first.status, 0, first.err);
    const frozen = await readFile(join(cwd, 'trialfuse.json'), 'utf8');
    const again = await start(INIT);
    assert.equal(again.status, 4);
    assert.match(again.err, /already exists/);
    assert.equal(await readFile(join(cwd, 'trialfuse.json'), 'utf8'), frozen);
    assert.equal((await start(['check'])).status, 2);
    assert.deepEqual((await readdir(cwd)).sort(), ['no-links.cjs', 'trialfuse.json']);
  });

  it('leaves no empty or partial contract when init is interrupted', async () => {
    // The process dies at the step that would make trialfuse.json appear.
    const dying = `${NO_LINKS}const path = require('node:path');
const isState = (p) => path.basename(String(p)) === 'trialfuse.json';
const { open } = fs.promises;
fs.promises.open = async (p, ...rest) => { const h = await open(p, ...rest); if (isState(p) && rest[0] === 'wx') process.exit(9); return h; };
fs.promises.rename = async (from, to) => { if (isState(to)) process.exit(9); };
require('node:module').syncBuiltinESMExports();\n`;
    await writeFile(join(cwd, 'no-links.cjs'), dying);
    assert.equal((await start(INIT)).status, 9);
    assert.ok(!(await readdir(cwd)).includes('trialfuse.json'));
    await preload();
    assert.equal((await start(INIT)).status, 0);
    assert.equal((await start(['check'])).status, 2);
  });

  it('retries a transient Windows EPERM only on exclusive lock creation', async () => {
    ok(INIT);
    const busy = `${NO_LINKS}
Object.defineProperty(process, 'platform', {value: 'win32'});
const open = fs.promises.open;
let busy = true;
fs.promises.open = async (file, flags, ...rest) => {
  if (busy && flags === 'wx' && String(file).endsWith('trialfuse.json.lock')) {
    busy = false;
    throw Object.assign(new Error('lock deletion pending'), { code: 'EPERM' });
  }
  return open(file, flags, ...rest);
};
require('node:module').syncBuiltinESMExports();`;
    await writeFile(join(cwd, 'no-links.cjs'), busy);
    const result = await start(['log', '1m']);
    assert.equal(result.status, 0, result.err);
    assert.equal((await state()).spend.length, 1);
  });

  it('never retries a command that reports EEXIST after acquiring the lock', async () => {
    let calls = 0;
    const error = Object.assign(new Error('command failed'), { code: 'EEXIST' });
    await assert.rejects(withLock(cwd, async () => {
      if (++calls === 1) throw error;
    }), error);
    assert.equal(calls, 1);
    assert.deepEqual(await readdir(cwd), []);
  });

  it('still lets one command write at a time', async () => {
    await preload();
    assert.equal((await start(INIT)).status, 0);
    const logs = await Promise.all(Array.from({ length: 6 }, () => start(['log', '0.1'])));
    for (const log of logs) assert.equal(log.status, 0, log.err);
    assert.equal((await state()).spend.length, 6);
  });
});

describe('init prompts', () => {
  freshFolder();
  // Answers by prompt label; an array gives one answer per time it is asked.
  async function prompted(flags, answers) {
    const stdin = Object.assign(new PassThrough(), { isTTY: true });
    const stdout = new PassThrough();
    let shown = '';
    let seen = 0;
    const asked = [];
    stdout.on('data', (chunk) => {
      shown += chunk;
      const label = /(?:^|\n)([^\n]+): $/.exec(shown.slice(seen))?.[1];
      if (!label) return;
      seen = shown.length;
      asked.push(label);
      const key = Object.keys(answers).find(k => label.startsWith(k));
      const answer = key === undefined ? 'text' : Array.isArray(answers[key]) ? answers[key].shift() : answers[key];
      setImmediate(() => stdin.write(`${answer}\n`));
    });
    let stderr = '';
    const status = await main(['init', ...flags], { stdin, stdout, stderr: { write: (s) => { stderr += s; } }, cwd });
    return { status, shown, stderr, asked };
  }
  const ANSWERS = () => ({
    'Metric direction': 'higher', 'Minimum gain': '2', 'Gain at or below': '0', 'Maximum overhead': '1',
    'Require a cost': 'no', 'Minimum possible': '', 'Maximum possible': '3', Deadline: '', 'Max hours': '3',
    'Max money': '0', 'Max extra hours': '0', 'Max extra USD': '0', 'Max extra days': '0',
    'Gain too small': 'gain', 'Minimum completed': '3', 'Require evidence': 'yes',
  });

  it('asks a wrong answer again and keeps the others', async () => {
    const r = await prompted(['--version', '2'], { ...ANSWERS(),
      'Metric direction': ['up', 'higher'], 'Minimum gain': ['two', '0', '2'], 'Gain at or below': ['3', '0'],
      'Maximum possible': ['1', '3'], 'Max hours': ['', '0.12', '7m'], 'Minimum completed': ['1.5', '3'],
      'Gain too small': ['any', 'gain'], 'Require evidence': ['maybe', 'yes'] });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.shown, /Minimum gain must be a finite decimal\. Try again\./);
    const { contract } = await state();
    assert.equal(contract.minGain, 2);
    assert.equal(contract.dropMode, 'gain');
    assert.equal(minutesFromStored(contract.maxHours, 'x'), 7);
    assert.equal(r.asked.filter(l => l.startsWith('Project name')).length, 1);
  });

  it('asks v2 for the DROP mode, both when left empty, and does not ask v1', async () => {
    const v2 = await prompted(['--version', '2'], { ...ANSWERS(), 'Gain too small': '' });
    assert.equal(v2.status, 0, v2.stderr);
    assert.ok(v2.asked.some(l => l.startsWith('Gain too small')));
    assert.equal((await state()).contract.dropMode, 'both');
    await rm(join(cwd, 'trialfuse.json'));
    const v1 = await prompted([], ANSWERS());
    assert.equal(v1.status, 0, v1.stderr);
    assert.ok(!v1.asked.some(l => l.startsWith('Gain too small')));
  });

  it('waits for the other answer before checking two together', async () => {
    const signed = await prompted(['--version', '2', '--max-score', '-1'], { ...ANSWERS(), 'Minimum possible': ['', '-1', '-10'] });
    assert.equal(signed.status, 0, signed.stderr);
    assert.equal((await state()).contract.minScore, -10);
    await rm(join(cwd, 'trialfuse.json'));
    const gain = await prompted(['--version', '2', '--too-small', '5', '--max-score', '10', '--min-score', '0', '--drop-mode', 'gain'],
      { ...ANSWERS(), 'Minimum gain': ['3', '5', '11', '6'] });
    assert.equal(gain.status, 0, gain.stderr);
    assert.equal((await state()).contract.minGain, 6);
  });

  it('stops before the first question for a bad flag or an existing contract', async () => {
    for (const flags of [['--version', '2', '--min-gain', 'two'], ['--version', '2', '--previous', 'missing/trialfuse.json', '--reopen-reason', 'r'],
      ['--version', '2', '--max-trial-time', '-1'], ['--scope', 's']]) {
      const bad = await prompted(flags, ANSWERS());
      assert.equal(bad.status, 4, flags.join(' '));
      assert.deepEqual(bad.asked, []);
    }
    await writeFile(join(cwd, 'trialfuse.json'), '{}');
    const existing = await prompted(['--version', '2'], ANSWERS());
    assert.equal(existing.status, 4);
    assert.match(existing.stderr, /already exists/);
    assert.deepEqual(existing.asked, []);
  });
});

// Problems met while fifty Blood bugs each had a contract (docs/DECISIONS.md, item 10).
describe('what fifty contracts showed', () => {
  freshFolder();
  const EVIDENCE = set(INIT, '--require-evidence', 'yes');
  const SCORE = ['result', '--baseline', '50', '--with-it', '80', '--baseline-time', '10', '--with-it-time', '11',
    '--used', 'yes', '--validity', 'valid', '--validity-reason', 'r', '--assigned', '1', '--completed', '1', '--note', 'n'];

  it('refuses a passing calibration without its required evidence instead of using up the attempt', async () => {
    ok(EVIDENCE);
    const refused = run(['calibrate', '--status', 'pass', '--note', 'n']);
    assert.equal(refused.status, 4);
    assert.match(refused.stderr, /--evidence FILE/);
    assert.equal((await state()).results.length, 0);
    await writeFile(join(cwd, 'proof.txt'), 'proof');
    ok(['calibrate', '--status', 'pass', '--note', 'n', '--evidence', 'proof.txt']);
    ok([...SCORE, '--evidence', 'proof.txt']);
    assert.equal(run(['check']).status, 0);
  });

  it('says at once when a recorded result is INVALID, and why', () => {
    ok(INIT);
    ok(['calibrate', '--status', 'pass', '--note', 'n']);
    assert.match(ok(set(SCORE, '--used', 'no')).stdout, /^Trial: INVALID; Tool not used.*attempt is used\.$/m);
    ok(['extend', '--eligible', 'yes', '--reason', 'r']);
    ok(['calibrate', '--status', 'pass', '--note', 'n']);
    ok(['log', '1m']);
    assert.doesNotMatch(ok(SCORE).stdout, /INVALID/);
  });

  it('refuses a deadline that has already passed, in flags and at the prompt', () => {
    for (const args of [[...INIT, '--deadline', '2020-01-01'], [...INIT.filter((x, i) => !(i === 1 || i === 2)).slice(0, INIT.indexOf('--scope') - 2), '--deadline', '2020-01-01']]) {
      const r = run(args);
      assert.equal(r.status, 4, r.stdout);
      assert.match(r.stderr, /Deadline 2020-01-01 has already passed/);
    }
    ok([...INIT, '--deadline', new Date().toISOString().slice(0, 10)]);
  });

  it('names the flag that a zero baseline time needs', () => {
    ok(INIT);
    ok(['calibrate', '--status', 'pass', '--note', 'n']);
    const r = run(set(SCORE, '--baseline-time', '0'));
    assert.equal(r.status, 4);
    assert.match(r.stderr, /--max-trial-time/);
  });

  it('ends quietly and frees the lock when the reader of its output is gone', async () => {
    ok(INIT);
    for (const command of ['check', 'receipt', 'help']) {
      const child = spawn(process.execPath, [BIN, command], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.destroy();
      let stderr = '';
      child.stderr.on('data', (d) => { stderr += d; });
      await new Promise((done) => { child.on('close', done); });
      assert.equal(stderr, '', command);
      assert.deepEqual((await readdir(cwd)), ['trialfuse.json'], command);
    }
  });

  it('names what is wrong: the flag, the existing contract, the file under its old name', async () => {
    const without = INIT.filter((x, i) => x !== '--max-overhead' && INIT[i - 1] !== '--max-overhead');
    assert.match(run(without).stderr, /Missing: --max-overhead\./);
    const v1 = INIT.filter((x, i) => i !== 1 && i !== 2).slice(0, INIT.indexOf('--scope') - 2);
    assert.match(run([...v1, '--follow-up', 'none', '--drop-mode', 'gain']).stderr, /--follow-up, --drop-mode need --version 2/);
    await writeFile(join(cwd, 'killswitch.json'), '{}');
    assert.match(run(['check']).stderr, /killswitch\.json.*[Rr]ename it to trialfuse\.json/);
    ok(INIT);
    assert.match(run(['init', '--version', '2']).stderr, /already exists/);
  });

  it('writes back logged minutes as they were typed and says "unchanged" once', () => {
    ok([...INIT, '--deadline', '2999-01-01']);
    assert.equal(ok(['log', '9m']).stdout, 'Logged 9m.\n');
    assert.equal(ok(['log', '0.05']).stdout, 'Logged 0.05h.\n');
    assert.match(run(['check']).stdout, /^Budget growth: hours 2 \(unchanged\), money \$0 \(unchanged\), deadline 2999-01-01 \(unchanged\)$/m);
  });
});
