import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { hashContract } from '../src/store.js';
import { evaluate } from '../src/verdict.js';

const BIN = join(import.meta.dirname, '..', 'bin', 'killswitch.js');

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
  '--overhead-method', 'median-of-ratios',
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
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

function runAsync(cwd, args) {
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
  return JSON.parse(await readFile(join(cwd, 'killswitch.json'), 'utf8'));
}

describe('killswitch', () => {
  let cwd;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), 'killswitch-'));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it('init stores a SHA-256 of the frozen contract and the original question', async () => {
    const result = run(cwd, INIT);
    assert.equal(result.status, 0, result.stderr);
    const state = await readState(cwd);
    assert.equal(state.contract.question, 'Does the tool beat baseline by 15 points at <=1.5x overhead?');
    assert.equal(state.contractHash, hashContract(state.contract));
    assert.match(state.contractHash, /^[a-f0-9]{64}$/);
    assert.equal(state.contract.overheadMethod, 'median-of-ratios');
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
    await writeFile(join(cwd, 'killswitch.json'), `${JSON.stringify(state, null, 2)}\n`);

    const result = run(cwd, ['check']);
    assert.equal(result.status, 4);
    assert.match(result.stderr, /Frozen criteria were edited/);
    assert.doesNotMatch(result.stdout, /^KEEP$/m);
  });

  it('refuses to regenerate a missing hash', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    const state = await readState(cwd);
    delete state.contractHash;
    await writeFile(join(cwd, 'killswitch.json'), `${JSON.stringify(state, null, 2)}\n`);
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
    await writeFile(join(cwd, 'killswitch.json.interrupted.tmp'), '{not json');
    const stillOk = run(cwd, ['check']);
    assert.equal(stillOk.status, 2);

    await writeFile(join(cwd, 'killswitch.json'), '{not json');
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
    assert.equal(run(cwd, ['log', '17', '--note', 'spent past the hours']).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Forced drop/);
  });
});
