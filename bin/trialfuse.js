#!/usr/bin/env node
import { EXIT_ERROR, main } from '../src/cli.js';

// A reader that stops early (`trialfuse check | head -1`) must not end the command
// half way, with a stack trace and the lock left behind. Any other failed write
// means that the verdict was not shown, so the exit code must not claim one.
let failed = false;
process.stdout.on('error', (err) => {
  if (err.code === 'EPIPE') return;
  failed = true;
  process.exitCode = EXIT_ERROR;
  process.stderr.write(`Could not write the output: ${err.message}\n`);
});
// A lost error message must not turn exit 4 into Node's crash code 1, which is DROP.
process.stderr.on('error', () => {});

// Some Node versions throw here instead of emitting the event.
const code = await main(process.argv.slice(2)).catch(() => EXIT_ERROR);
// Not process.exit(): it would cut a long receipt short for a slow reader.
if (!failed) process.exitCode = code;
