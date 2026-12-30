import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { hashCriteria } from '../src/store.js';

const BIN = join(import.meta.dirname, '..', 'bin', 'killswitch.js');

const INIT = [
  'init',
  '--project', 'Demo',
  '--question', 'Does the tool beat baseline by 15 points at <=1.5x overhead?',
  '--proof', 'Gain of at least 15 points with overhead at most 1.5x',
  '--test', 'Run the cheap paired check',
  '--metric', 'points',
  '--min-gain', '15',
  '--too-small', '5',
  '--max-overhead', '1.5',
  '--max-score', '100',
  '--deadline', futureDate(14),
  '--max-hours', '16',
  '--max-usd', '5',
  '--drop-if', 'The cheap test misses the drop line',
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

  it('init stores a SHA-256 of the frozen criteria and the original question', async () => {
    const result = run(cwd, INIT);
    assert.equal(result.status, 0, result.stderr);
    const state = await readState(cwd);
    assert.equal(state.criteria.question, 'Does the tool beat baseline by 15 points at <=1.5x overhead?');
    assert.equal(state.criteriaHash, hashCriteria(state.criteria));
    assert.match(state.criteriaHash, /^[a-f0-9]{64}$/);
    assert.equal(state.originalBudget.maxUsd, 5);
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
    const recorded = run(cwd, [
      'result',
      '--baseline', '70',
      '--with-it', '88',
      '--baseline-time', '10',
      '--with-it-time', '12',
      '--used', 'yes',
      '--note', 'paired cheap test',
    ]);
    assert.equal(recorded.status, 0, recorded.stderr);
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
    assert.match(result.stdout, /too small|<= 5/);
  });

  it('INCONCLUSIVE when the score sits between KEEP and DROP', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '70',
      '--with-it', '78',
      '--baseline-time', '10',
      '--with-it-time', '12',
      '--used', 'yes',
      '--note', 'middle gain',
    ]).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 3);
    assert.match(result.stdout, /^INCONCLUSIVE$/m);
  });

  it('a second INCONCLUSIVE becomes DROP', () => {
    assert.equal(run(cwd, INIT).status, 0);
    const mid = [
      'result',
      '--baseline', '70',
      '--with-it', '78',
      '--baseline-time', '10',
      '--with-it-time', '12',
      '--used', 'yes',
      '--note', 'still middle',
    ];
    assert.equal(run(cwd, mid).status, 0);
    assert.equal(run(cwd, ['check']).status, 3);
    const extended = run(cwd, [
      'extend',
      '--reason', 'one finite follow-up with a new budget',
      '--hours', '4',
      '--usd', '5',
    ]);
    assert.equal(extended.status, 0, extended.stderr);
    assert.equal(run(cwd, mid).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^DROP$/m);
    assert.match(result.stdout, /Second INCONCLUSIVE/);
  });

  it('DROP when the drop condition is recorded as fail', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, ['result', 'fail', '--note', 'drop line missed']).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Drop condition hit/);
  });

  it('DROP when the hours budget is used up without proof', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, ['log', '16', '--note', 'spent the hours']).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Forced drop/);
  });

  it('detects a criteria edit, records history, and labels moved goalposts after a result', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '70',
      '--with-it', '78',
      '--baseline-time', '10',
      '--with-it-time', '12',
      '--used', 'yes',
      '--note', 'before the edit',
    ]).status, 0);

    const state = await readState(cwd);
    state.criteria.minGain = 3;
    await writeFile(join(cwd, 'killswitch.json'), `${JSON.stringify(state, null, 2)}\n`);

    const result = run(cwd, ['check']);
    assert.match(result.stderr, /criteria were edited/);
    assert.match(result.stdout, /criteria changed after results/);
    const updated = await readState(cwd);
    assert.equal(updated.movedGoalposts, true);
    assert.equal(updated.criteriaHistory.at(-1).unauthorized, true);
    assert.equal(updated.criteriaHistory.at(-1).afterResults, true);
    assert.equal(updated.criteria.minGain, 3);
  });

  it('extend requires a reason, is limited to one, and check shows budget growth', () => {
    assert.equal(run(cwd, INIT).status, 0);
    const missing = run(cwd, ['extend', '--usd', '10']);
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /--reason/);

    const first = run(cwd, ['extend', '--reason', 'need a finite follow-up', '--usd', '10']);
    assert.equal(first.status, 0, first.stderr);

    const second = run(cwd, ['extend', '--reason', 'one more raise', '--usd', '5']);
    assert.notEqual(second.status, 0);
    assert.match(second.stderr, /limited to 1/);

    const result = run(cwd, ['check']);
    assert.match(result.stdout, /money \$5 → \$15 \(\+\$10\)/);
    assert.match(result.stdout, /1 extension/);
  });

  it('warns when the baseline already scores at least 90% of the max', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '95',
      '--with-it', '99',
      '--baseline-time', '10',
      '--with-it-time', '11',
      '--used', 'yes',
      '--note', 'ceiling',
    ]).status, 0);
    const result = run(cwd, ['check']);
    assert.match(result.stdout, /test too easy to show a gain/);
  });

  it('does not count a result when the thing was never used', () => {
    assert.equal(run(cwd, INIT).status, 0);
    assert.equal(run(cwd, [
      'result',
      '--baseline', '70',
      '--with-it', '90',
      '--baseline-time', '10',
      '--with-it-time', '11',
      '--used', 'no',
      '--note', 'tool ignored',
    ]).status, 0);
    const result = run(cwd, ['check']);
    assert.equal(result.status, 2);
    assert.match(result.stdout, /^TESTING$/m);
    assert.match(result.stdout, /never actually used/);
    assert.match(result.stdout, /does not count/);
  });

  it('stores an evidence hash and warns if the file is later changed or deleted', async () => {
    assert.equal(run(cwd, INIT).status, 0);
    await writeFile(join(cwd, 'evidence.txt'), 'original bytes\n');
    assert.equal(run(cwd, [
      'result',
      '--baseline', '70',
      '--with-it', '88',
      '--baseline-time', '10',
      '--with-it-time', '12',
      '--used', 'yes',
      '--note', 'with evidence',
      '--evidence', 'evidence.txt',
    ]).status, 0);

    const state = await readState(cwd);
    assert.match(state.results[0].evidence.sha256, /^[a-f0-9]{64}$/);

    await writeFile(join(cwd, 'evidence.txt'), 'tampered\n');
    const changed = run(cwd, ['check']);
    assert.match(changed.stdout, /Evidence file changed: evidence.txt/);

    await rm(join(cwd, 'evidence.txt'));
    const deleted = run(cwd, ['check']);
    assert.match(deleted.stdout, /Evidence file deleted: evidence.txt/);
  });
});
