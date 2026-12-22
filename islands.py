"""Validate the repository index and list direct providers and consumers for a change."""
import argparse
import json
from pathlib import Path
import re
import subprocess

root = Path(__file__).resolve().parent
manifest = json.loads((root / 'islands.json').read_text())
islands = manifest['islands']


def check():
    if manifest['schema'] != 'sbs.islands/1' or not (root / manifest['rules']).is_file():
        raise SystemExit('Invalid index version or shared rules')
    known = set()
    for key, card in islands.items():
        for field in ('files', 'entry', 'consult', 'rule'):
            if not card.get(field):
                raise SystemExit(f'{key} missing {field}')
        for provider in card['uses']:
            if provider not in islands or provider == key:
                raise SystemExit(f'Invalid dependency {key} -> {provider}')
        for path in card['files']:
            if not (root / path).is_file():
                raise SystemExit(f'Missing {path}')
            known.add(path)
    if (root / '.git').exists():
        tracked = subprocess.check_output(['git', 'ls-files', '-z'], cwd=root).decode().split('\0')
        missing = set(tracked) - known - {''}
        if missing:
            raise SystemExit(f'Unindexed files {sorted(missing)}')
    loader = (root / 'loader.php').read_text()
    shipped = set(re.findall(r"'([^']+)'", re.search(r'const SITE_FILES = (.*);', loader)[1]))
    if shipped != {p for p in known if p.endswith(('.html', '.js'))}:
        raise SystemExit('Installer and indexed runtime files differ')
    print(f'{len(islands)} islands, {len(known)} indexed files, {len(shipped)} installer files')


def review(names):
    owners = set()
    for name in names:
        matches = {k for k,v in islands.items() if name == k or name in v['files']}
        if not matches:
            raise SystemExit(f'Unknown island or file {name}. Read all cards and register new boundaries.')
        owners.update(matches)
    providers = {dep for k in owners for dep in islands[k]['uses']}
    consumers = {k for k,v in islands.items() if owners.intersection(v['uses'])}
    for k,v in islands.items():
        roles = [role for role,group in [('owner',owners),('provider',providers),('consumer',consumers)]
                 if k in group]
        if roles:
            print(f"\n{k} ({', '.join(roles)})\n  {v['entry']}\n  {v['consult']}\n  {v['rule']}")
            print('  ' + ' '.join(v['files']))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('names', nargs='*', help='island IDs or repository-relative paths')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    if args.check:
        check()
    if args.names or not args.check:
        review(args.names or islands)
