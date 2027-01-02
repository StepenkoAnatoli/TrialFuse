// init explains its own numbers, and a KEEP exactly on the line says so (docs/DECISIONS.md, item 16).
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'trialfuse.js');
const BASE = { project: 'Demo', question: 'Q?', proof: 'P', test: 'T', metric: 'points', direction: 'higher',
  'min-gain': 15, 'too-small': 5, 'max-overhead': 1.5, aggregation: 'one pair', 'require-cost': 'no', 'max-score': 100,
  'max-hours': 2, 'max-usd': 0, 'max-extend-hours': 1, 'max-extend-usd': 0, 'max-extend-days': 0, 'drop-if': 'harm' };
const V2 = { ...BASE, version: 2, scope: 's', 'baseline-method': 'b', 'validity-checks': 'v', opportunity: 'o',
  'min-exposure': 10, 'require-evidence': 'no', 'follow-up': 'f', 'reopen-when': 'r', 'next-investment': 'n' };

let cwd;
// Called inside each describe: Node 20.0.0 runs file-level hooks only once.
function freshFolder() {
  beforeEach(async () => { cwd = await mkdtemp(join(tmpdir(), 'trialfuse-explain-')); });
  afterEach(async () => { await rm(cwd, { recursive: true, force: true }); });
}
const run = (...args) => spawnSync(process.execPath, [BIN, ...args.map(String)], { cwd, encoding: 'utf8' });
const ok = (...args) => { const r = run(...args); assert.equal(r.status, 0, r.stdout + r.stderr); return r.stdout; };
const init = (fields) => ok('init', ...Object.entries(fields).map(([k, v]) => `--${k}=${v}`));
const line = (out, name) => out.split('\n').find((l) => l.trim().startsWith(name))?.trim();
const score = (baseline, withIt, withItTime = 10) => ['result', '--baseline', baseline, '--with-it', withIt,
  '--baseline-time', 10, '--with-it-time', withItTime, '--used', 'yes', '--note', 'n'];
const VALID = ['--validity', 'valid', '--validity-reason', 'ok', '--assigned', 10, '--completed', 10];
const ready = (fields) => { init(fields); ok('log', '1m'); if (fields.version === 2) ok('calibrate', '--status', 'pass', '--note', 'n'); };

describe('init says what its numbers will do', () => {
  freshFolder();
  it('explains a v2 contract with the default DROP mode', () => {
    const out = init({ ...V2, 'require-evidence': 'yes' });
    assert.ok(out.endsWith([
      'Drop if: harm',
      'What a scored trial will take:',
      '  KEEP: a gain of 15 or more, with overhead within the limit.',
      '  DROP: a gain of 5 or less together with overhead above the limit. A small gain alone is not enough. The drop condition above also means DROP, with an evidence file that shows it.',
      '  Anything else: one follow-up if eligible, when the budget or its frozen extension has room and extend is run before a limit is passed. Otherwise PARK.',
      '  Overhead limit: time (and cost, if recorded) at most 1.5x the baseline.',
      '  A score counts only if recorded as valid, after a passed calibration, with the thing used, at least 10 completed, evidence attached and the budget not exceeded.',
      '  Baseline score: at most 85. Above that there is no room for the gain, and the score does not count.',
      '',
    ].join('\n')), out);
  });
  for (const [mode, text] of [
    ['gain', 'DROP: a gain of 5 or less, whatever the overhead.'],
    ['overhead', 'DROP: overhead above the limit, whatever the gain.'],
    ['either', 'DROP: a gain of 5 or less, or overhead above the limit.'],
  ]) it(`explains --drop-mode ${mode}`, () => {
    assert.ok(line(init({ ...V2, 'drop-mode': mode }), 'DROP:').startsWith(text));
  });
  it('explains absolute caps, a required cost and a contract without a follow-up', () => {
    const out = init({ ...V2, 'max-trial-time': 300, 'max-trial-usd': 5, 'follow-up': 'none' });
    assert.equal(line(out, 'Anything else:'), 'Anything else: PARK.');
    assert.equal(line(out, 'Overhead limit:'), 'Overhead limit: time and cost at most 1.5x the baseline; '
      + 'time also at most 300, the only time limit if the baseline time is 0; '
      + 'cost also at most $5, the only cost limit if the baseline cost is $0.');
  });
  it('explains a v1 contract', () => {
    assert.ok(init(BASE).endsWith([
      'Drop if: harm',
      'What a scored trial will take:',
      '  KEEP: a gain of 15 or more, with overhead within the limit.',
      '  DROP: a gain of 5 or less together with overhead above the limit. A small gain alone is not enough. The drop condition above also means DROP.',
      '  Anything else: one follow-up. It is DROP if that is not KEEP, or if the budget is exceeded first.',
      '  Overhead limit: time (and cost, if recorded) at most 1.5x the baseline.',
      '  A score counts only with the thing used and the budget not exceeded. If you attach an evidence file, KEEP also needs it unchanged when check saves the decision.',
      '  Baseline score: at most 85. Above that there is no room for the gain, so KEEP is out of reach.',
      '',
    ].join('\n')));
  });
  it('mentions a required cost pair, and evidence only when it is required', async () => {
    assert.match(line(init({ ...V2, 'require-cost': 'yes' }), 'Overhead limit:'), /^Overhead limit: time and cost at most/);
    await rm(join(cwd, 'trialfuse.json'));
    assert.doesNotMatch(line(init(V2), 'A score counts'), /evidence/);
  });
  it('says which v1 follow-up is possible, as extend then allows', async () => {
    const again = async (fields) => { await rm(join(cwd, 'trialfuse.json'), { force: true }); return line(init(fields), 'Anything else:'); };
    const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const fixed = { ...BASE, 'max-extend-hours': 0, deadline: day(5) };
    assert.match(await again(fixed), /no follow-up.*DROP once the budget is exceeded/);
    ok('log', '1m'); ok(...score(70, 80));
    const open0 = run('check');
    assert.equal(open0.status, 3);
    assert.match(open0.stdout, /No follow-up is possible, because the frozen extension adds nothing\.$/m);
    assert.doesNotMatch(open0.stdout, /via trialfuse extend/);
    for (const extra of [[], ['--days', 1], ['--hours', '1m'], ['--usd', 1], ['--deadline', day(5)], ['--deadline', day(6)]]) {
      assert.equal(run('extend', '--reason', 'r', ...extra).status, 4, extra.join(' '));
    }
    for (const [room, flags] of [['max-extend-days', ['--days', 1]], ['max-extend-usd', ['--usd', 1]], ['max-extend-hours', ['--hours', '1m']]]) {
      assert.match(await again({ ...fixed, [room]: 1 }), /: one follow-up\. It is DROP/, room);
      ok('log', '1m'); ok(...score(70, 80));
      assert.match(run('check').stdout, /via trialfuse extend/);
      ok('extend', '--reason', 'r', ...flags);
    }
    // Extra hours are no room where there is no hour limit.
    const { 'max-hours': hours, ...noHours } = { ...fixed, 'max-extend-hours': 1 };
    assert.match(await again(noHours), /no follow-up/);
    // Without a deadline, v1 accepts one for the same day, which adds 0 days.
    const { deadline, ...open } = fixed;
    assert.match(await again(open), /one follow-up, only by running extend --deadline with that day's date/);
    ok('log', '1m'); ok(...score(70, 80));
    const local = new Date(); // v1 counts the local day
    ok('extend', '--reason', 'r', '--deadline', [local.getFullYear(), local.getMonth() + 1, local.getDate()].map((n) => String(n).padStart(2, '0')).join('-'));
  });
  it('asks a v2 drop condition for an evidence file, as result fail then does', () => {
    assert.match(line(init({ ...V2, 'require-evidence': 'no' }), 'DROP:'), /with an evidence file that shows it\.$/);
    ok('log', '1m');
    assert.match(run('result', 'fail', '--note', 'harm', ...VALID).stderr, /hard stop requires evidence/);
  });
  it('says that a v1 KEEP needs any attached evidence unchanged at check', async () => {
    assert.match(init(BASE), /If you attach an evidence file, KEEP also needs it unchanged when check saves the decision\./);
    ok('log', '1m');
    await writeFile(join(cwd, 'ev.txt'), 'a');
    assert.match(ok(...score(70, 85), '--evidence', 'ev.txt'), /^Decision: KEEP/m);
    await writeFile(join(cwd, 'ev.txt'), 'b');
    assert.equal(run('check').status, 3);
  });
  it('names the baseline score from which KEEP is out of reach, as the result then does', async () => {
    for (const [fields, last, beyond, text] of [
      [V2, [85, 100], [86, 100], 'at most 85. Above'],
      [{ ...V2, direction: 'lower', 'min-score': 1 }, [16, 1], [15, 1], 'at least 16. Below'],
    ]) {
      assert.ok(line(init(fields), 'Baseline score:').startsWith(`Baseline score: ${text}`));
      await rm(join(cwd, 'trialfuse.json'));
      ready(fields); assert.match(ok(...score(...last), ...VALID), /^Decision: KEEP/m);
      await rm(join(cwd, 'trialfuse.json'));
      ready(fields); assert.match(ok(...score(...beyond), ...VALID), /^Trial: INVALID; Test lacks headroom/m);
      await rm(join(cwd, 'trialfuse.json'));
    }
    assert.match(init({ ...V2, 'min-gain': 1, 'too-small': 0, 'max-score': 1 }), /Baseline score: exactly 0\. Above/);
    await rm(join(cwd, 'trialfuse.json'));
    assert.match(init({ ...V2, direction: 'lower', 'min-gain': 9, 'min-score': 1, 'max-score': 10 }), /Baseline score: exactly 10\. Below/);
  });
  it('warns when KEEP cannot be reached in v1, and still writes the contract', async () => {
    const out = init({ ...BASE, 'max-score': 10 });
    assert.match(out, /^Warning: KEEP can't be reached\. A gain of 15 doesn't fit scores from 0 to 10, so this contract can only end as DROP\./m);
    assert.equal(line(out, 'Baseline score:'), undefined);
    assert.equal(JSON.parse(await readFile(join(cwd, 'trialfuse.json'), 'utf8')).contract.minGain, 15);
    await rm(join(cwd, 'trialfuse.json'));
    assert.doesNotMatch(init({ ...BASE, 'max-score': 15 }), /Warning/);
    await rm(join(cwd, 'trialfuse.json'));
    assert.match(init({ ...BASE, 'min-score': 10, 'max-score': 20 }), /^Warning: KEEP can't be reached\. .* from 10 to 20,/m);
    await rm(join(cwd, 'trialfuse.json'));
    assert.doesNotMatch(init({ ...BASE, 'min-score': -10, 'max-score': 10 }), /Warning/);
  });
});

describe('a KEEP exactly on the line', () => {
  freshFolder();
  const NOTE = /^Borderline: a gain of 15 is exactly the minimum for KEEP\./m;
  for (const fields of [BASE, V2]) {
    const v2 = fields.version === 2;
    const trial = (...args) => [...score(...args), ...(v2 ? VALID : [])];
    it(`is flagged by result and check in v${v2 ? 2 : 1}, and nowhere else`, async () => {
      ready(fields);
      assert.match(ok(...trial(70, 85)), NOTE);
      const checked = run('check');
      assert.equal(checked.status, 0);
      assert.match(checked.stdout, NOTE);
      const saved = await readFile(join(cwd, 'trialfuse.json'), 'utf8');
      assert.doesNotMatch(saved, /Borderline/);
      assert.match(run('check').stdout, NOTE, 'a decision saved earlier is flagged too');
      assert.equal(await readFile(join(cwd, 'trialfuse.json'), 'utf8'), saved);
      if (v2) assert.doesNotMatch(ok('receipt'), /Borderline/);
      for (const args of [[70, 85.000001], [70, 84.999999], [70, 85, 16]]) { // above, below, on the line but too slow
        await rm(join(cwd, 'trialfuse.json'));
        ready(fields);
        assert.doesNotMatch(ok(...trial(...args)), /Borderline/);
        assert.doesNotMatch(run('check').stdout, /Borderline/);
      }
    });
  }
  it('is flagged when lower is better', () => {
    ready({ ...V2, direction: 'lower' });
    assert.match(ok(...score(85, 70), ...VALID), NOTE);
  });
});
