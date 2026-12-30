import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const BIN = join(here, '..', 'bin', 'killswitch.js');
const fixtures = join(here, 'fixtures', 'historical');
const run = (cwd, args) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' });

describe('historical persisted decisions from PR #3 merge', () => {
  for (const [name, action, status, expectedComparison] of [
    ['v1-keep', 'KEEP', 0, 'Time ratio: 14.99999 / 10 < 1.5x (met).'],
    ['v1-extended-drop', 'DROP', 1, 'Time ratio: 15.00001 / 10 > 1.5x (exceeded).'],
    ['v2-drop', 'DROP', 1, 'Time ratio: 15.00001 / 10 > 1.5x (exceeded).'],
    ['v2-park', 'PARK', 5, null],
    ['v2-extended-keep-audit', 'KEEP', 0, 'Time ratio: 15 / 10 = 1.5x (met).'],
  ]) {
    it(`reads ${name} without rewriting bytes, classification or reason`, async () => {
      const cwd = await mkdtemp(join(tmpdir(), 'ks-history-'));
      try {
        const raw = await readFile(join(fixtures, name + '.json'), 'utf8');
        const original = JSON.parse(raw);
        const path = join(cwd, 'killswitch.json');
        await writeFile(path, raw);
        const checked = run(cwd, ['check']);
        assert.equal(checked.status, status, checked.stdout + checked.stderr);
        assert.match(checked.stdout, new RegExp('^' + action + '$', 'm'));
        if (expectedComparison) {
          assert.ok(checked.stdout.includes(expectedComparison), checked.stdout);
          assert.doesNotMatch(checked.stdout, /(?:measured )?overhead 1\.5x/);
        }
        if (original.version === 2) {
          const receipt = run(cwd, ['receipt']);
          assert.equal(receipt.status, 0, receipt.stderr);
          const r = JSON.parse(receipt.stdout);
          assert.deepEqual(r.decision, original.decision);
          assert.deepEqual(r.results, original.results);
          assert.deepEqual(r.extension, original.extension);
          assert.deepEqual(r.audits, original.audits);
          assert.equal(r.reason, original.decision.reason);
          if (expectedComparison) assert.ok(r.display.comparisons.includes(expectedComparison));
        }
        assert.equal(await readFile(path, 'utf8'), raw);
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    });
  }

  it('still rejects altered persisted trial, extension, decision reasons and verdicts', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'ks-history-malformed-'));
    try {
      const fixture = await readFile(join(fixtures, 'v2-extended-keep-audit.json'), 'utf8');
      for (const tamper of [
        s => { s.results[0].observedReason = 'Different'; },
        s => { s.results[0].frozenReason = 'Different'; },
        s => { s.results[0].observedVerdict = 'KEEP'; },
        s => { s.decision.reason = 'Different'; },
        s => { s.decision.verdict = 'DROP'; },
      ]) {
        const original = JSON.parse(fixture);
        tamper(original);
        const raw = JSON.stringify(original);
        const path = join(cwd, 'killswitch.json');
        await writeFile(path, raw);
        const checked = run(cwd, ['check']);
        assert.equal(checked.status, 4, checked.stdout + checked.stderr);
        assert.equal(await readFile(path, 'utf8'), raw);
      }
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });
});
