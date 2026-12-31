"""Restore only known local files. Never execute recorded commands."""
import collections
import hashlib
import json
import pathlib
import re
import subprocess
import sys
import tempfile

from run import cases, digest, encode, issues, judge

Path = pathlib.Path
root = Path(sys.argv[1] if len(sys.argv)>1 else '../..').resolve()
old = set()
for suffix in ['2026-12-30','50','scored','021']:
    f = Path('../../docs') / f'field-trial-blood-{suffix}.md'
    old.update(map(int, re.findall(r'(?:#|issues/|\| )(\d{3,5})\b', f.read_text())))
assert not old.intersection(cases)
if not __debug__:
    sys.exit('Run without Python optimization so assertions are active.')
assert len(cases)==50 and max(cases)<=11523
assert set(map(int,issues))==set(cases)=={int(f.stem) for f in Path('records').glob('*.json')}
summary = collections.Counter()
hashes = set()


def check(directory, command, status):
    p = subprocess.run(['node', root/'bin/trialfuse.js', command], cwd=directory,
                       capture_output=True, timeout=10, input=b'')
    assert p.returncode==status and not p.stderr, (n,command,p.stderr)
    return p.stdout


for n, spec in cases.items():
    record = json.loads(Path(f'records/{n}.json').read_text())
    state = json.loads(record['state'])
    initial = json.loads(record['frozen'])
    pair = json.loads(record['pair.json'])
    controls = json.loads(record['controls.json'])
    commands = record['cli']
    assert n==record['issue'] and state['version']==2
    assert initial['contractHash']==state['contractHash'] and initial['contract']==state['contract']
    assert not initial['results'] and not initial['spend'] and not initial['calibrations']
    hashes.add(state['contractHash'])
    assert spec==pair['plan']==controls['plan']
    assert digest(encode(spec)) in state['contract']['test']
    assert digest(Path('run.py').read_text()) in state['contract']['validityChecks']
    assert issues[str(n)]['bodySHA256'] in state['contract']['baselineMethod']
    runs = pair['runs']
    for key in ['control','negative']:
        assert runs[key]==controls['runs'][key] and len(runs[key])==2
    assert len(runs['A'])==len(runs['B'])==4
    assert all(x['start']>commands[0]['start'] for row in runs.values() for x in row)
    assert judge(n,runs)==(pair['score'],pair['reason'])
    assert 0<pair['seconds']<30 and len(state['spend'])==1 and state['spend'][0]['usd']==0
    assert state['spend'][0]['hours']==1/60 and not state['extension']
    outcome = {1:'KEEP',0:'DROP',None:'PARK'}[pair['score']]
    assert state['decision']['verdict']==outcome and len(state['results'])==1
    status = dict(KEEP=0,DROP=1,PARK=5)[outcome]
    assert commands[-2]['rc']==status
    assert [cmd['argv'][2] for cmd in commands]==['init','log','calibrate','result','check','receipt']
    assert all(c['rc']==0 for c in commands[:4]+commands[-1:])
    receipt = json.loads(commands[-1]['out'])
    assert receipt['action']==outcome and not receipt['actionIsPreview'] and not receipt['warnings']
    assert receipt['trial']['validity']==('INVALID' if outcome=='PARK' else 'VALID')
    result = state['results'][0]
    if outcome!='PARK':
        assert result['withItTime']==float(f"{pair['seconds']:.6f}") and result['baselineTime']==0
        assert result['baselineUsd']==result['withItUsd']==0
        sign = 1 if state['contract']['direction']=='higher' else -1
        assert sign*(result['withIt']-result['baseline'])==pair['score']
    with tempfile.TemporaryDirectory() as d:
        p = Path(d,'trialfuse.json')
        p.write_bytes(record['state'].encode())
        for entry in state['calibrations']+state['results']:
            proof = entry['evidence']
            assert proof['path'] in ('controls.json','pair.json')
            data = record[proof['path']].encode()
            assert hashlib.sha256(data).hexdigest()==proof['sha256']
            Path(d,proof['path']).write_bytes(data)
            summary['proofs']+=1
        assert check(d,'check',status)==commands[-2]['out'].encode()
        assert check(d,'receipt',0)==commands[-1]['out'].encode()
        assert p.read_bytes()==record['state'].encode()
    summary[outcome]+=1
    summary['cli calls']+=len(commands)
    summary['elapsed ns']+=record['totalNs']
    summary['cli ns']+=sum(c['ns'] for c in commands)
    summary['probe ns']+=sum(x['ns'] for row in runs.values() for x in row)
    summary['measured seconds']+=pair['seconds']
    summary['at exact time cap']+=int(state['contract']['maxHours']==1/60)
    summary[issues[str(n)]['state']]+=1

assert len(hashes)==50
print('50 distinct contracts. All check and receipt bytes match. State unchanged.')
print(dict(summary))
