"""Post hoc reference checks only. No additional TrialFuse contracts or scores."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from run import cases, probe, execute, key

results = {}
for n in [2756, 2758, 11505, 10697]:
    data = json.loads(json.loads(Path(f'records/{n}.json').read_text())['pair.json'])
    results[n] = {}
    for name in 'AB':
        ref = probe('rg16', cases[n][name])
        results[n][name] = dict(reference=ref, agrees=key(n,ref)==key(n,data['runs'][name][1]))
results[11493] = {}
for name in 'AB':
    fixture = cases[11493][name]
    with TemporaryDirectory() as d:
        Path(d,'a').write_text(fixture['files']['a'])
        row = json.loads(json.loads(Path('records/11493.json').read_text())['pair.json'])['runs'][name]
        # First attempt only had a, but git reads the target named by +++ b.
        results[11493][name] = {}
        for target in ['a', 'b']:
            Path(d,target).write_text(fixture['files']['a'])
            results[11493][name][target] = [execute(d, ['git','apply','--check','-p0'], r['out']) for r in row[:2]]
print(json.dumps(results,indent=2))
