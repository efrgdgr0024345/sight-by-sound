"""Offline loader integration. Use PHP CLI with ZipArchive. Run only in a temporary site."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
SHA = 'a' * 40
PHP = os.getenv('PHP_BIN', 'php')


def fixture(path, case):
    prefix = 'sight-by-sound-' + SHA + '/'
    spec = json.loads((ROOT / 'site-release.json').read_text())
    files = {row['path']: (ROOT / row['path']).read_bytes() for row in spec['files']}
    extra = b'body { color: navy }'
    name = 'assets/styles/theme.css'
    files[name] = extra
    spec['files'].append(dict(path=name, bytes=len(extra), sha256=hashlib.sha256(extra).hexdigest()))
    if case == 'corrupt':
        files['app.js'] = b'x' + files['app.js'][1:]
    elif case == 'missing':
        del files['handheld.js']
    elif case == 'duplicate':
        spec['files'].append(spec['files'][-1])
    elif case == 'mixed':
        spec['build'] += 1
    elif case == 'omitted':
        spec['files'] = [f for f in spec['files'] if f['path'] != 'reconstruction.js']
    with zipfile.ZipFile(path / (case + '.zip'), 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            archive.writestr(prefix + name, data)
        archive.writestr(prefix + 'site-release.json', json.dumps(spec))
        archive.writestr(prefix + 'unlisted.txt', 'never deploy')


CHECK = r'''<?php
declare(strict_types=1);
$_SERVER['DOCUMENT_ROOT'] = __DIR__ . '/www';
chdir(__DIR__ . '/www/site');
require 'loader.php';
function check(bool $ok, string $message): void {
    if (!$ok) throw new RuntimeException($message);
}
function rejects(callable $fn, string $reason): void {
    try { $fn(); }
    catch (RuntimeException $error) {
        check(str_contains($error->getMessage(), $reason), $error->getMessage());
        return;
    }
    throw new RuntimeException('Expected rejection ' . $reason);
}
function plan(string $case, ?array &$staged = null): array {
    $zip = new ZipArchive();
    check($zip->open(__DIR__ . '/' . $case . '.zip') === true, 'zip');
    return loader_plan($zip, str_repeat('a', 40), $staged);
}
function original(): void {
    check(file_get_contents('index.html') === 'old home' && file_get_contents('app.js') === 'old app', 'previous files');
    check(!file_exists('point-map.html') && !file_exists('assets/styles/theme.css'), 'new files removed');
    check(file_get_contents('public.php') === 'custom' && !file_exists('reviews.php'), 'PHP originals');
    check(!file_exists('unlisted.txt') && file_get_contents('local.txt') === 'keep', 'unrelated files');
    check(file_get_contents(loader_private_dir() . '/recording') === 'keep', 'private data');
}
file_put_contents('index.html', 'old home');
file_put_contents('app.js', 'old app');
file_put_contents('public.php', 'custom');
file_put_contents('local.txt', 'keep');
file_put_contents(loader_private_dir() . '/recording', 'keep');
$loader = hash_file('sha256', 'loader.php');
foreach (['../data.js', 'assets/../site.js', 'assets/new.php', 'loader.php', '.htaccess', 'test.js'] as $name) {
    rejects(fn() => loader_target($name), 'Unsupported');
}
foreach (['corrupt'=>'Verification failed','missing'=>'Missing archive', 'mixed'=>'Wrong build',
          'duplicate'=>'duplicate', 'omitted'=>'stale dependency'] as $case=>$reason) {
    rejects(fn() => plan($case), $reason);
}
symlink(__DIR__, 'assets');
rejects(fn() => plan('valid'), 'Unsafe folder');
unlink('assets');
original();
$preview = plan('valid');
file_put_contents('app.js', 'local edit');
check($preview['token'] !== plan('valid')['token'], 'preview invalidation');
file_put_contents('app.js', 'old app');
$staged = [];
$release = plan('valid', $staged);
check(array_key_last($release['changes']) === 'index.html', 'entry last');
// Simulate a failed final rename by removing a staged file after verification.
unlink($staged['index.html']);
rejects(fn() => @loader_install($release, $staged), 'rolled back');
loader_cleanup($staged);
original();
check(!file_exists(loader_journal(true)), 'completed rollback');
// Simulate a process dying with a journal and only part of the release published.
$staged = [];
$release = plan('valid', $staged);
loader_backup($release['changes']);
loader_publish('app.js', $staged['app.js'], $release['changes']['app.js']['after']);
loader_cleanup($staged);
rejects(fn() => loader_install($release, []), 'Recover');
loader_restore(true);
original();
$staged = [];
$release = plan('valid', $staged);
loader_install($release, $staged);
loader_cleanup($staged);
check(is_file('assets/styles/theme.css') && !file_exists('unlisted.txt'), 'manifest scope');
check(is_file('reviews.php') && file_get_contents('public.php') !== 'custom', 'both server files updated');
check(plan('valid')['changes'] === [], 'repeat install');
$app = file_get_contents('app.js');
file_put_contents('app.js', 'private edit');
rejects(fn() => loader_restore(false), 'local edits');
check(file_get_contents('app.js') === 'private edit', 'restore respects edits');
file_put_contents('app.js', $app);
loader_restore(false);
original();

// A server-only change uses the same update and restore path.
$staged = [];
$release = plan('valid', $staged);
loader_install($release, $staged);
loader_cleanup($staged);
file_put_contents('reviews.php', 'older server');
$staged = [];
$release = plan('valid', $staged);
check(array_keys($release['changes']) === ['reviews.php'], 'PHP-only preview');
loader_install($release, $staged);
loader_cleanup($staged);
check(plan('valid')['changes'] === [], 'PHP-only update');
loader_restore(false);
check(file_get_contents('reviews.php') === 'older server' && file_get_contents('app.js') === $app, 'PHP-only restore');
check($loader === hash_file('sha256', 'loader.php'), 'self-update');
check(!glob(loader_private_dir() . '/stage-*'), 'temporary file cleanup');
echo "Archive, manifest, preview, staging, rollback, interruption, restore, mixed and PHP-only updates passed.\n";
'''

with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp)
    site = folder / 'www/site'
    site.mkdir(parents=True)
    shutil.copyfile(ROOT / 'loader.php', site / 'loader.php')
    for case in ('valid', 'corrupt', 'missing', 'mixed', 'duplicate', 'omitted'):
        fixture(folder, case)
    (folder / 'run.php').write_text(CHECK)
    subprocess.run([PHP, '-d', 'log_errors=1', str(folder / 'run.php')], cwd=folder, check=True)
