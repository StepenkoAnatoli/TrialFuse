import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// result needs logged time (docs/DECISIONS.md, item 14). Most tests are about
// something else, so their run helper logs one minute before a first result.
export function logFirst(bin, cwd, args) {
  if (args[0] !== 'result') return;
  let state;
  try { state = JSON.parse(readFileSync(join(cwd, 'trialfuse.json'), 'utf8')); } catch { return; }
  if (state.spend?.length === 0 && state.results?.length === 0 && !state.decision) {
    spawnSync(process.execPath, [bin, 'log', '1m'], { cwd });
  }
}
