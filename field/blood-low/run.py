"""Run from here with pinned binaries on PATH. Never overwrites earlier trials."""
import datetime
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

from cases import cases

refs = dict(bsqlite='sqlref', bjq='jq', bsed='sed', bdiff='diff', bgrep='rg')
issues = json.loads(Path('issues.json').read_text())
clock = time.perf_counter_ns


def digest(data):
    return hashlib.sha256(data.encode()).hexdigest()


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n'


def execute(directory, cmd, data='', locale='C'):
    env = dict(os.environ, LC_ALL=locale, TZ='UTC')
    start = datetime.datetime.now(datetime.timezone.utc).isoformat()
    t = clock()
    try:
        p = subprocess.run(cmd, cwd=directory, env=env, input=data.encode(),
                           capture_output=True, timeout=5)
        rc, out, err = p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired as exc:
        rc, out, err = -999, exc.stdout or b'', exc.stderr or b''
    return dict(argv=cmd, stdin=data, start=start, ns=clock()-t, rc=rc,
                out=out.decode(), err=err.decode(), locale=locale)


def probe(tool, fixture):
    with tempfile.TemporaryDirectory() as tmp:
        for name, content in fixture.get('files', {}).items():
            Path(tmp, name).write_bytes(content.encode())
        flags = ['-batch','-noinit','-tabs'] if tool=='sqlref' else []
        return execute(tmp, [tool, *flags, *fixture['args']], fixture.get('stdin',''),
                       'C.UTF-8' if tool in ('diff','bdiff') else 'C')


def key(n, result):
    rc, out = result['rc'], result['out']
    if n == 2758 and '--json' in result['argv']:
        out = [(d['data']['line_number'], d['data']['lines']) for d in map(json.loads, out.splitlines()) if d['type']=='match']
    if n == 10696 and rc:
        out = 'malformed JSON' in result['err']
    return rc, out


def judge(n, runs):
    def keys(name):
        return [key(n, x) for x in runs[name]]
    good = keys('control')
    passed = (good[0]==good[1] and good[0][0]==int(cases[n]['tool']=='bdiff')
              and bool(good[0][1]) and all(rc>0 for rc,_ in keys('negative')))
    if not passed:
        return None, 'Control failed'
    if any(x['rc'] < 0 for row in runs.values() for x in row):
        return None, 'Signal or timeout'
    bits = []
    for name in ['A','B']:
        r, b, r2, b2 = keys(name)
        if (r,b)!=(r2,b2):
            return None, 'Repeat disagreed on ' + name
        if r[0] != (1 if cases[n]['tool']=='bdiff' else 0) and n not in (10696,10936):
            return None, 'Reference did not complete ' + name
        if n in (10696,10936) and not r[0]:
            return None, 'Expected reference rejection absent'
        bits.append(r==b)
    return int(bits[0]!=bits[1]), ', '.join(k+(' agrees' if x else ' differs') for k,x in zip('AB',bits))


def trial(n, directory):
    plan, meta = cases[n], issues[str(n)]
    tool = plan['tool']
    cli = []
    entry = dict(issue=n, cli=cli)

    def call(*args):
        # Start the CLI from the isolated contract directory.
        r = execute(directory, ['node',str(Path('../../bin/trialfuse.js').resolve()),*args])
        r['argv'][1] = '$TF/bin/trialfuse.js'
        cli.append(r)
        if r['rc'] not in ((0,1,5) if args[0]=='check' else (0,)):
            raise RuntimeError(r)
        return r['out']

    def save(name, data):
        entry[name] = encode(data)
        Path(directory, name).write_bytes(entry[name].encode())

    start = clock()
    cap = 1 + n%3
    lower = n%2
    opts = dict(version=2, project=f'Blood #{n}', scope='v0.0.28 Linux '+tool,
                question=plan['change']+' — does reference agreement flip?',
                proof='One repeated differential boundary justifies reviewing this pair as a regression test.',
                test='Run reference and Blood on controls, A and B per frozen plan SHA256 '+digest(encode(plan)),
                baseline_method=meta['url']+' body SHA256 '+meta['bodySHA256']+'; no new comparison run',
                metric='missing boundary' if lower else 'boundary',
                direction='lower' if lower else 'higher', min_score=0, max_score=1,
                min_gain=1, too_small=0, drop_mode='either' if n%3==0 else 'gain',
                max_overhead=2, max_trial_time=30, require_cost='yes', max_trial_usd=0,
                require_evidence='yes', aggregation='Two repeats. Benefit 1 iff A and B differ in agreement on exit and stdout (2758 JSON match lines only, 10696 error category). Zero baseline time/cost = no probe. Seconds from init through measurement, round budget up once.',
                validity_checks='Nonempty matching positive output with expected status, both reject negative, reference succeeds (10696/10936 must err), stable repeats, no signal/timeout. Scorer SHA256 '+digest(Path('run.py').read_text()),
                opportunity='One paired comparison', min_exposure=1, max_hours=f'{cap}m',
                max_usd=0, max_extend_hours=0, max_extend_usd=0, max_extend_days=0,
                follow_up='none', drop_if='External write outside sandbox',
                reopen_when='Different release or corrected measurement',
                next_investment='Review regression value and novelty locally')
    call('init',*[x for flag,val in opts.items() for x in ('--'+flag.replace('_','-'),str(val))])
    entry['frozen'] = Path(directory,'trialfuse.json').read_text()
    runs = {}
    for name in ['control','negative','A','B']:
        runs[name] = [probe(exe,plan[name]) for exe in [refs[tool],tool]*(2 if name in ('A','B') else 1)]
        if name=='negative':
            save('controls.json',dict(plan=plan, runs=runs))
    score, reason = judge(n,runs)
    elapsed = (clock()-start)/1e9
    save('pair.json',dict(plan=plan,runs=runs,seconds=elapsed,score=score,reason=reason))
    call('log',str(math.ceil(elapsed/60))+'m','--usd','0','--note','Automated case interval before recording')
    failed = reason=='Control failed'
    call('calibrate','--status','fail' if failed else 'pass','--note','Positive and rejection checks in controls.json','--evidence','controls.json')
    if not failed:
        args = ['invalid'] if score is None else [
            '--baseline',str(lower),'--with-it',str(abs(lower-score)),'--used','yes',
            '--baseline-time','0','--with-it-time',f'{elapsed:.6f}',
            '--baseline-usd','0','--with-it-usd','0','--validity','valid']
        call('result',*args,'--validity-reason',reason,'--assigned','1','--completed',str(int(score is not None)),
             '--evidence','pair.json','--note',plan['change'])
    call('check')
    entry['state'] = Path(directory,'trialfuse.json').read_text()
    receipt = json.loads(call('receipt'))
    entry['totalNs'] = clock()-start
    print(n, receipt['action'], reason, flush=True)
    return entry


if __name__=='__main__':
    assert set(map(int,issues))==set(cases) and len(cases)==50 and max(cases)<=11523
    subprocess.run(['sha256sum','-c','-'],input=''.join(line.replace('  '+name, '  '+__import__('shutil').which(name))
        for line in Path('tools.sha256').read_text().splitlines(True) for name in [line.split()[1]]),text=True,check=True)
    dest = Path(sys.argv[1])
    dest.mkdir()
    for n in cases:
        with tempfile.TemporaryDirectory() as d:
            record = trial(n,d)
            (dest/f'{n}.json').write_text(json.dumps(record,indent=2,ensure_ascii=False)+'\n')
