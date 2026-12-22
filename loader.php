<?php
/**
 * Sight by Sound site loader.
 *
 * 1. Upload this file into the same folder as index.html.
 * 2. Open it in a browser. Set a PIN. It downloads the project from GitHub.
 * 3. Open it again later. It checks GitHub and updates in one click.
 *
 * Restrict first access until you set the PIN. Requires PHP cURL and ZipArchive.
 */
declare(strict_types=1);

const LOADER_VERSION = '4';
const LOADER_REPO = 'efrgdgr0024345/sight-by-sound';
const LOADER_BRANCH = 'main';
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

const SITE_FILES = ['motion.js', 'world-map.js', 'xr-survey.js', 'room-map.js', 'review-zip.js', 'handheld.js', 'point-map.js', 'point-view.js', 'reconstruction.js', 'lab-map.js', 'point-map.html', 'app.js', 'index.html'];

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
    $tmp = $path . '.tmp';
    $php = "<?php\nreturn " . var_export($state, true) . ";\n";
    if (file_put_contents($tmp, $php, LOCK_EX) === false) {
        throw new RuntimeException('Could not store the PIN file.');
    }
    if (!rename($tmp, $path)) {
        @unlink($tmp);
        throw new RuntimeException('Could not store the PIN file.');
    }
    @chmod($path, 0600);
}

function loader_session(): void
{
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    $path = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/'));
    $path = rtrim($path, '/');
    if ($path === '') {
        $path = '/';
    }
    session_name('SBSLOADER');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => $path,
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();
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

function loader_curl(string $url, $outHandle, array $headers): array
{
    if (!function_exists('curl_init')) {
        throw new RuntimeException('This host does not have cURL, so GitHub cannot be reached.');
    }
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_MAXREDIRS => 3,
        CURLOPT_TIMEOUT => 120,
        CURLOPT_USERAGENT => 'sight-by-sound-loader/' . LOADER_VERSION,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_FILE => $outHandle,
    ]);
    $ok = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $final = (string) curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
    $err = curl_error($ch);
    curl_close($ch);
    $host = (string) parse_url($final, PHP_URL_HOST);
    $allowed = ['github.com', 'codeload.github.com', 'api.github.com'];
    if (!$ok || !in_array($host, $allowed, true)) {
        throw new RuntimeException('Could not reach GitHub' . ($err !== '' ? ' (' . $err . ')' : '.'));
    }
    return ['code' => $code, 'url' => $final];
}

function loader_github_commit(): array
{
    $tmp = fopen('php://temp', 'w+b');
    try {
        $res = loader_curl(
            'https://api.github.com/repos/' . LOADER_REPO . '/commits/' . LOADER_BRANCH,
            $tmp,
            ['Accept: application/vnd.github+json']
        );
        rewind($tmp);
        $raw = stream_get_contents($tmp);
    } finally {
        fclose($tmp);
    }
    if ($res['code'] !== 200) {
        throw new RuntimeException('GitHub commit lookup returned HTTP ' . $res['code'] . '.');
    }
    $json = json_decode($raw, true);
    if (!is_array($json) || empty($json['sha'])) {
        throw new RuntimeException('GitHub did not return a commit.');
    }
    $message = (string) ($json['commit']['message'] ?? '');
    $message = preg_replace("/\s+/", ' ', trim($message));
    return [
        'sha' => substr((string) $json['sha'], 0, 7),
        'full' => (string) $json['sha'],
        'message' => substr($message, 0, 180),
        'date' => (string) ($json['commit']['author']['date'] ?? ''),
    ];
}

function loader_needed(): array
{
    $commit = loader_github_commit();
    if (!preg_match('/^[a-f0-9]{40}$/', $commit['full'])) {
        throw new RuntimeException('Invalid commit identifier.');
    }
    $path = loader_download_zip($commit['full']);
    $zip = new ZipArchive();
    try {
        if ($zip->open($path) !== true) {
            throw new RuntimeException('Cannot read the GitHub archive.');
        }
        $changes = [];
        foreach (SITE_FILES as $name) {
            $entry = 'sight-by-sound-' . $commit['full'] . '/' . $name;
            $info = $zip->statName($entry);
            if (!$info || !$info['size'] || $info['size'] > LOADER_MAX_FILE) {
                throw new RuntimeException('Missing or invalid file in archive: ' . $name);
            }
            $content = $zip->getFromName($entry);
            if ($content === false || strlen($content) !== $info['size']) {
                throw new RuntimeException('Incomplete download for ' . $name);
            }
            $target = __DIR__ . '/' . $name;
            if (is_link($target) || (file_exists($target) && !is_file($target))) {
                throw new RuntimeException('Unsafe target for ' . $name);
            }
            if (!is_file($target) || file_get_contents($target) !== $content) {
                $changes[$name] = $content;
            }
        }
        $zip->close();
        return [
            'commit' => $commit, 'changes' => $changes,
            'needed' => array_keys($changes), 'same' => count(SITE_FILES) - count($changes)
        ];
    } finally {
        unset($zip);
        @unlink($path);
    }
}

function loader_download_zip(string $sha): string
{
    $base = loader_private_dir();
    $tmp = $base . '/github-download-' . bin2hex(random_bytes(4)) . '.zip';
    $fh = fopen($tmp, 'w+b');
    if ($fh === false) {
        throw new RuntimeException('Could not store the GitHub download.');
    }
    try {
        $url = 'https://codeload.github.com/' . LOADER_REPO . '/zip/' . $sha;
        $res = loader_curl($url, $fh, ['Accept: application/octet-stream']);
        fclose($fh);
        $fh = null;
        $magic = file_get_contents($tmp, false, null, 0, 2);
        if (($res['code'] ?? 0) !== 200 || $magic !== 'PK') {
            throw new RuntimeException('GitHub did not return a zip of ' . LOADER_BRANCH . '.');
        }
        return $tmp;
    } catch (Throwable $e) {
        if (is_resource($fh)) {
            fclose($fh);
        }
        @unlink($tmp);
        throw $e;
    }
}

function loader_sync(): void
{
    $status = loader_needed();
    if (!$status['changes']) {
        loader_ok('Already up to date.');
    }
    $existing = array_filter(SITE_FILES, fn($name) => is_file(__DIR__ . '/' . $name));
    $message = '';
    if ($existing) {
        $name = 'backup-' . gmdate('Ymd-His') . '-' . bin2hex(random_bytes(4)) . '.zip';
        $backup = new ZipArchive();
        if ($backup->open(loader_private_dir() . '/' . $name, ZipArchive::CREATE | ZipArchive::EXCL) !== true) {
            throw new RuntimeException('Cannot create backup.');
        }
        foreach ($existing as $file) {
            if (!$backup->addFile(__DIR__ . '/' . $file, $file)) {
                throw new RuntimeException('Cannot back up ' . $file);
            }
        }
        if (!$backup->close()) {
            throw new RuntimeException('Cannot finish backup.');
        }
        $message = ' Backup saved as ' . $name;
    }
    $staged = [];
    try {
        foreach ($status['changes'] as $file => $content) {
            $tmp = __DIR__ . '/.sbs-' . bin2hex(random_bytes(12));
            $staged[$file] = $tmp;
            if (file_put_contents($tmp, $content) !== strlen($content)) {
                throw new RuntimeException('Cannot stage ' . $file);
            }
        }
        foreach ($staged as $file => $tmp) {
            if (!rename($tmp, __DIR__ . '/' . $file)) {
                throw new RuntimeException('Update interrupted at ' . $file . '. Retry or restore the backup.');
            }
        }
    } finally {
        foreach ($staged as $tmp) {
            if (file_exists($tmp)) {
                @unlink($tmp);
            }
        }
    }
    loader_ok('Installed ' . $status['commit']['sha'] . '.' . $message, $status['needed']);
}

function loader_handle_post(?array $pin): void
{
    if (!loader_csrf_ok()) {
        loader_fail('The form expired. Reload the page and try again.');
    }
    $action = (string) ($_POST['action'] ?? '');
    try {
        if ($action === 'setpin') {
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
            $_SESSION['auth'] = true;
            $_SESSION['csrf'] = bin2hex(random_bytes(16));
            loader_sync();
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
            $_SESSION['auth'] = true;
            $_SESSION['csrf'] = bin2hex(random_bytes(16));
            loader_ok('PIN accepted.');
        }
        if ($action === 'logout') {
            $_SESSION = [];
            loader_redirect(['kind' => 'ok', 'title' => 'Signed out.', 'lines' => []]);
        }
        loader_require_auth();
        if ($action === 'update') {
            loader_sync();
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
    echo 'button{background:#3dd68c;color:#062116;border:0;border-radius:8px;padding:10px 14px;font-weight:700;cursor:pointer}';
    echo 'button.secondary{background:#243240;color:#e7eef4}button.danger{background:#c4524e;color:#fff}';
    echo 'input[type=password],input[type=text]{width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #3d5162;background:#0e141a;color:#fff}';
    echo 'label.stack{display:block;margin:10px 0 4px;color:#9eb0c0;font-size:13px}';
    echo '.muted{color:#9eb0c0;font-size:14px}.ok{color:#8dffb8}.bad{color:#ff9b98}';
    echo 'ul{margin:8px 0 0;padding-left:18px;max-height:260px;overflow:auto;font-family:ui-monospace,monospace;font-size:12px}';
    echo '.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}';
    echo '</style></head><body><main><h1>' . loader_h($title) . '</h1>';
    echo $body;
    echo '<p class="muted">Loader v' . loader_h(LOADER_VERSION) . ' · ' . loader_h(LOADER_REPO) . ' · branch ' . loader_h(LOADER_BRANCH) . '</p>';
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
        $body = $flash . '<div class="card"><h2>Set a PIN</h2>'
            . '<p class="muted">Choose a PIN of 6 to 12 digits. This page will then download the project from GitHub.</p>'
            . '<form method="post">' . loader_field($csrf)
            . '<input type="hidden" name="action" value="setpin">'
            . '<label class="stack" for="pin">PIN</label><input id="pin" type="password" name="pin" inputmode="numeric" autocomplete="new-password" required>'
            . '<label class="stack" for="pin2">PIN again</label><input id="pin2" type="password" name="pin2" inputmode="numeric" autocomplete="new-password" required>'
            . '<div class="row"><button type="submit">Save PIN and load</button></div></form></div>';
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

    $statusHtml = '';
    $updateHtml = '';
    try {
        $status = loader_needed();
        $c = $status['commit'];
        $head = 'GitHub <b>' . loader_h(LOADER_BRANCH) . '</b> is <b>' . loader_h($c['sha']) . '</b>'
            . ($c['message'] !== '' ? ' — ' . loader_h($c['message']) : '');
        if (!$status['needed']) {
            $statusHtml = '<p class="ok">Up to date. ' . (int) $status['same'] . ' files match.</p><p>' . $head . '</p>';
        } else {
            $statusHtml = '<p>' . count($status['needed']) . ' files are behind GitHub.</p><p>' . $head . '</p><ul>';
            $shown = 0;
            foreach ($status['needed'] as $rel) {
                if ($shown >= 40) {
                    break;
                }
                $statusHtml .= '<li>' . loader_h($rel) . '</li>';
                $shown++;
            }
            $left = count($status['needed']) - $shown;
            if ($left > 0) {
                $statusHtml .= '<li>… and ' . $left . ' more</li>';
            }
            $statusHtml .= '</ul>';
            $updateHtml = '<form method="post">' . loader_field($csrf)
                . '<input type="hidden" name="action" value="update">'
                . '<div class="row"><button type="submit">Update</button></div></form>';
        }
    } catch (Throwable $e) {
        $statusHtml = '<p class="bad">' . loader_h($e->getMessage()) . '</p>';
        $updateHtml = '<form method="post">' . loader_field($csrf)
            . '<input type="hidden" name="action" value="update">'
            . '<div class="row"><button type="submit">Update</button></div></form>';
    }

    $body = $flash
        . '<div class="card"><h2>GitHub</h2>' . $statusHtml . $updateHtml
        . '<p class="muted">A backup zip is made automatically before files are replaced. Other files are left alone.</p><p><a href="index.html">Open Sight by Sound</a></p>'
        . '<form method="post">' . loader_field($csrf) . '<input type="hidden" name="action" value="logout">'
        . '<button class="secondary" type="submit">Sign out</button></form></div>';
    loader_page('Sight by Sound loader', $body);
}

try {
    loader_session();
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $lock = fopen(loader_private_dir() . '/update.lock', 'c');
        if (!$lock || !flock($lock, LOCK_EX)) {
            loader_fail('Cannot lock the installer.');
        }
        loader_handle_post(loader_load_pin());
    }
    loader_render(loader_load_pin());
} catch (Throwable $error) {
    http_response_code(500);
    loader_page('Sight by Sound loader', '<p>Check PHP permissions for private storage above the document root.</p>');
}
