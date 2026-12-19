<?php
declare(strict_types=1);

const SOURCE = 'https://raw.githubusercontent.com/efrgdgr0024345/sight-by-sound/main/project.json';
const SECTIONS = ['rules'=>'Project rules', 'lessons_learned'=>'Lessons learned', 'implementation'=>'How it works'];

function escape(string $text): string {
    return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function fetchProject(): array {
    $ch = curl_init(SOURCE);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 4,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_USERAGENT => 'Sight-by-Sound-public/1',
        CURLOPT_MAXFILESIZE => 1048576,
    ]);
    $raw = curl_exec($ch);
    if ($raw === false || curl_getinfo($ch, CURLINFO_RESPONSE_CODE) !== 200) {
        throw new RuntimeException('GitHub unavailable');
    }
    $data = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
    if (($data['schema_version'] ?? null) !== 1 || empty($data['links']) || !is_array($data['links'])) {
        throw new RuntimeException('Invalid schema');
    }
    foreach (['name','overview','status','goals','testing_rule','rules_version'] as $field) {
        if (!is_string($data[$field] ?? null)) throw new RuntimeException('Missing field');
    }
    foreach (SECTIONS as $key => $title) {
        if (empty($data[$key]) || !is_array($data[$key])) throw new RuntimeException('Missing section');
        foreach ($data[$key] as $group) {
            if (!is_string($group['heading'] ?? null) || !is_array($group['items'] ?? null)) {
                throw new RuntimeException('Invalid section');
            }
            foreach ($group['items'] as $item) {
                if (!is_string($item)) throw new RuntimeException('Invalid item');
            }
        }
    }
    foreach ($data['links'] as $label => $url) {
        if (!is_string($label) || !is_string($url) || !str_starts_with($url, 'https://') ||
            !filter_var($url, FILTER_VALIDATE_URL)) throw new RuntimeException('Invalid link');
    }
    return [$data, $raw];
}

header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
header('X-Content-Type-Options: nosniff');
$json = ($_GET['format'] ?? '') === 'json';
header('Content-Type: '.($json ? 'application/json' : 'text/html').'; charset=utf-8');
try {
    [$project, $raw] = fetchProject();
} catch (Throwable $error) {
    http_response_code(503);
    header('Retry-After: 60');
    header('Cache-Control: no-store');
    echo $json ? json_encode(['error'=>'Project temporarily unavailable', 'source'=>SOURCE]) :
        '<p>Project temporarily unavailable. <a href="'.SOURCE.'">Read the JSON on GitHub</a></p>';
    exit;
}
header('Cache-Control: public, max-age=120');
if ($json) {
    header('Access-Control-Allow-Origin: *');
    echo $raw;
    exit;
}
?>
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="alternate" type="application/json" href="?format=json">
<title><?=escape($project['name'])?> · Project overview</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f2f5f2;color:#102f32;font:17px/1.6 system-ui,sans-serif}
main{max-width:840px;margin:auto;padding:32px 20px;overflow-wrap:anywhere}
header{background:#102f32;color:white;padding:clamp(18px,4vw,36px);border-radius:22px}
h1,h2,h3{line-height:1.2;letter-spacing:-.025em}
h1{font-size:clamp(36px,6vw,58px);margin:10px 0}
small{color:#98f5c9;font-weight:700;letter-spacing:.1em}
a{color:#006458;text-underline-offset:3px}
header a{color:#98f5c9}
aside{padding:16px;background:#fff1d6;border-radius:12px;margin:18px 0}
nav{display:flex;flex-wrap:wrap;gap:10px 22px;font-weight:650}
section{border-top:1px solid #afc4c0;margin-top:28px;padding-top:8px}
ul{padding-left:22px}li{margin-bottom:12px}
:focus-visible{outline:3px solid #e57534;outline-offset:4px}
</style>
<main>
<header>
<small>PROJECT OVERVIEW</small>
<h1><?=escape($project['name'])?></h1>
<p><?=escape($project['overview'])?></p>
<a href="?format=json">Read as JSON</a> · <a href="<?=SOURCE?>">GitHub JSON</a>
</header>
<aside><?=escape($project['status'])?></aside>
<nav aria-label="Project sections">
<a href="#goals">Goals</a>
<?php foreach (SECTIONS as $key => $title): ?>
<a href="#<?=$key?>"><?=$title?></a>
<?php endforeach ?>
<a href="#sources">Sources</a>
</nav>
<section id="goals"><h2>Goals</h2><p><?=escape($project['goals'])?></p></section>
<?php foreach (SECTIONS as $key => $title): ?>
<section id="<?=$key?>">
<h2><?=$title?><?=$key === 'rules' ? ' · '.escape($project['rules_version']) : ''?></h2>
<?php if ($key === 'rules'): ?><p><?=escape($project['testing_rule'])?></p><?php endif ?>
<?php foreach ($project[$key] as $group): ?>
<h3><?=escape($group['heading'])?></h3>
<ul>
<?php foreach ($group['items'] as $item): ?>
<li><?=escape($item)?></li>
<?php endforeach ?>
</ul>
<?php endforeach ?>
</section>
<?php endforeach ?>
<section id="sources"><h2>Sources</h2><ul>
<?php foreach ($project['links'] as $label => $url): ?>
<li><a href="<?=escape($url)?>"><?=escape($label)?></a></li>
<?php endforeach ?>
</ul></section>
</main>
</html>
