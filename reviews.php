<?php
/**
 * Sight by Sound private review library. Install beside loader.php.
 * Uses the existing installer PIN hash, with a separate, expiring admin session.
 */
declare(strict_types=1);
ini_set('display_errors','0');
umask(0077);
header('Cache-Control: private, no-store, max-age=0');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex, nofollow, noarchive');
header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; sandbox");
header('Content-Type: application/json; charset=utf-8');
const LIMIT = 180 * 1048576;
const TOTAL = 1024 * 1048576;
const LINK_SECONDS = 7 * 86400;

function respond(array $data, int $status=200): never {
    http_response_code($status);
    echo json_encode($data, JSON_THROW_ON_ERROR);
    exit;
}
function reject(string $why, int $status=400): never {
    respond(['error'=>$why],$status);
}
function readMeta(string $file): array {
    return json_decode(file_get_contents($file),true,12,JSON_THROW_ON_ERROR);
}
function writeMeta(string $file, array $row): void {
    $json=json_encode($row, JSON_THROW_ON_ERROR);
    $tmp=$file.'.tmp';
    if(file_put_contents($tmp,$json,LOCK_EX)!==strlen($json) || !rename($tmp,$file)){
        @unlink($tmp);
        reject('Cannot save library details.',500);
    }
}
function listing(string $dir): array {
    $rows=[];
    foreach(glob($dir.'/*.json') as $file){
        $row=readMeta($file);
        unset($row['linkHash']);
        $rows[]=$row;
    }
    usort($rows,fn($a,$b)=>$b['saved']<=>$a['saved']);
    return $rows;
}
// Pairing reports have their own bounded store. No video, SDP, ICE strings,
// code, peer identifier, stack or arbitrary error text belongs in this schema.
const PAIR_TTL=7*86400;
const PAIR_FIELDS='ms kind side state reason error constraint peerType channel ice gathering signal dtls protocol candidate remoteCandidate localCandidate candidateCount localCount remoteCount pairs failed portError role stage permission route quality width height fps aspect facing enabled muted ready online visible focused effectiveType rtt downlink saveData networkType bytesSent bytesReceived packetsSent packetsReceived packetsLost framesSent framesReceived framesDecoded framesDropped framesEncoded freezeCount jitterMs roundTripMs availableKbps requests responses nominated codec videoWidth videoHeight readyState videoMs bufferedAmount elapsedMs delayMs count code localType remoteType connectionState initiator verified audioState mode frequency volume sampleRate fpsLimit widthLimit heightLimit cameras microphones trackState number line column';
const PAIR_DEVICE='browser browserVersion os osVersion platform platformVersion architecture model bitness mobile webview standalone language touch cores memory screenWidth screenHeight viewportWidth viewportHeight pixelRatio orientation secure embedded webRTC webSocket mediaDevices getUserMedia certificates crypto mediaRecorder requestVideoFrameCallback cameraPolicy cookieEnabled peerLibrary appBuild motionBuild documentBuild activation autoplay connectionAPI';
function pairFields($fields,string $allow): void {
    if(!is_array($fields) || count($fields)>50)reject('Invalid diagnostic fields.');
    foreach($fields as $name=>$value){
        if(!is_string($name) || !in_array($name,explode(' ',$allow),true))reject('Unexpected diagnostic field.');
        if(is_bool($value) || ((is_int($value)||is_float($value)) && abs($value)<1e15))continue;
        if(!is_string($value) || !preg_match('~^[a-zA-Z0-9_ .+()/-]{1,72}$~D',$value))reject('Invalid diagnostic value.');
    }
}
function pairCheck($r): void {
    if(!is_array($r) || array_diff(array_keys($r),['schema','id','role','started','revision','device','events','phone','skipped']) ||
       ($r['schema']??'')!=='sbs.pair/1' || !in_array($r['role']??null,['lab','phone'],true) ||
       !is_string($r['id']??null) || !preg_match('/^[a-f0-9]{32}$/D',$r['id']) ||
       (array_key_exists('phone',$r) && ($r['role']!=='lab' || !is_string($r['phone']) || !preg_match('/^[a-f0-9]{32}$/D',$r['phone']))) ||
       !is_int($r['started']??null) || $r['started']<1 || $r['started']>8640000000000000 ||
       !is_int($r['revision']??null) || $r['revision']<1 || $r['revision']>10000000 ||
       !is_int($r['skipped']??null) || $r['skipped']<0 ||
       !is_array($r['events']??null) || !array_is_list($r['events']) || !$r['events'] || count($r['events'])>180)
        reject('Invalid pairing report.');
    pairFields($r['device']??null,PAIR_DEVICE);
    $prev=-1;
    foreach($r['events'] as $event){
        pairFields($event,PAIR_FIELDS);
        if(!is_int($event['ms']??null) || $event['ms']<$prev || !is_string($event['kind']??null) ||
            !preg_match('/^[a-z][a-zA-Z0-9_.-]{0,47}$/D',$event['kind']))reject('Invalid pairing event.');
        $prev=$event['ms'];
    }
}
function pairStore(string $base,string $op,string $id): never {
    $dir=$base.'/pairing';
    if(is_link($dir) || (!is_dir($dir) && !mkdir($dir,0700) && !is_dir($dir)))reject('Log storage unavailable.',503);
    if($op==='pairWrite'){
        // An attempted connection must be diagnosable before either peer can sign in.
        // Require same-origin JSON, a non-simple header and an independent write key.
        $origin=$_SERVER['HTTP_ORIGIN']??'';
        $key=$_SERVER['HTTP_X_SBS_REPORT']??'';
        if(($_SERVER['HTTP_SEC_FETCH_SITE']??'same-origin')!=='same-origin' ||
            $origin!==((PHP_SAPI==='cli-server'?'http://':'https://').$_SERVER['HTTP_HOST']) ||
            ($_SERVER['CONTENT_TYPE']??'')!=='application/json' || !preg_match('/^[a-f0-9]{64}$/D',$key))
            reject('Local report submission required.',403);
        if((int)($_SERVER['CONTENT_LENGTH']??0)>49152)reject('Report too large.',413);
        $raw=file_get_contents('php://input',false,null,0,49153);
        if(!$raw || strlen($raw)>49152)reject('Invalid report size.',413);
        $r=json_decode($raw,true,8);
        pairCheck($r);
        $id=$r['id'];
    }
    $lock=fopen($dir.'/reports.lock','c');
    if(!$lock || !flock($lock,LOCK_EX))reject('Log store busy.',503);
    $now=microtime(true);
    $files=[];
    $totalFiles=0;
    foreach(glob($dir.'/*.json') as $file){
        if(filemtime($file)<$now-PAIR_TTL){@unlink($file);continue;}
        $totalFiles++;
        // Deleted reports are small timestamp-only tombstones.
        if(filesize($file)>64)$files[]=$file;
    }
    if($op==='pairList'){
        $rows=[];
        foreach($files as $file){
            $entry=readMeta($file);
            if(!isset($entry['report']))continue;
            $r=$entry['report'];
            $rows[]=['id'=>$r['id'],'role'=>$r['role'],'phone'=>$r['phone']??null,
                'received'=>$entry['received'],'saved'=>$entry['saved'],'started'=>$r['started'],
                'browser'=>$r['device']['browser']??'Unknown','os'=>$r['device']['os']??'Unknown',
                'build'=>$r['device']['appBuild']??null,'last'=>end($r['events']),'count'=>count($r['events'])];
        }
        usort($rows,fn($a,$b)=>$b['saved']<=>$a['saved']);
        respond(['reports'=>$rows]);
    }
    if($id==='')reject('Missing report.');
    $file=$dir.'/'.$id.'.json';
    $entry=is_file($file)?readMeta($file):null;
    if($op==='pairWrite'){
        $hash=hash('sha256',$key);
        if($entry){
            if(!isset($entry['report']))reject('Report removed.',410);
            if(!hash_equals($entry['writeHash'],$hash))reject('Cannot update this report.',403);
            $old=$entry['report'];
            if($r['started']!==$old['started'] || $r['role']!==$old['role'])reject('Report identity changed.',409);
            if($r['revision']<=$old['revision'])respond(['saved'=>$old['revision']]);
        }elseif(count($files)>=300 || $totalFiles>=1000)reject('Report storage full.',507);
        // A site-wide quota keeps anonymous writes bounded without saving IP addresses.
        $rate=$dir.'/writes';
        $bucket=is_file($rate)?readMeta($rate):[];
        if(($bucket['until']??0)<=$now)$bucket=['until'=>$now+60,'new'=>0,'writes'=>0];
        if(++$bucket['writes']>360 || (!$entry && ++$bucket['new']>20))reject('Report rate limit reached.',429);
        writeMeta($rate,$bucket);
        writeMeta($file,['writeHash'=>$hash,'received'=>$entry['received']??$now,'saved'=>$now,'report'=>$r]);
        respond(['saved'=>$r['revision']]);
    }
    if(!isset($entry['report']))reject('Report unavailable.',404);
    if($op==='pairDelete'){
        // A late keepalive or offline retry must not recreate a deleted report.
        writeMeta($file,['removed'=>$now]);
        respond(['deleted'=>true]);
    }
    unset($entry['writeHash']);
    respond($entry);
}

function geometryOk($geometry, int $depth=0): bool {
    if(!is_array($geometry) || isset($geometry['pixelMatches']) || $depth>2) return false;
    if(($geometry['schema'] ?? '')==='sbs.estimate/1'){
        $points=$geometry['points'] ?? null;
        return is_array($points) && count($points)>=1 && count($points)<=1100;
    }
    if(($geometry['schema'] ?? '')!=='sbs.review-geometry/1' || !is_array($geometry['samples'] ?? null) ||
        count($geometry['samples'])>90) return false;
    if(array_key_exists('final',$geometry) && $geometry['final']!==null && !geometryOk($geometry['final'],$depth+1)) return false;
    if(($geometry['final'] ?? null)===null && count($geometry['samples'])<1) return false;
    foreach($geometry['samples'] as $row){
        if(!is_array($row) || !geometryOk($row['estimate'] ?? null,$depth+1)) return false;
        if(array_key_exists('videoMs',$row) && $row['videoMs']!==null &&
            (!is_int($row['videoMs']) || $row['videoMs']<0)) return false;
    }
    return true;
}
function inspectArchive(string $path): array {
    $zip=new ZipArchive();
    if ($zip->open($path,ZipArchive::RDONLY)!==true) reject('Expected a native review ZIP.');
    $count=$zip->numFiles;
    if ($count!==6 && $count!==7) reject('Expected a native review ZIP.');
    $seen=[];
    for($i=0;$i<$count;$i++){
        $s=$zip->statIndex($i);
        $name=$s['name'];
        if(!preg_match('/^(?:(session|tracking|performance|tapping|errors|geometry)\.json|video\.(webm|mp4))$/D',$name)
            || isset($seen[$name]) || $s['comp_method']!==ZipArchive::CM_STORE || $s['size']<1 ||
            $s['size']>(str_starts_with($name,'video.')?128:($name==='geometry.json'?8:32))*1048576) reject('Unsupported review entry.');
        $seen[$name]=true;
    }
    if(isset($seen['video.webm'])===isset($seen['video.mp4']))reject('Expected one recorded video.');
    foreach(['session','tracking','performance','tapping','errors'] as $required){
        if(!isset($seen[$required.'.json']))reject('Unsupported review entry.');
    }
    if($count===7 && !isset($seen['geometry.json']))reject('Unsupported review entry.');
    $webm=isset($seen['video.webm']);
    $head=$zip->getFromName($webm?'video.webm':'video.mp4',12);
    if(!$head || ($webm ? substr($head,0,4)!=="\x1a\x45\xdf\xa3" : substr($head,4,4)!=='ftyp'))reject('Invalid video.');
    if(isset($seen['geometry.json'])){
        $sample=$zip->getFromName('geometry.json');
        $geometry=json_decode($sample ?? '', true, 32);
        if(!geometryOk($geometry)) reject('Invalid structure sample.');
    }
    $raw=$zip->getFromName('session.json');
    if(!$raw || strlen($raw)>1048576) reject('Session metadata missing or too large.');
    $s=json_decode($raw,true,32);
    if(!is_int($s['build']??null) || !in_array($s['source']??'', ['phone','replay'], true) ||
        !is_array($s['impacts']??[]) || count($s['impacts']??[])>500 ||
        ($s['coordinates']['width']??0)!==160 || ($s['coordinates']['height']??0)!==120)reject('Invalid session metadata.');
    $zip->close();
    return ['build'=>$s['build'],'impacts'=>count($s['impacts']??[]),'source'=>$s['source']];
}
function streamArchive(string $path,$lock,?string $meta=null): never {
    $fp=fopen($path,'rb');
    if(!$fp)reject('Recording unavailable.',404);
    $size=fstat($fp)['size'];
    flock($lock,LOCK_UN);
    if($meta)ignore_user_abort(true);
    header('Content-Type: application/zip');
    header('Content-Disposition: attachment; filename="sight-by-sound-review.zip"');
    header('Content-Length: '.$size);
    $sent=fpassthru($fp);
    fclose($fp);
    if($meta && $sent===$size && !connection_aborted()){
        @unlink($path);
        @unlink($meta);
    }
    exit;
}

try {
    $local=PHP_SAPI==='cli-server' && in_array($_SERVER['REMOTE_ADDR']??'', ['127.0.0.1','::1'],true);
    if(!$local && (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS']==='off') &&
        ($_SERVER['HTTP_X_FORWARDED_PROTO']??'')!=='https')reject('HTTPS required.',403);
    $root=realpath($_SERVER['DOCUMENT_ROOT']??'');
    if(!$root || $root==='/')reject('Private storage unavailable.',503);
    $base=dirname($root).'/sight-by-sound-'.substr(hash('sha256',__DIR__),0,12);
    $pinFile=$base.'/loader_pin.php';
    if(is_link($base) || !is_file($pinFile) || is_link($pinFile))reject('Set the installer PIN first.',503);
    if(!class_exists('ZipArchive'))reject('The PHP ZIP extension is required.',503);
    $dir=$base.'/reviews';
    if(is_link($dir) || (!is_dir($dir) && !mkdir($dir,0700) && !is_dir($dir)))reject('Private storage unavailable.',503);
    $op=$_GET['op']??'status';
    $post=$_SERVER['REQUEST_METHOD']==='POST';
    if(!$post && ($op!=='status' || $_SERVER['REQUEST_METHOD']!=='GET'))reject('POST required.',405);
    if(($_SERVER['HTTP_SEC_FETCH_SITE']??'')==='cross-site')reject('Same-site requests only.',403);
    $id=$_GET['id']??'';
    if(!is_string($id) || ($id!=='' && !preg_match('/^[a-f0-9]{32}$/D',$id)))reject('Invalid recording.');
    $name=$dir.'/'.$id;
    if($op==='pairWrite')pairStore($base,$op,'');
    if($op!=='shared'){
        $sessions=$base.'/review-sessions';
        if(is_link($sessions) || (!is_dir($sessions) && !mkdir($sessions,0700) && !is_dir($sessions)))
            reject('Session storage unavailable.',503);
        session_save_path($sessions);
        ini_set('session.save_handler','files');
        ini_set('session.gc_probability','1');
        ini_set('session.gc_divisor','100');
        ini_set('session.gc_maxlifetime','1800');
        session_name('SBSREVIEWS');
        ini_set('session.use_strict_mode','1');
        session_set_cookie_params(['path'=>rtrim(dirname($_SERVER['SCRIPT_NAME']),'/').'/',
            'httponly'=>true,'secure'=>!$local,'samesite'=>'Strict']);
        if(!session_start())reject('Cannot create a private session.',503);
        $pin=include $pinFile;
        if(empty($pin['hash']))reject('Installer PIN unavailable.',503);
        if(($_SESSION['seen']??0)<time()-1800 || ($_SESSION['version']??'')!==$pin['hash']){
            $_SESSION=['csrf'=>bin2hex(random_bytes(24)),'version'=>$pin['hash']];
        }
        $_SESSION['seen']=time();
        if($post && !hash_equals($_SESSION['csrf'],$_SERVER['HTTP_X_SBS_CSRF']??''))reject('Session expired. Reopen Admin.',403);
        if($op==='logout'){
            $_SESSION=[];
            session_destroy();
            respond(['signedIn'=>false]);
        }
        if($op==='login'){
            $guard=fopen($base.'/update.lock','c');
            if(!$guard || !flock($guard,LOCK_EX))reject('Login unavailable.',503);
            $rate=$base.'/review-attempts.json';
            $tries=is_file($rate)?readMeta($rate):[];
            $tries=array_values(array_filter($tries,fn($t)=>$t>time()-900));
            if(count($tries)>=8 || ($pin['locked_until']??0)>time())reject('Too many attempts. Try later.',429);
            $given=$_POST['pin']??'';
            if(!is_string($given) || !preg_match('/^[0-9]{6,12}$/D',$given) || !password_verify($given,$pin['hash'])){
                $tries[]=time();
                writeMeta($rate,$tries);
                reject('Incorrect PIN.',401);
            }
            writeMeta($rate,[]);
            flock($guard,LOCK_UN);
            session_regenerate_id(true);
            $_SESSION['signedIn']=true;
            $_SESSION['csrf']=bin2hex(random_bytes(24));
        }
        $signed=!empty($_SESSION['signedIn']);
        $csrf=$_SESSION['csrf'];
        session_write_close();
        if(!$signed && $op==='status')respond(['signedIn'=>false,'csrf'=>$csrf]);
        if(!$signed)reject('Sign in to Admin first.',401);
    }

    if(in_array($op,['pairList','pairRead','pairDelete'],true))pairStore($base,$op,$id);
    $lock=fopen($dir.'/library.lock','c');
    if(!$lock || !flock($lock,LOCK_EX))reject('Library unavailable.',503);
    if($op==='status' || $op==='login')respond(['signedIn'=>true,'csrf'=>$csrf,'reviews'=>listing($dir)]);
    if($op==='begin'){
        $size=filter_input(INPUT_GET,'size',FILTER_VALIDATE_INT);
        if(!$size || $size<1 || $size>LIMIT)reject('Review too large.',413);
        $used=0;
        foreach(glob($dir.'/*.zip') as $file)$used+=filesize($file);
        foreach(glob($dir.'/*.part') as $file){
            if(filemtime($file)<time()-3600){@unlink($file);@unlink($file.'.size');}
            else $used+=(int)file_get_contents($file.'.size');
        }
        if($used+$size>TOTAL)reject('Library full. Delete old recordings before saving more.',507);
        $id=bin2hex(random_bytes(16));
        $part=$dir.'/'.$id.'.part';
        if(!touch($part) || !file_put_contents($part.'.size',(string)$size))reject('Cannot start upload.',500);
        respond(['id'=>$id]);
    }
    if(!$id)reject('Missing recording.');
    $part=$name.'.part';
    if($op==='cancel'){
        @unlink($part);@unlink($part.'.size');
        respond(['ok'=>true]);
    }
    if($op==='chunk' || $op==='finish'){
        if(!is_file($part))reject('Upload expired. Try again.',409);
        $offset=filesize($part);
        $limit=(int)file_get_contents($part.'.size');
        if($op==='chunk'){
            if((string)$offset!==($_GET['offset']??''))reject('Upload out of sequence.',409);
            $data=file_get_contents('php://input',false,null,0,1048577);
            $length=strlen($data);
            if(!$length || $length>1048576 || $offset+$length>$limit)reject('Invalid upload size.',413);
            if(file_put_contents($part,$data,FILE_APPEND)!==$length)reject('Upload failed.',500);
            respond(['offset'=>$offset+$length]);
        }
        if($offset!==$limit)reject('Upload incomplete.',409);
        $row=inspectArchive($part);
        $row+=['id'=>$id,'size'=>$limit,'saved'=>time(),'expires'=>0];
        if(!rename($part,$name.'.zip'))reject('Cannot save recording.',500);
        @unlink($part.'.size');
        writeMeta($name.'.json',$row);
        respond(['review'=>$row]);
    }
    $meta=$name.'.json';
    if(!is_file($meta) || !is_file($name.'.zip'))reject('Recording unavailable or link expired.',404);
    $row=readMeta($meta);
    if($op==='shared'){
        $token=$_SERVER['HTTP_X_SBS_LINK']??'';
        if($row['expires']<=time() || !hash_equals($row['linkHash']??'',hash('sha256',$token)))
            reject('Recording unavailable or link expired.',404);
        streamArchive($name.'.zip',$lock,$meta);
    }
    if($op==='download')streamArchive($name.'.zip',$lock);
    if($op==='delete'){
        if(!unlink($name.'.zip') || !unlink($meta))reject('Cannot delete recording.',500);
        respond(['ok'=>true]);
    }
    if($op==='share' || $op==='revoke'){
        $token=$op==='share'?bin2hex(random_bytes(32)):'';
        $row['expires']=$token?time()+LINK_SECONDS:0;
        $row['linkHash']=$token?hash('sha256',$token):'';
        writeMeta($meta,$row);
        respond(['token'=>$token,'expires'=>$row['expires']]);
    }
    reject('Unknown action.');
} catch(Throwable $error) {
    reject('Library operation failed. Check server storage and PHP configuration.',500);
}
