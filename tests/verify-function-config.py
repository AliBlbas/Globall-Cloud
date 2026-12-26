"""Negative controls for the deployment config, using in-memory copies only."""
from copy import deepcopy
from pathlib import Path
import runpy
import tomllib

root = Path(__file__).resolve().parents[1]
check = runpy.run_path(str(root / 'scripts' / 'verify-function-config.py'))['check']
with (root / 'supabase' / 'config.toml').open('rb') as source:
    config = tomllib.load(source)
names = set(config['functions'])
assert not check(config, names)
for name in sorted(names):
    modified = deepcopy(config)
    record = modified['functions'][name]
    actual = record.pop('verify_jwt')
    assert check(modified, names), f'missing JWT policy on {name}'
    for wrong in (not actual, int(actual), str(actual).lower()):
        record['verify_jwt'] = wrong
        assert check(modified, names), f'incorrect JWT policy on {name}'
    assert check(config, names - {name}), f'missing source for {name}'
assert check(config, names | {'new-handler'})
modified = deepcopy(config)
modified['auth']['enable_anonymous_sign_ins'] = True
assert check(modified, names)
print(f'JWT policy changes and missing entries rejected for all {len(names)} functions')
