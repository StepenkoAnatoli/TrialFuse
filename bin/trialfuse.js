#!/usr/bin/env node
import { main } from '../src/cli.js';

// A reader that stops early (`trialfuse check | head -1`) must not end the command
// half way, with a stack trace and the lock left behind.
process.stdout.on('error', (err) => { if (err.code !== 'EPIPE') throw err; });

const code = await main(process.argv.slice(2));
// Let stdout/stderr drain before exiting, including receipts written to a slow pipe.
process.exitCode = code;
