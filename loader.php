<?php
/**
 * Sight by Sound site loader.
 *
 * Replace loader.php in place and open it over HTTPS. The existing PIN is reused.
 * Requires PHP 8.1+, ZIP, cURL, sessions and private storage above the web root.
 * This installer never updates itself. Restrict administrative access.
 */
declare(strict_types=1);

const LOADER_VERSION = '5';
const LEGACY_MAIN = '786875dd431299d8594006c8d0bcf70221d52145';
const FIRST_RELEASE = 'f6708660b07c72ac9b839757ed423c301e07a9c8';
const FIRST_MANIFEST = '14d5b32c855368433c1efe63f6f22339e2921153b63f59f1dc8d2ab1823bc1fa';
// Only enable on a fresh, access-restricted installation. Disable after setup.
const ALLOW_PIN_SETUP = false;
const LOADER_REPO = 'efrgdgr0024345/sight-by-sound';
const LOADER_MAX_FILE = 30000000;
const LOADER_LOCK_SECONDS = 900;
const LOADER_MAX_FAILS = 8;

ini_set('display_errors', '0');
error_reporting(E_ALL);

function loader_h($value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES, 'UTF-8');
}

function loader_fail(string $message, array $lines = []): void
{
    loader_redirect([
        'kind' => 'bad',
        'title' => $message,
        'lines' => $lines,
    ]);
}

function loader_ok(string $message, array $lines = []): void
{
    loader_redirect([
        'kind' => 'ok',
        'title' => $message,
        'lines' => $lines,
    ]);
}

function loader_redirect(array $flash): void
{
    $_SESSION['flash'] = $flash;
    header('Location: loader.php', true, 303);
    header('Cache-Control: no-store');
    exit;
}

function loader_try_dir(string $dir): bool
{
    if (is_dir($dir)) {
        return is_writable($dir);
    }
    $old = error_reporting(0);
    $ok = mkdir($dir, 0700, true);
    error_reporting($old);
    return $ok && is_dir($dir) && is_writable($dir);
}

function loader_private_dir(): string
{
    $root = realpath($_SERVER['DOCUMENT_ROOT'] ?? '');
    if (!$root || $root === '/') {
        throw new RuntimeException('Cannot locate the document root.');
    }
    $dir = dirname($root) . '/sight-by-sound-' . substr(hash('sha256', __DIR__), 0, 12);
    if (is_link($dir) || !loader_try_dir($dir)) {
        throw new RuntimeException('Private storage above the document root is unavailable.');
    }
    return $dir;
}

function loader_pin_path(): string
{
    return loader_private_dir() . '/loader_pin.php';
}

function loader_load_pin(): ?array
{
    $path = loader_pin_path();
    if (is_link($path)) {
        throw new RuntimeException('Invalid PIN storage.');
    }
    if (!is_file($path)) {
        return null;
    }
    $data = include $path;
    if (!is_array($data) || empty($data['hash'])) {
        throw new RuntimeException('Invalid PIN state.');
    }
    return $data;
}

function loader_save_pin(array $state): void
{
    $path = loader_pin_path();
    $tmp = $path . '.' . bin2hex(random_bytes(8)) . '.tmp';
    $php = "<?php\nreturn " . var_export($state, true) . ";\n";
    if (file_put_contents($tmp, $php, LOCK_EX) !== strlen($php)) {
        @unlink($tmp);
        throw new RuntimeException('Could not store the PIN file.');
    }
    if (!rename($tmp, $path)) {
        @unlink($tmp);
        throw new RuntimeException('Could not store the PIN file.');
    }
    @chmod($path, 0600);
    if (function_exists('opcache_invalidate')) {
        @opcache_invalidate($path, true);
    }
}

function loader_session(): void
{
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    $local = PHP_SAPI === 'cli-server' && in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true);
    if (!$secure && !$local) {
        http_response_code(403);
        loader_page('Sight by Sound loader', '<p>Open the installer over HTTPS.</p>');
        exit;
    }
    $path = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/'));
    $path = rtrim($path, '/');
    if ($path === '') {
        $path = '/';
    }
    $sessions = loader_private_dir() . '/loader-sessions';
    if (is_link($sessions) || !loader_try_dir($sessions)) {
        throw new RuntimeException('Private sessions unavailable.');
    }
    ini_set('session.save_handler', 'files');
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_save_path($sessions);
    session_name('SBSLOADER');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => $path,
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    if (!session_start()) {
        throw new RuntimeException('Cannot start a session.');
    }
    $pin = loader_load_pin();
    if (isset($_SESSION['auth']) && ($_SESSION['auth'] !== ($pin['hash'] ?? null))) {
        $_SESSION = [];
    }
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(16));
    }
    $seen = (int) ($_SESSION['seen'] ?? 0);
    if ($seen > 0 && (time() - $seen) > 1800) {
        $_SESSION = ['csrf' => bin2hex(random_bytes(16))];
    }
    $_SESSION['seen'] = time();
}

function loader_csrf_ok(): bool
{
    $sent = $_POST['csrf'] ?? '';
    $real = $_SESSION['csrf'] ?? '';
    return is_string($sent) && is_string($real) && $real !== '' && hash_equals($real, $sent);
}

function loader_authed(): bool
{
    return !empty($_SESSION['auth']);
}

function loader_require_auth(): void
{
    if (!loader_authed()) {
        loader_fail('Enter your PIN first.');
    }
}

function loader_lock_left(?array $state): int
{
    if (!$state) {
        return 0;
    }
    return max(0, (int) ($state['locked_until'] ?? 0) - time());
}

function loader_curl(string $url, $out, string $accept, int $limit): void
{
    if (!function_exists('curl_init') || !class_exists('ZipArchive')) {
        throw new RuntimeException('Enable the PHP cURL and ZIP extensions.');
    }
    $ch = curl_init($url);
    $written = 0;
    curl_setopt_array($ch, [
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 12,
        CURLOPT_TIMEOUT => 100,
        CURLOPT_USERAGENT => 'sight-by-sound-loader/' . LOADER_VERSION,
        CURLOPT_HTTPHEADER => ['Accept: ' . $accept],
        CURLOPT_WRITEFUNCTION => static function ($ch, string $chunk) use ($limit, &$written, $out): int {
            $written += strlen($chunk);
            return $written <= $limit ? (int) fwrite($out, $chunk) : 0;
        },
    ]);
    if (!curl_exec($ch)) {
        throw new RuntimeException($written > $limit ? 'GitHub response too large.' : 'Could not download from GitHub. Retry later.');
    }
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    if ($code !== 200) {
        throw new RuntimeException('GitHub returned HTTP ' . $code . '. Retry later.');
    }
}

function loader_commit(): string
{
    $out = fopen('php://temp', 'w+b');
    try {
        loader_curl('https://api.github.com/repos/' . LOADER_REPO . '/commits/main',
            $out, 'application/vnd.github+json', 8000000);
        rewind($out);
        $sha = json_decode(stream_get_contents($out), true)['sha'] ?? null;
        if (!is_string($sha) || !preg_match('/^[0-9a-f]{40}$/D', $sha)) {
            throw new RuntimeException('GitHub did not supply a valid revision.');
        }
        // Only the exact known pre-manifest main revision uses this migration release.
        return $sha === LEGACY_MAIN ? FIRST_RELEASE : $sha;
    } finally {
        fclose($out);
    }
}

function loader_server(string $name): bool
{
    return in_array($name, ['public.php', 'reviews.php'], true);
}

function loader_target(string $name, bool $mkdir = false): string
{
    if (strlen($name) > 160 || str_starts_with($name, 'test') ||
        (!loader_server($name) && !preg_match('~^(?:assets/(?:[a-zA-Z0-9_-]+/)*)?[a-zA-Z0-9_-]+\.(?:html|css|js|mjs|wasm|png|jpg|jpeg|ico|webp|woff2|webmanifest)$~D', $name))) {
        throw new RuntimeException('Unsupported website path in the release.');
    }
    $dir = __DIR__;
    $parts = explode('/', $name);
    $leaf = array_pop($parts);
    foreach ($parts as $part) {
        $dir .= '/' . $part;
        if (is_link($dir) || (file_exists($dir) && !is_dir($dir))) {
            throw new RuntimeException('Unsafe folder for ' . $name);
        }
        if ($mkdir && !is_dir($dir) && !mkdir($dir, 0755)) {
            throw new RuntimeException('Could not create a folder for ' . $name);
        }
    }
    $path = $dir . '/' . $leaf;
    if (is_link($path) || (file_exists($path) && !is_file($path))) {
        throw new RuntimeException('Unsafe target for ' . $name);
    }
    return $path;
}

function loader_current(string $name): ?string
{
    clearstatcache();
    $path = loader_target($name);
    if (!file_exists($path)) {
        return null;
    }
    if (filesize($path) > LOADER_MAX_FILE || !($hash = hash_file('sha256', $path))) {
        throw new RuntimeException('Cannot safely back up ' . $name);
    }
    return $hash;
}

// Only read exact entries. Archive paths never become extraction destinations.
function loader_read(ZipArchive $zip, string $entry, int $limit, ?string $hash = null): string
{
    $index = $zip->locateName($entry);
    if ($index === false || !$zip->getExternalAttributesIndex($index, $system, $attr)) {
        throw new RuntimeException('Missing archive entry ' . $entry);
    }
    $info = $zip->statIndex($index);
    $type = ($attr >> 16) & 0170000;
    if (!$info || $info['size'] > $limit || ($system === ZipArchive::OPSYS_UNIX && $type && $type !== 0100000)) {
        throw new RuntimeException('Invalid archive entry ' . $entry);
    }
    $data = $zip->getFromIndex($index, $limit + 1);
    if ($data === false || strlen($data) !== $info['size'] || ($hash !== null && hash('sha256', $data) !== $hash)) {
        throw new RuntimeException('Verification failed for ' . $entry);
    }
    return $data;
}

function loader_stage(string $data, string $hash): string
{
    $tmp = loader_private_dir() . '/stage-' . bin2hex(random_bytes(12));
    if (file_put_contents($tmp, $data) !== strlen($data) || hash_file('sha256', $tmp) !== $hash) {
        @unlink($tmp);
        throw new RuntimeException('Cannot stage the release. Check free space and permissions.');
    }
    return $tmp;
}

function loader_validate_build(string $name, string $data, int $build, array $paths): void
{
    $markers = ['app.js' => 'const appBuild=', 'motion.js' => 'const motionBuild=',
        'index.html' => 'data-build="', 'point-map.html' => 'data-build="'];
    if (isset($markers[$name]) &&
        !preg_match('~' . preg_quote($markers[$name], '~') . $build . '(?![0-9])~', $data)) {
        throw new RuntimeException('Wrong build in ' . $name);
    }
    if (preg_match('/\.(?:html|m?js)$/D', $name)) {
        preg_match_all('~\./([\w/-]+\.(?:html|m?js))\?v=(\d+)~', $data, $refs, PREG_SET_ORDER);
        foreach ($refs as $ref) {
            if (!isset($paths[$ref[1]]) || (int) $ref[2] !== $build) {
                throw new RuntimeException('Missing or stale dependency ' . $ref[1] . ' in ' . $name);
            }
        }
    }
}

function loader_plan(ZipArchive $zip, string $sha, ?array &$staged = null): array
{
    $root = 'sight-by-sound-' . $sha . '/';
    $raw = loader_read($zip, $root . 'site-release.json', 128000, $sha === FIRST_RELEASE ? FIRST_MANIFEST : null);
    $spec = json_decode($raw, true, 8);
    $build = $spec['build'] ?? null;
    $files = $spec['files'] ?? null;
    if (($spec['schema'] ?? '') !== 'sbs.release/1' || !is_int($build) || $build < 27 ||
        !is_array($files) || !array_is_list($files) || count($files) > 256) {
        throw new RuntimeException('Unsupported release manifest. No files installed.');
    }
    $seen = $paths = [];
    $total = 0;
    foreach ($files as $row) {
        $name = $row['path'] ?? null;
        $bytes = $row['bytes'] ?? null;
        if (!is_string($name) || isset($seen[strtolower($name)]) || !is_int($bytes) ||
            $bytes < 1 || $bytes > LOADER_MAX_FILE || ($total += $bytes) > 100000000 ||
            !is_string($row['sha256'] ?? null) || !preg_match('/^[a-f0-9]{64}$/D', $row['sha256'])) {
            throw new RuntimeException('Invalid or duplicate manifest entry.');
        }
        loader_target($name);
        $seen[strtolower($name)] = true;
        $paths[$name] = $row;
    }
    foreach (['app.js', 'motion.js', 'index.html', 'point-map.html', 'public.php', 'reviews.php'] as $required) {
        if (!isset($paths[$required])) {
            throw new RuntimeException('Incomplete release. Missing ' . $required);
        }
    }
    $changes = [];
    foreach ($paths as $name => $row) {
        $data = loader_read($zip, $root . $name, $row['bytes'], $row['sha256']);
        if (strlen($data) !== $row['bytes']) {
            throw new RuntimeException('Wrong file length for ' . $name);
        }
        loader_validate_build($name, $data, $build, $paths);
        $old = loader_current($name);
        if ($old !== $row['sha256']) {
            $changes[$name] = ['before' => $old, 'after' => $row['sha256']];
            if ($staged !== null) {
                $staged[$name] = loader_stage($data, $row['sha256']);
            }
        }
        unset($data);
    }
    // Publish modules first, entry scripts and HTML last.
    $order = ['app.js' => 1, 'point-map.html' => 2, 'index.html' => 3];
    uksort($changes, fn($a, $b) => ($order[$a] ?? 0) <=> ($order[$b] ?? 0));
    $token = hash('sha256', $sha . $raw . json_encode($changes, JSON_THROW_ON_ERROR));
    return compact('sha', 'build', 'changes', 'total', 'token', 'paths');
}

function loader_release(?array &$staged = null): array
{
    $sha = loader_commit();
    $tmp = loader_private_dir() . '/download-' . bin2hex(random_bytes(12));
    $out = fopen($tmp, 'xb');
    if (!$out) {
        throw new RuntimeException('Unable to store the release archive.');
    }
    try {
        loader_curl('https://codeload.github.com/' . LOADER_REPO . '/zip/' . $sha,
            $out, 'application/octet-stream', 125000000);
        fclose($out);
        $zip = new ZipArchive();
        if ($zip->open($tmp, ZipArchive::RDONLY | ZipArchive::CHECKCONS) !== true) {
            throw new RuntimeException('GitHub did not return a complete ZIP.');
        }
        return loader_plan($zip, $sha, $staged);
    } finally {
        if (is_resource($out)) {
            fclose($out);
        }
        unset($zip);
        @unlink($tmp);
    }
}

// The journal stays outside the document root. A crash leaves a recovery
// action available even if GitHub cannot be reached.
function loader_journal(bool $pending): string
{
    return loader_private_dir() . ($pending ? '/pending-v5.json' : '/previous-v5.json');
}

function loader_publish(string $name, string $tmp, string $expected): void
{
    $target = loader_target($name, true);
    $mode = is_file($target) ? (fileperms($target) & 0666) : 0644;
    // PHP may emulate cross-filesystem rename with a non-atomic copy.
    if (stat(dirname($target))['dev'] !== stat(dirname($tmp))['dev'] ||
        !chmod($tmp, $mode) || !rename($tmp, $target)) {
        throw new RuntimeException('Could not publish ' . $name);
    }
    if (str_ends_with($name, '.php') && function_exists('opcache_invalidate')) {
        @opcache_invalidate($target, true);
    }
    if (loader_current($name) !== $expected) {
        throw new RuntimeException('Verification failed after writing ' . $name);
    }
}

function loader_backup(array $changes): string
{
    $name = 'backup-' . gmdate('Ymd-His') . '-' . bin2hex(random_bytes(6)) . '.zip';
    $path = loader_private_dir() . '/' . $name;
    $zip = new ZipArchive();
    if ($zip->open($path, ZipArchive::CREATE | ZipArchive::EXCL) !== true) {
        throw new RuntimeException('Cannot start a private backup.');
    }
    $metadata = json_encode($changes, JSON_THROW_ON_ERROR);
    $size = 0;
    $zip->addFromString('restore.json', $metadata);
    foreach ($changes as $file => $item) {
        if (loader_current($file) !== $item['before']) {
            throw new RuntimeException('Website changed during backup. Review the update again.');
        }
        if ($item['before'] !== null) {
            $target = loader_target($file);
            if (($size += filesize($target)) > 100000000 || !$zip->addFile($target, $file)) {
                throw new RuntimeException('Cannot back up ' . $file);
            }
        }
    }
    if (!$zip->close() || $zip->open($path, ZipArchive::RDONLY | ZipArchive::CHECKCONS) !== true) {
        throw new RuntimeException('Cannot verify the backup. No files installed.');
    }
    loader_read($zip, 'restore.json', 150000, hash('sha256', $metadata));
    foreach ($changes as $file => $item) {
        if ($item['before'] !== null) {
            loader_read($zip, $file, LOADER_MAX_FILE, $item['before']);
        }
    }
    $zip->close();
    $hash = hash_file('sha256', $path);
    if (!$hash) {
        throw new RuntimeException('Cannot verify the backup.');
    }
    $record = json_encode(['backup' => $name, 'hash' => $hash], JSON_THROW_ON_ERROR);
    $tmp = loader_stage($record, hash('sha256', $record));
    if (!rename($tmp, loader_journal(true))) {
        @unlink($tmp);
        throw new RuntimeException('Cannot save the recovery record.');
    }
    return $name;
}

function loader_restore(bool $pending): void
{
    $journal = loader_journal($pending);
    $record = json_decode((string) file_get_contents($journal), true, 4);
    $name = $record['backup'] ?? '';
    if (!is_string($name) || !preg_match('/^backup-\d{8}-\d{6}-[a-f0-9]{12}\.zip$/D', $name)) {
        throw new RuntimeException('Invalid backup reference.');
    }
    $path = loader_private_dir() . '/' . $name;
    $zip = new ZipArchive();
    if (is_link($path) || !is_file($path) || hash_file('sha256', $path) !== $record['hash'] ||
        $zip->open($path, ZipArchive::RDONLY | ZipArchive::CHECKCONS) !== true) {
        throw new RuntimeException('Cannot verify the private backup. Check ' . $name);
    }
    $changes = json_decode(loader_read($zip, 'restore.json', 150000), true, 6, JSON_THROW_ON_ERROR);
    $staged = [];
    try {
        foreach ($changes as $file => $item) {
            $current = loader_current($file);
            if ($current === $item['before']) {
                continue;
            }
            if ($current !== $item['after']) {
                throw new RuntimeException('Restore stopped to protect local edits to ' . $file);
            }
            $staged[$file] = $item['before'] === null ? null :
                loader_stage(loader_read($zip, $file, LOADER_MAX_FILE, $item['before']), $item['before']);
        }
        // Mark an explicit restore as pending too, so a timeout can be retried.
        if (!$pending && !rename($journal, loader_journal(true))) {
            throw new RuntimeException('Cannot start restore.');
        }
        // Restore the previous entry points before removing newly introduced files.
        foreach (array_reverse($staged, true) as $file => $tmp) {
            if (loader_current($file) !== $changes[$file]['after']) {
                throw new RuntimeException('File changed during restore. Check ' . $file);
            }
            if ($tmp !== null) {
                loader_publish($file, $tmp, $changes[$file]['before']);
            } elseif (!unlink(loader_target($file))) {
                throw new RuntimeException('Cannot remove ' . $file);
            }
        }
        if (!unlink(loader_journal(true))) {
            throw new RuntimeException('Check recovery record permissions.');
        }
    } finally {
        loader_cleanup($staged);
    }
}

function loader_cleanup(array $staged): void
{
    foreach ($staged as $tmp) {
        if ($tmp !== null && is_file($tmp)) {
            @unlink($tmp);
        }
    }
}

function loader_install(array $release, array $staged, bool $withPhp): string
{
    if (is_file(loader_journal(true))) {
        throw new RuntimeException('Recover the interrupted update first.');
    }
    $changes = $release['changes'];
    if (!$withPhp) {
        unset($changes['reviews.php'], $changes['public.php']);
    }
    if (!$changes) {
        return 'No selected changes.';
    }
    $backup = loader_backup($changes);
    try {
        foreach ($changes as $name => $item) {
            if (loader_current($name) !== $item['before']) {
                throw new RuntimeException('Site changed while installing ' . $name);
            }
            loader_publish($name, $staged[$name], $item['after']);
        }
        foreach ($release['paths'] as $name => $row) {
            if (($withPhp || !loader_server($name)) && loader_current($name) !== $row['sha256']) {
                throw new RuntimeException('Final check failed for ' . $name);
            }
        }
        if (!rename(loader_journal(true), loader_journal(false))) {
            throw new RuntimeException('Cannot finish recording this installation.');
        }
    } catch (Throwable $error) {
        try {
            loader_restore(true);
        } catch (Throwable $recovery) {
            throw new RuntimeException('Recovery required. ' . $recovery->getMessage() . ' Backup ' . $backup);
        }
        throw new RuntimeException('Changes rolled back. ' . $error->getMessage());
    }
    return 'Installed Build ' . $release['build'] . '. Verified the selected files. Private backup ' . $backup;
}

function loader_sync(): string
{
    $token = $_POST['preview'] ?? '';
    if (!is_string($token) || !hash_equals($_SESSION['preview'] ?? 'missing', $token) || empty($_SESSION['preview'])) {
        throw new RuntimeException('Review the release again before updating.');
    }
    unset($_SESSION['preview']);
    $staged = [];
    try {
        $release = loader_release($staged);
        if (!hash_equals($release['token'], $token)) {
            throw new RuntimeException('The site or GitHub release has changed. Check the new preview.');
        }
        return loader_install($release, $staged, ($_POST['php'] ?? '') === 'yes');
    } finally {
        loader_cleanup($staged);
    }
}

function loader_handle_post(?array $pin): void
{
    if (!loader_csrf_ok()) {
        loader_fail('The form expired. Reload the page and try again.');
    }
    $action = (string) ($_POST['action'] ?? '');
    try {
        if ($action === 'setpin' && ALLOW_PIN_SETUP) {
            if ($pin !== null) {
                loader_fail('A PIN is already set.');
            }
            $a = trim((string) ($_POST['pin'] ?? ''));
            $b = trim((string) ($_POST['pin2'] ?? ''));
            if (!preg_match('/^\d{6,12}$/', $a)) {
                loader_fail('Use a PIN of 6 to 12 digits.');
            }
            if (!hash_equals($a, $b)) {
                loader_fail('The two PIN entries did not match.');
            }
            loader_save_pin([
                'hash' => password_hash($a, PASSWORD_DEFAULT),
                'fails' => 0,
                'locked_until' => 0,
                'created' => date('c'),
            ]);
            session_regenerate_id(true);
            $_SESSION['auth'] = loader_load_pin()['hash'];
            $_SESSION['csrf'] = bin2hex(random_bytes(16));
            loader_ok('PIN saved. Review the release before updating.');
        }
        if ($action === 'login') {
            if ($pin === null) {
                loader_fail('Set a PIN first.');
            }
            $left = loader_lock_left($pin);
            if ($left > 0) {
                loader_fail('Too many tries. Wait ' . (int) ceil($left / 60) . ' minutes.');
            }
            $given = trim((string) ($_POST['pin'] ?? ''));
            if (!password_verify($given, (string) ($pin['hash'] ?? ''))) {
                $pin['fails'] = (int) ($pin['fails'] ?? 0) + 1;
                if ($pin['fails'] >= LOADER_MAX_FAILS) {
                    $pin['fails'] = 0;
                    $pin['locked_until'] = time() + LOADER_LOCK_SECONDS;
                }
                loader_save_pin($pin);
                loader_fail('Wrong PIN.');
            }
            $pin['fails'] = 0;
            $pin['locked_until'] = 0;
            loader_save_pin($pin);
            session_regenerate_id(true);
            $_SESSION['auth'] = loader_load_pin()['hash'];
            $_SESSION['csrf'] = bin2hex(random_bytes(16));
            loader_ok('PIN accepted.');
        }
        if ($action === 'logout') {
            $_SESSION = [];
            loader_redirect(['kind' => 'ok', 'title' => 'Signed out.', 'lines' => []]);
        }
        if ($pin === null) {
            loader_fail('PIN unavailable.');
        }
        loader_require_auth();
        if ($action === 'update') {
            loader_ok(loader_sync());
        }
        if ($action === 'restore' && ($_POST['confirm'] ?? '') === 'yes') {
            $pending = is_file(loader_journal(true));
            $path = loader_journal($pending);
            if (!is_file($path) || !is_string($_POST['record'] ?? null) ||
                !hash_equals(hash_file('sha256', $path), $_POST['record'])) {
                loader_fail('The backup changed. Check again.');
            }
            loader_restore($pending);
            loader_ok('Previous website files restored.');
        }
        loader_fail('Unknown action.');
    } catch (Throwable $e) {
        loader_fail($e->getMessage());
    }
}

function loader_field(string $csrf): string
{
    return '<input type="hidden" name="csrf" value="' . loader_h($csrf) . '">';
}

function loader_page(string $title, string $body): void
{
    header('Content-Type: text/html; charset=utf-8');
    header('X-Frame-Options: DENY');
    header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex, nofollow');
    echo '<!doctype html><html lang="en"><head><meta charset="utf-8">';
    echo '<meta name="viewport" content="width=device-width, initial-scale=1">';
    echo '<meta name="robots" content="noindex, nofollow">';
    echo '<title>' . loader_h($title) . '</title><style>';
    echo 'body{margin:0;background:#10161c;color:#e7eef4;font:16px/1.45 system-ui,sans-serif}';
    echo 'main{max-width:740px;margin:0 auto;padding:28px 16px 64px}';
    echo 'h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:0 0 8px}';
    echo 'a{color:#8fd0ff}.card{background:#1b242e;border:1px solid #31404e;border-radius:12px;padding:16px;margin:14px 0}';
    echo 'button{min-height:44px;background:#3dd68c;color:#062116;border:0;border-radius:8px;padding:10px 14px;font-weight:700;cursor:pointer}';
    echo 'button.secondary{background:#243240;color:#e7eef4}button.danger{background:#a63736;color:#fff}';
    echo 'input[type=password],input[type=text]{width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #3d5162;background:#0e141a;color:#fff}';
    echo 'label.stack{display:block;margin:10px 0 4px;color:#9eb0c0;font-size:13px}';
    echo '.muted{color:#9eb0c0;font-size:14px}.ok{color:#8dffb8}.bad{color:#ff9b98}';
    echo 'ul{margin:8px 0 0;padding-left:18px;max-height:260px;overflow:auto;font-family:ui-monospace,monospace;font-size:14px}';
    echo '.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}main{overflow-wrap:anywhere}form{margin:0}input[type=checkbox]{width:20px;height:20px;vertical-align:middle}';
    echo '</style></head><body><main><h1>' . loader_h($title) . '</h1>';
    echo $body;
    echo '<p class="muted">Loader v' . loader_h(LOADER_VERSION) . ' · ' . loader_h(LOADER_REPO) . ' · Private installer</p>';
    echo '</main></body></html>';
}

function loader_flash_html(): string
{
    if (empty($_SESSION['flash']) || !is_array($_SESSION['flash'])) {
        return '';
    }
    $flash = $_SESSION['flash'];
    unset($_SESSION['flash']);
    $kind = ($flash['kind'] ?? '') === 'bad' ? 'bad' : 'ok';
    $html = '<div class="card"><strong class="' . $kind . '">' . loader_h($flash['title'] ?? '') . '</strong>';
    $lines = $flash['lines'] ?? [];
    if (is_array($lines) && $lines) {
        $html .= '<ul>';
        foreach ($lines as $line) {
            $html .= '<li>' . loader_h($line) . '</li>';
        }
        $html .= '</ul>';
    }
    return $html . '</div>';
}

function loader_render(?array $pin): void
{
    $csrf = loader_h($_SESSION['csrf'] ?? '');
    $flash = loader_flash_html();
    if ($pin === null) {
        if (!ALLOW_PIN_SETUP) {
            loader_page('Sight by Sound loader', '<div class="card bad">Existing PIN unavailable. Check the original site path and private folder. New PIN setup is disabled.</div>');
            return;
        }
        $body = $flash . '<div class="card"><h2>Set a PIN</h2>'
            . '<p class="muted">Choose a PIN of 6 to 12 digits. Review the release before installing.</p>'
            . '<form method="post">' . loader_field($csrf)
            . '<input type="hidden" name="action" value="setpin">'
            . '<label class="stack" for="pin">PIN</label><input id="pin" type="password" name="pin" inputmode="numeric" autocomplete="new-password" required>'
            . '<label class="stack" for="pin2">PIN again</label><input id="pin2" type="password" name="pin2" inputmode="numeric" autocomplete="new-password" required>'
            . '<div class="row"><button type="submit">Save PIN</button></div></form></div>';
        loader_page('Sight by Sound loader', $body);
        return;
    }
    if (!loader_authed()) {
        $left = loader_lock_left($pin);
        $note = $left > 0 ? '<p class="bad">Too many tries. Wait ' . (int) ceil($left / 60) . ' minutes.</p>' : '';
        $body = $flash . '<div class="card"><h2>Enter PIN</h2>' . $note
            . '<form method="post">' . loader_field($csrf)
            . '<input type="hidden" name="action" value="login">'
            . '<label class="stack" for="pin">PIN</label><input id="pin" type="password" name="pin" inputmode="numeric" autocomplete="current-password" required>'
            . '<div class="row"><button type="submit">Continue</button></div></form></div>';
        loader_page('Sight by Sound loader', $body);
        return;
    }

    $body = $flash . '<div class="row"><a href="./index.html">Open site</a>'
        . '<a href="./index.html?laboratory">Laptop lab</a><a href="./loader.php">Check again</a>'
        . '<form method="post">' . loader_field($csrf)
        . '<input type="hidden" name="action" value="logout"><button class="secondary">Sign out</button></form></div>';
    $pending = is_file(loader_journal(true));
    $journal = loader_journal($pending);
    $recovery = '';
    if (is_file($journal)) {
        $label = $pending ? 'Recover interrupted installation' : 'Restore previous files';
        $recovery = '<section class="card"><h2>' . $label . '</h2><form method="post">' . loader_field($csrf)
            . '<input type="hidden" name="action" value="restore">'
            . '<input type="hidden" name="record" value="' . loader_h(hash_file('sha256', $journal)) . '">'
            . '<label><input type="checkbox" required name="confirm" value="yes"> Undo the last changes, including new files added by the installer.</label>'
            . '<div class="row"><button class="danger">' . $label . '</button></div></form></section>';
    }
    if (!$pending) {
        try {
            $status = loader_release();
            $changes = $status['changes'];
            $php = array_filter(array_keys($changes), 'loader_server');
            $browser = count($changes) - count($php);
            $source = $status['sha'] === FIRST_RELEASE ? 'Pinned upgrade' : 'GitHub main';
            $body .= '<section class="card"><h2>Build ' . $status['build'] . ' · ' . $source . '</h2>'
                . '<p class="muted">GitHub revision ' . substr($status['sha'], 0, 12) . ' · '
                . count($status['paths']) . ' files verified · ' . number_format($status['total'] / 1024, 1) . ' KiB</p>';
            if (!$changes) {
                $body .= '<p class="ok">Up to date. All website files match.</p>';
            } else {
                $_SESSION['preview'] = $status['token'];
                $body .= '<p>' . $browser . ' browser files to install · ' . count($php) . ' optional PHP changes</p><ul>';
                foreach ($changes as $name => $change) {
                    $body .= '<li>' . ($change['before'] === null ? 'Add ' : 'Replace ') . loader_h($name)
                        . (loader_server($name) ? ' (optional)' : '') . '</li>';
                }
                $body .= '</ul><form method="post">' . loader_field($csrf)
                    . '<input type="hidden" name="action" value="update">'
                    . '<input type="hidden" name="preview" value="' . $status['token'] . '">';
                if ($php) {
                    $body .= '<p><label><input type="checkbox" name="php" value="yes" ' . ($browser ? '' : 'required')
                        . '> Also install the server code for ' . loader_h(implode(', ', $php)) . '</label>'
                        . '<br><span class="muted">This replaces any local edits to the listed PHP scripts. Recordings stay private.</span></p>';
                }
                $body .= '<p class="muted">A private backup is verified before publication. Update when nobody is recording. Reload open tabs afterwards.</p>'
                    . '<button type="submit">Update</button></form>';
            }
            $body .= '</section>';
        } catch (Throwable $error) {
            $body .= '<div class="card bad" role="alert">' . loader_h($error->getMessage()) . '</div>';
        }
    } else {
        $body .= '<p class="bad" role="alert">A previous operation did not finish. Recover it before updating.</p>';
    }
    loader_page('Sight by Sound loader', $body . $recovery);
}

// CLI tests load the same functions in an isolated copy of this file.
if (PHP_SAPI === 'cli') {
    return;
}

try {
    loader_session();
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $lock = fopen(loader_private_dir() . '/update.lock', 'c');
        if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
            loader_fail('Another installation is busy. Wait and check again.');
        }
        loader_handle_post(loader_load_pin());
    }
    loader_render(loader_load_pin());
} catch (Throwable $error) {
    http_response_code(500);
    loader_page('Sight by Sound loader', '<p>Check PHP permissions for private storage above the document root and the existing PIN file.</p>');
}
