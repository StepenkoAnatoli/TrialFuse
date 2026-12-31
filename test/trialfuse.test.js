import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { hashContract } from '../src/store.js';
import { evaluate } from '../src/verdict.js';
import { logFirst } from './log-first.js';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'trialfuse.js');

const INIT = [
  'init',
  '--project', 'Demo',
  '--question', 'Does the tool beat baseline by 15 points at <=1.5x overhead?',
  '--proof', 'Gain of at least 15 points with overhead at most 1.5x',
  '--test', 'Run the cheap paired check',
  '--metric', 'points',
  '--direction', 'higher',
  '--min-gain', '15',
  '--too-small', '5',
  '--max-overhead', '1.5',
  '--aggregation', 'single paired trial; times in seconds',
  '--require-cost', 'no',
  '--max-score', '100',
  '--deadline', futureDate(14),
  '--max-hours', '16',
  '--max-usd', '5',
  '--max-extend-hours', '4',
  '--max-extend-usd', '10',
  '--max-extend-days', '7',
  '--drop-if', 'The cheap test misses the drop line',
];

const WIN = [
  'result',
  '--baseline', '70',
  '--with-it', '88',
  '--baseline-time', '10',
  '--with-it-time', '12',
  '--used', 'yes',
  '--note', 'paired cheap test',
];

const MID = [
  'result',
  '--baseline', '70',
  '--with-it', '78',
  '--baseline-time', '10',
  '--with-it-time', '12',
  '--used', 'yes',
  '--note', 'middle gain',
];

function futureDate(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function run(cwd, args) {
  logFirst(BIN, cwd, args);
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

function runAsync(cwd, args) {
  logFirst(BIN, cwd, args);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], { cwd });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

async function readState(cwd) {
  return JSON.parse(await readFile(join(cwd, 'trialfuse.json'), 'utf8'));
}

describe('trialfuse', () => {
  let cwd;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), 'trialfuse-'));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it('rejects unknown, duplicate and misplaced flags before creating or changing state', async () => {
    for (const args of [
      [...INIT, '--max-hr', '2'],
      [...INIT, '--min-gain=2'],
      [...INIT, '--minGain', '2'],
      [...INIT, '--deadline'],
      [...INIT, '--max-usd='],
      [...INIT, 'extra'],
    ]) {
      const r = run(cwd, args);
      assert.equal(r.status, 4, JSON.stringify(args) + r.stdout + r.stderr);
      assert.match(r.stderr, /Unknown flag|Duplicate flag|needs a value|Unexpected positional/);
      await assert.rejects(readFile(join(cwd, 'trialfuse.json')), { code: 'ENOENT' });
    }
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, ['log', '1m']).status, 0);
    const before = await readFile(join(cwd, 'trialfuse.json'), 'utf8');
    for (const args of [
      ['log', '1', '--ussd', '10'],
      ['log', '1', '--usd', '1', '--usd=0'],
      ['log', '1', '2'],
      ['log', '1', '--note'],
      ['check', '--baseline', '70'],
      ['receipt', 'extra'],
      ['result', 'fail', '--note', 'example', '--baseline', '99'],
      [...WIN, '--used', 'no'],
      ['check', '--bogus', '--help'],
      ['-x'],
    ]) {
      const r = run(cwd, args);
      assert.equal(r.status, 4, JSON.stringify(args) + r.stdout + r.stderr);
      assert.match(r.stderr, /Unknown (?:flag|option)|Duplicate flag|needs a value|Unexpected positional/);
      assert.equal(await readFile(join(cwd, 'trialfuse.json'), 'utf8'), before);
    }
  });

  it('accepts documented help, equals values and signed decimal score bounds', async () => {
    assert.equal(run(cwd, ['--help']).status, 0);
    assert.equal(run(cwd, ['init', '-h']).status, 0);
    assert.equal(run(cwd, ['help']).status, 0);
    assert.equal(run(cwd, ['--help', '-h']).status, 4);
    const args = INIT.map((value, i) => INIT[i - 1] === '--max-score' ? '50' : value);
    assert.equal(run(cwd, [...args, '--min-score', '-100']).status, 0);
    assert.equal((await readState(cwd)).contract.minScore, -100);
    assert.equal(run(cwd, ['log', '1', '--usd=0', '--note=--literal']).status, 0);
  });

  it('init stores a SHA-256 of the frozen contract and the original question', async () => {
    const result = run(cwd, INIT);
    assert.equal(result.status, 0, result.stderr);
    const state = await readState(cwd);
    assert.equal(state.contract.question, 'Does the tool beat baseline by 15 points at <=1.5x overhead?');
    assert.equal(state.contractHash, hashContract(state.contract));
    assert.match(state.contractHash, /^[a-f0-9]{64}$/);
    assert.equal(state.contract.aggregationReceipt, 'single paired trial; times in seconds');
    assert.equal(state.contract.maxExtendUsd, 10);
  });

  it('check prints the original question and TESTING when no result exists', () => {
    assert.equal(run(cwd, INIT).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 2);
    assert.match(result.stdout, /^Question: Does the tool beat baseline/m);
    assert.match(result.stdout, /^TESTING$/m);
  });

  it('KEEP when gain meets the minimum and overhead stays within the max', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, ['log', '2', '--usd', '1', '--note', 'cheap test']).status, 0);
    assert.equal(run(cwd, WIN).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /^KEEP$/m);
    assert.match(result.stdout, /Gain \+18 points/);
  });

  it('DROP when gain is too small and overhead exceeds the max', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '76',
      '--with-it', '79',
      '--baseline-time', '100',
      '--with-it-time', '159',
      '--used', 'yes',
      '--note', 'tiny gain, high overhead',
    ]).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^DROP$/m);
  });

  it('INCONCLUSIVE when the score sits between KEEP and DROP', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, MID).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 3);
    assert.match(result.stdout, /^INCONCLUSIVE$/m);
  });

  it('DROP is final: a later winning result is refused and check stays DROP', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, MID).status, 0);
    assert.equal(run(cwd, ['extend', '--reason', 'one follow-up', '--hours', '4', '--usd', '5']).status, 0);
    assert.equal(run(cwd, ['log', '1m']).status, 0);
    assert.equal(run(cwd, MID).status, 0);
    assert.equal(run(cwd, ['check']).status, 1);

    const third = run(cwd, WIN);
    assert.equal(third.status, 4);
    assert.match(third.stderr, /DROP is final/);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^DROP$/m);
  });

  it('result fail is final and cannot be undone by a later winning result', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, ['result', 'fail', '--note', 'drop line missed']).status, 0);
    const later = run(cwd, WIN);
    assert.equal(later.status, 4);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Drop condition hit/);
  });

  it('refuses edited criteria and does not KEEP from a lowered minGain', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, MID).status, 0);

    const state = await readState(cwd);
    state.contract.minGain = 3;
    await writeFile(join(cwd, 'trialfuse.json'), `${JSON.stringify(state, null, 2)}\n`);

    const result = run(cwd, ['check']);
    assert.equal(result.status, 4);
    assert.match(result.stderr, /Frozen criteria were edited/);
    assert.doesNotMatch(result.stdout, /^KEEP$/m);
  });

  it('refuses to regenerate a missing hash', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    const state = await readState(cwd);
    delete state.contractHash;
    await writeFile(join(cwd, 'trialfuse.json'), `${JSON.stringify(state, null, 2)}\n`);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 4);
    assert.match(result.stderr, /missing a frozen SHA-256/);
  });

  it('does not KEEP after spending past the money cap', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, ['log', '1', '--usd', '6', '--note', 'over cap']).status, 0);
    const blocked = run(cwd, WIN);
    assert.equal(blocked.status, 4);
    assert.match(blocked.stderr, /DROP is final/);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^DROP$/m);
    assert.match(result.stdout, /Forced drop/);
  });

  it('KEEP is allowed when proof is recorded exactly at the cap', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, ['log', '1', '--usd', '5', '--note', 'exactly at cap']).status, 0);
    assert.equal(run(cwd, WIN).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /^KEEP$/m);
  });

  it('preserves a timely KEEP when checked after the deadline', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, WIN).status, 0);
    const first = run(cwd, ['check']);
    assert.equal(first.status, 0);

    const state = await readState(cwd);
    const later = await evaluate(state, { now: new Date('2099-01-01'), cwd });
    assert.equal(later.verdict, 'KEEP');
  });

  it('extend is refused before INCONCLUSIVE and cannot exceed the frozen max', () => {
    assert.equal(run(cwd, INIT).status, 0);
    const early = run(cwd, ['extend', '--reason', 'too soon', '--usd', '5']);
    assert.equal(early.status, 4);
    assert.match(early.stderr, /only after the first INCONCLUSIVE/);

    assert.equal(run(cwd, MID).status, 0);
    const tooMuch = run(cwd, ['extend', '--reason', 'creep', '--usd', '11']);
    assert.equal(tooMuch.status, 4);
    assert.match(tooMuch.stderr, /frozen max/);
  });

  it('extend requires a reason, is limited to one, and check shows budget growth', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, MID).status, 0);
    const missing = run(cwd, ['extend', '--usd', '10']);
    assert.equal(missing.status, 4);
    assert.match(missing.stderr, /--reason/);

    const first = run(cwd, ['extend', '--reason', 'need a finite follow-up', '--usd', '10']);
    assert.equal(first.status, 0, first.stderr);

    const second = run(cwd, ['extend', '--reason', 'one more raise', '--usd', '5']);
    assert.equal(second.status, 4);
    assert.match(second.stderr, /limited to 1/);

    const result = run(cwd, ['check']);
    assert.match(result.stdout, /money \$5 → \$15 \(\+\$10\)/);
    assert.match(result.stdout, /1 extension/);
  });

  it('rejects missing overhead measurements and does not treat $0 to $0 as a free win', () => {
    assert.equal(run(cwd, INIT).status, 0);
    const missingTime = run(cwd, [
      'result',
      '--baseline', '70',
      '--with-it', '88',
      '--baseline-usd', '0',
      '--with-it-usd', '0',
      '--used', 'yes',
      '--note', 'no time pair',
    ]);
    assert.equal(missingTime.status, 4);
    assert.match(missingTime.stderr, /complete --baseline-time/);
  });

  it('treats positive cost over zero baseline cost as infinite overhead', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '70',
      '--with-it', '88',
      '--baseline-time', '10',
      '--with-it-time', '10',
      '--baseline-usd', '0',
      '--with-it-usd', '1',
      '--used', 'yes',
      '--note', 'undefined cost ratio',
    ]).status, 0);
    const result = run(cwd, ['check']);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /^KEEP$/m);
    assert.match(result.stdout, /infinite/);
  });

  it('rejects out-of-range scores and bare numeric flags', () => {
    assert.equal(run(cwd, INIT).status, 0);
    const high = run(cwd, [
      'result',
      '--baseline', '110',
      '--with-it', '100',
      '--baseline-time', '10',
      '--with-it-time', '10',
      '--used', 'yes',
      '--note', 'impossible score',
    ]);
    assert.equal(high.status, 4);
    assert.match(high.stderr, /between 0 and 100/);

    const bare = run(cwd, [
      'result',
      '--baseline',
      '--with-it', '88',
      '--baseline-time', '10',
      '--with-it-time', '12',
      '--used', 'yes',
      '--note', 'bare flag',
    ]);
    assert.equal(bare.status, 4);
    assert.match(bare.stderr, /numeric value|requires --baseline/);
  });

  it('does not treat a latency increase as improvement when lower is better', () => {
    const init = INIT.map((value, index, all) => {
      if (all[index - 1] === '--direction') return 'lower';
      if (all[index - 1] === '--metric') return 'ms';
      return value;
    });
    assert.equal(run(cwd, init).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '10',
      '--with-it', '30',
      '--baseline-time', '10',
      '--with-it-time', '10',
      '--used', 'yes',
      '--note', 'got slower',
    ]).status, 0);
    const result = run(cwd, ['check']);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /^KEEP$/m);
  });

  it('accepts a zero baseline score', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '0',
      '--with-it', '20',
      '--baseline-time', '10',
      '--with-it-time', '12',
      '--used', 'yes',
      '--note', 'zero baseline',
    ]).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /^KEEP$/m);
  });

  it('warns from actual headroom when the baseline cannot show the minimum gain', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '86',
      '--with-it', '90',
      '--baseline-time', '10',
      '--with-it-time', '11',
      '--used', 'yes',
      '--note', 'ceiling',
    ]).status, 0);
    const result = run(cwd, ['check']);
    assert.match(result.stdout, /test too easy to show a gain/);
  });

  it('treats a completed unused-tool trial as a failed adoption test', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '70',
      '--with-it', '90',
      '--baseline-time', '10',
      '--with-it-time', '11',
      '--used', 'no',
      '--note', 'tool unused',
    ]).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 3);
    assert.match(result.stdout, /^INCONCLUSIVE$/m);
    assert.match(result.stdout, /Failed adoption test/);
  });

  it('does not KEEP when supplied evidence was deleted', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    await writeFile(join(cwd, 'evidence.txt'), 'original bytes\n');
    assert.equal(run(cwd, [...WIN, '--evidence', 'evidence.txt']).status, 0);
    await rm(join(cwd, 'evidence.txt'));
    const result = run(cwd, ['check']);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /^KEEP$/m);
    assert.match(result.stdout, /Evidence file deleted: evidence.txt/);
  });

  it('stores an evidence hash and warns if the file is later changed', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    await writeFile(join(cwd, 'evidence.txt'), 'original bytes\n');
    assert.equal(run(cwd, [...WIN, '--evidence', 'evidence.txt']).status, 0);
    const state = await readState(cwd);
    assert.match(state.results[0].evidence.sha256, /^[a-f0-9]{64}$/);
    await writeFile(join(cwd, 'evidence.txt'), 'tampered\n');
    const changed = run(cwd, ['check']);
    assert.match(changed.stdout, /Evidence file changed: evidence.txt/);
    assert.notEqual(changed.status, 0);
  });

  it('returns error exit 4 for malformed state and ignores a leftover temp write', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    await writeFile(join(cwd, 'trialfuse.json.interrupted.tmp'), '{not json');
    const stillOk = run(cwd, ['check']);
    assert.equal(stillOk.status, 2);

    await writeFile(join(cwd, 'trialfuse.json'), '{not json');
    const bad = run(cwd, ['check']);
    assert.equal(bad.status, 4);
    assert.match(bad.stderr, /not valid JSON/);
  });

  it('keeps both spend entries when two logs run at once', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    const [a, b] = await Promise.all([
      runAsync(cwd, ['log', '1', '--note', 'a']),
      runAsync(cwd, ['log', '2', '--note', 'b']),
    ]);
    assert.equal(a.status, 0, a.stderr);
    assert.equal(b.status, 0, b.stderr);
    const state = await readState(cwd);
    assert.equal(state.spend.length, 2);
    const hours = state.spend.map((entry) => entry.hours).sort();
    assert.deepEqual(hours, [1, 2]);
  });

  it('DROP when the hours budget is exceeded without proof', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, ['log', '17h', '--note', 'spent past the hours']).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Forced drop/);
  });

  it('counts completed trials so a deleted-evidence follow-up cannot KEEP on a third result', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    await writeFile(join(cwd, 'evidence.txt'), 'proof\n');
    assert.equal(run(cwd, [...WIN, '--evidence', 'evidence.txt']).status, 0);
    await rm(join(cwd, 'evidence.txt'));
    const first = run(cwd, ['check']);
    assert.equal(first.status, 3);
    assert.match(first.stdout, /^INCONCLUSIVE$/m);

    assert.equal(run(cwd, ['extend', '--reason', 'one follow-up', '--hours', '4', '--usd', '5']).status, 0);
    assert.equal(run(cwd, ['log', '1m']).status, 0);
    assert.equal(run(cwd, MID).status, 0);
    const second = run(cwd, ['check']);
    assert.equal(second.status, 1);
    assert.match(second.stdout, /^DROP$/m);

    const third = run(cwd, WIN);
    assert.equal(third.status, 4);
    const after = run(cwd, ['check']);
    assert.equal(after.status, 1);
    assert.match(after.stdout, /^DROP$/m);
    assert.doesNotMatch(after.stdout, /^KEEP$/m);
  });

  it('treats $0.10 + $0.20 against $0.30 as the exact limit, and one cent over as DROP', () => {
    const init = INIT.map((value, index, all) => (all[index - 1] === '--max-usd' ? '0.30' : value));
    assert.equal(run(cwd, init).status, 0);
    assert.equal(run(cwd, ['log', '1', '--usd', '0.10']).status, 0);
    assert.equal(run(cwd, ['log', '1', '--usd', '0.20']).status, 0);
    const exact = run(cwd, ['check']);
    assert.equal(exact.status, 2, exact.stdout + exact.stderr);
    assert.match(exact.stdout, /^TESTING$/m);

    assert.equal(run(cwd, ['log', '1', '--usd', '0.01']).status, 0);
    const over = run(cwd, ['check']);
    assert.equal(over.status, 1);
    assert.match(over.stdout, /^DROP$/m);
  });

  it('treats an exact hour cap as within budget and one minute over as DROP', () => {
    const init = INIT.map((value, index, all) => (all[index - 1] === '--max-hours' ? '1' : value));
    assert.equal(run(cwd, init).status, 0);
    assert.equal(run(cwd, ['log', '1']).status, 0);
    const exact = run(cwd, ['check']);
    assert.equal(exact.status, 2, exact.stdout + exact.stderr);

    assert.equal(run(cwd, ['log', '0.5']).status, 0);
    const over = run(cwd, ['check']);
    assert.equal(over.status, 1);
    assert.match(over.stdout, /^DROP$/m);
  });

  it('rejects a bare --evidence flag and a 0 to 0 time pair', () => {
    assert.equal(run(cwd, INIT).status, 0);
    const bare = run(cwd, [...WIN, '--evidence']);
    assert.equal(bare.status, 4);
    assert.match(bare.stderr, /--evidence needs a file path/);

    const zero = run(cwd, [
      'result',
      '--baseline', '70',
      '--with-it', '88',
      '--baseline-time', '0',
      '--with-it-time', '0',
      '--used', 'yes',
      '--note', 'undefined ratio',
    ]);
    assert.equal(zero.status, 4);
    assert.match(zero.stderr, /greater than 0/);
    const check = run(cwd, ['check']);
    assert.equal(check.status, 2);
    assert.doesNotMatch(check.stdout, /^KEEP$/m);
  });

  it('rejects saved spend USD of oops instead of treating it as zero', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, ['log', '1', '--usd', '6']).status, 0);
    const state = await readState(cwd);
    state.spend[0].usd = 'oops';
    await writeFile(join(cwd, 'trialfuse.json'), `${JSON.stringify(state, null, 2)}\n`);

    const recorded = run(cwd, WIN);
    assert.equal(recorded.status, 4);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 4);
    assert.match(result.stderr, /invalid spend\[0\]\.usd/);
    assert.doesNotMatch(result.stdout, /^KEEP$/m);
  });

  it('does not let concurrent init overwrite an existing contract', async () => {
    const [a, b] = await Promise.all([
      runAsync(cwd, INIT),
      runAsync(cwd, INIT.map((value, index, all) => (all[index - 1] === '--project' ? 'Other' : value))),
    ]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [0, 4]);
    const state = await readState(cwd);
    assert.ok(state.contract.project === 'Demo' || state.contract.project === 'Other');
  });

  it('recovers a stale lock whose pid is dead', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    await writeFile(join(cwd, 'trialfuse.json.lock'), JSON.stringify({ pid: 999999, at: Date.now() - 1000, token: 'dead' }));
    const result = run(cwd, ['check']);
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.match(result.stderr, /Recovered stale trialfuse.json.lock/);
  });

  it('keeps the last good state when a writer is killed mid-write', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    const before = await readFile(join(cwd, 'trialfuse.json'), 'utf8');
    const child = spawn(process.execPath, ['-e', `
      const fs = require('fs');
      fs.writeFileSync('trialfuse.json.partial.tmp', '{not finished');
      fs.writeFileSync('ready', '1');
      setInterval(() => {}, 1000);
    `], { cwd });
    const started = Date.now();
    while (Date.now() - started < 3000) {
      try {
        await readFile(join(cwd, 'ready'));
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
    child.kill('SIGKILL');
    await new Promise((resolve) => child.on('close', resolve));
    const after = await readFile(join(cwd, 'trialfuse.json'), 'utf8');
    assert.equal(after, before);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 2, result.stdout + result.stderr);
  });

  it('does not reclassify a frozen first trial upward after evidence is restored', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    await writeFile(join(cwd, 'evidence.txt'), 'proof\n');
    assert.equal(run(cwd, [...WIN, '--evidence', 'evidence.txt']).status, 0);
    await rm(join(cwd, 'evidence.txt'));
    assert.equal(run(cwd, ['check']).status, 3);
    assert.equal(run(cwd, ['extend', '--reason', 'one follow-up', '--hours', '1']).status, 0);
    await writeFile(join(cwd, 'evidence.txt'), 'proof\n');
    const result = run(cwd, ['check']);
    assert.equal(result.status, 3, result.stdout + result.stderr);
    assert.match(result.stdout, /^INCONCLUSIVE$/m);
    assert.doesNotMatch(result.stdout, /^KEEP$/m);
  });

  it('rejects three saved results, a cached KEEP with no trials, bad timestamps, and altered receipts', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, WIN).status, 0);
    assert.equal(run(cwd, ['check']).status, 0);

    let state = await readState(cwd);
    state.results.push(state.results[0], state.results[0]);
    await writeFile(join(cwd, 'trialfuse.json'), `${JSON.stringify(state, null, 2)}\n`);
    let result = run(cwd, ['check']);
    assert.equal(result.status, 4);
    assert.doesNotMatch(result.stdout, /^KEEP$/m);

    state = await readState(cwd);
    // rewrite a clean keep file then mutate each case from a fresh init below
    await rm(join(cwd, 'trialfuse.json'));
    assert.equal(run(cwd, INIT).status, 0);
    state = await readState(cwd);
    state.decision = { verdict: 'KEEP', at: new Date().toISOString(), reason: 'cached' };
    await writeFile(join(cwd, 'trialfuse.json'), `${JSON.stringify(state, null, 2)}\n`);
    result = run(cwd, ['check']);
    assert.equal(result.status, 4);
    assert.match(result.stderr, /not re-derivable|monotonic|invalid/);
    assert.doesNotMatch(result.stdout, /^KEEP$/m);

    await rm(join(cwd, 'trialfuse.json'));
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, WIN).status, 0);
    state = await readState(cwd);
    state.results[0].at = 'yesterday';
    await writeFile(join(cwd, 'trialfuse.json'), `${JSON.stringify(state, null, 2)}\n`);
    result = run(cwd, ['check']);
    assert.equal(result.status, 4);
    assert.match(result.stderr, /invalid results\[0\]\.at/);

    await rm(join(cwd, 'trialfuse.json'));
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, WIN).status, 0);
    state = await readState(cwd);
    state.results[0].aggregationReceipt = 'changed';
    await writeFile(join(cwd, 'trialfuse.json'), `${JSON.stringify(state, null, 2)}\n`);
    result = run(cwd, ['check']);
    assert.equal(result.status, 4);
    assert.match(result.stderr, /aggregation receipt/);
    assert.doesNotMatch(result.stdout, /^KEEP$/m);
  });

  it('rejects an edited extension deadline past the frozen maximum', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, MID).status, 0);
    assert.equal(run(cwd, ['extend', '--reason', 'one day', '--days', '1']).status, 0);
    const state = await readState(cwd);
    state.extension.deadline = '2099-01-01';
    await writeFile(join(cwd, 'trialfuse.json'), `${JSON.stringify(state, null, 2)}\n`);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 4);
    assert.match(result.stderr, /extension deadline exceeds/);
  });

  it('rejects $1.005 against a $1.00 cap instead of rounding it', () => {
    const init = INIT.map((value, index, all) => (all[index - 1] === '--max-usd' ? '1.00' : value));
    assert.equal(run(cwd, init).status, 0);
    const logged = run(cwd, ['log', '1', '--usd', '1.005']);
    assert.equal(logged.status, 4);
    assert.match(logged.stderr, /whole cents/);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 2);
    assert.match(result.stdout, /^TESTING$/m);
  });

  it('does not leave truncated JSON when the init CLI is killed', async () => {
    for (let i = 0; i < 8; i += 1) {
      const child = spawn(process.execPath, [BIN, ...INIT], { cwd });
      await new Promise((resolve) => setTimeout(resolve, 5 + i));
      child.kill('SIGKILL');
      await new Promise((resolve) => child.on('close', resolve));
      try {
        const raw = await readFile(join(cwd, 'trialfuse.json'), 'utf8');
        JSON.parse(raw);
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
      await rm(join(cwd, 'trialfuse.json'), { force: true });
      await rm(join(cwd, 'trialfuse.json.lock'), { force: true });
    }
    assert.equal(run(cwd, INIT).status, 0);
    JSON.parse(await readFile(join(cwd, 'trialfuse.json'), 'utf8'));
  });

  it('does not steal an empty lock or a live lock older than 30 seconds', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    await writeFile(join(cwd, 'trialfuse.json.lock'), '');
    const empty = run(cwd, ['check']);
    assert.equal(empty.status, 4);
    assert.match(empty.stderr, /Could not lock/);
    await rm(join(cwd, 'trialfuse.json.lock'));

    await writeFile(
      join(cwd, 'trialfuse.json.lock'),
      JSON.stringify({ pid: process.pid, at: Date.now() - 60_000, token: 'live' }),
    );
    const live = run(cwd, ['check']);
    assert.equal(live.status, 4);
    assert.match(live.stderr, /Could not lock/);
    assert.doesNotMatch(live.stderr, /Recovered stale/);
  });

  it('DROPs when 0.8-0.7 equals the too-small threshold of 0.1 at 2x overhead', () => {
    const init = INIT.flatMap((value, index, all) => {
      if (all[index - 1] === '--min-gain') return ['0.2'];
      if (all[index - 1] === '--too-small') return ['0.1'];
      if (all[index - 1] === '--max-score') return ['1'];
      return [value];
    });
    assert.equal(run(cwd, init).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '0.7',
      '--with-it', '0.8',
      '--baseline-time', '10',
      '--with-it-time', '20',
      '--used', 'yes',
      '--note', 'float trap',
    ]).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /^DROP$/m);
    const extend = run(cwd, ['extend', '--reason', 'should not be allowed', '--hours', '1']);
    assert.equal(extend.status, 4);
  });

  it('treats a gain exactly at the too-small threshold as DROP when overhead exceeds the max', () => {
    const init = INIT.flatMap((value, index, all) => {
      if (all[index - 1] === '--min-gain') return ['0.2'];
      if (all[index - 1] === '--too-small') return ['0.1'];
      if (all[index - 1] === '--max-score') return ['1'];
      return [value];
    });
    assert.equal(run(cwd, init).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '0.5',
      '--with-it', '0.6',
      '--baseline-time', '10',
      '--with-it-time', '20',
      '--used', 'yes',
      '--note', 'exact threshold',
    ]).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /^DROP$/m);
  });
});
