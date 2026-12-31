"""Linux only. Kill a writer exactly around rename and race the recoverers."""
from pathlib import Path
import concurrent.futures
import json
import subprocess
import sys
import tempfile
import time

cli = Path(sys.argv[1]).resolve() / 'bin/trialfuse.js'
hook = """
const fs = require('node:fs/promises');
const rename = fs.rename;
fs.rename = async (...args) => {
  if (process.env.PHASE === 'before') process.kill(process.pid, 'SIGKILL');
  await rename(...args);
  process.kill(process.pid, 'SIGKILL');
};
require('node:module').syncBuiltinESMExports();
"""
init = """init --version 2 --project Fault --question Q --proof P --test T --metric points
--direction higher --min-gain 1 --too-small 0 --max-overhead 2 --aggregation pair
--require-cost no --max-score 1 --max-hours 30m --max-usd 0 --max-extend-hours 0
--max-extend-usd 0 --max-extend-days 0 --drop-if harm --scope local --baseline-method old
--validity-checks controls --opportunity one --min-exposure 1 --require-evidence yes
--follow-up none --reopen-when changed --next-investment review""".split()


def run(args, phase=''):
    cmd = ['node'] + (['--require', './kill.cjs'] if phase else []) + [cli, *args]
    start = time.perf_counter_ns()
    p = subprocess.run(cmd, cwd=d, env=dict(__import__('os').environ, PHASE=phase),
                       input='', capture_output=True, text=True, timeout=12)
    return [args, p.returncode, p.stdout, p.stderr, time.perf_counter_ns()-start]


for phase in ['before', 'after']:
    with tempfile.TemporaryDirectory() as d:
        Path(d,'kill.cjs').write_text(hook)
        begin = run(init)
        assert begin[1] == 0
        killed = run(['log','1m','--note','crash'],phase)
        assert killed[1] == -9 and Path(d,'trialfuse.json.lock').exists()
        state = Path(d,'trialfuse.json')
        at_crash = state.read_text()
        assert len(json.loads(at_crash)['spend']) == int(phase=='after')
        with concurrent.futures.ThreadPoolExecutor(12) as pool:
            calls = list(pool.map(run, [['log','1m','--note',str(i)] for i in range(12)]))
        final = state.read_text()
        expected = list(map(str,range(12))) + (['crash'] if phase=='after' else [])
        assert all(c[1]==0 for c in calls)
        assert sorted(x['note'] for x in json.loads(final)['spend'])==sorted(expected)
        print(json.dumps(dict(phase=phase, begin=begin, killed=killed, atCrash=at_crash,
                              calls=calls, final=final)))
