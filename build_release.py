"""Generate the explicit, checksummed website release list from the island index."""
import argparse
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MANIFEST = ROOT / 'site-release.json'
STATIC = re.compile(r'(?:assets/(?:[a-zA-Z0-9_-]+/)*)?[a-zA-Z0-9_-]+\.(?:html|css|js|mjs|wasm|png|jpg|jpeg|ico|webp|woff2|webmanifest)')
SERVER = {'public.php', 'reviews.php'}
CORE = {'motion.js', 'app.js', 'index.html', 'point-map.html'} | SERVER


def generate():
    index = json.loads((ROOT / 'islands.json').read_text())
    known = {name for card in index['islands'].values() for name in card['files']}
    paths = set(index['website'])
    if not CORE <= paths <= known or len(paths) != len(index['website']):
        raise ValueError('Missing, duplicate or unregistered website files')
    for name in paths:
        if name.startswith('test') or not (STATIC.fullmatch(name) or name in SERVER):
            raise ValueError(f'Not a website path: {name}')
    if not 1 <= len(paths) <= 256 or len({p.lower() for p in paths}) != len(paths):
        raise ValueError('Too many website files or duplicate names')
    build = int(re.search(r'data-build="(\d+)"', (ROOT / 'index.html').read_text())[1])
    files = []
    for name in sorted(paths):
        path = ROOT / name
        if path.resolve() != path or len(name) > 160:
            raise ValueError(f'Invalid path {name}')
        data = path.read_bytes()
        if not 0 < len(data) <= 30_000_000:
            raise ValueError(f'Invalid size {name}')
        if name.endswith(('.js', '.mjs', '.html')):
            text = data.decode()
            for ref, version in re.findall(r'\./([\w/-]+\.(?:html|js|mjs))\?v=(\d+)', text):
                if ref not in paths or int(version) != build:
                    raise ValueError(f'Unregistered or stale reference {ref} in {name}')
            for marker in re.findall(r'(?:data-build="|const (?:appBuild|motionBuild)=)(\d+)', text):
                if int(marker) != build:
                    raise ValueError(f'Inconsistent build in {name}')
        files.append({'path': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
    if sum(row['bytes'] for row in files) > 100_000_000:
        raise ValueError('Release larger than 100 MB')
    return json.dumps({'schema': 'sbs.release/1', 'build': build, 'files': files}, indent=2) + '\n'


def check():
    if not MANIFEST.exists() or MANIFEST.read_text() != generate():
        raise SystemExit('Refresh site-release.json with python3 build_release.py')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    if parser.parse_args().check:
        check()
    else:
        MANIFEST.write_text(generate())
