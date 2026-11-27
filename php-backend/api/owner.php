<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/session.php';
require_once __DIR__ . '/../config/cache.php';

$session = SessionManager::boot();
$ownerId = $session['owner_id'];
$pdo = Database::getConnection();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$body = json_decode((string)file_get_contents('php://input'), true) ?: [];
$action = $_GET['action'] ?? ($body['action'] ?? '');

if ($action === 'export_sql' && $method === 'GET') {
    $sqlPaths = [__DIR__ . '/../database.sql', __DIR__ . '/../../database.sql'];
    foreach ($sqlPaths as $sqlFile) {
        if (is_file($sqlFile)) {
            header('Content-Type: application/sql; charset=utf-8');
            header('Content-Disposition: attachment; filename="animed_plus_database.sql"');
            readfile($sqlFile);
            exit;
        }
    }
    CacheManager::sendJson(['error' => 'database.sql not found'], 404);
}

if ($action === 'consent' && $method === 'POST') {
    $preferences = !empty($body['preferences']);
    $cache = !empty($body['cache']);
    $consent = SessionManager::saveConsent($ownerId, $preferences, $cache);
    CacheManager::invalidatePrefix("bootstrap_{$ownerId}");
    CacheManager::sendJson(['consent' => $consent]);
}

if ($action === 'clear_cache' && $method === 'POST') {
    CacheManager::clearAll();
    CacheManager::sendJson(['cleared' => true]);
}

if ($action === 'login' && $method === 'POST') {
    $email = trim((string)($body['email'] ?? ''));
    $password = (string)($body['password'] ?? '');
    if ($email === '' || $password === '') {
        CacheManager::sendJson(['error' => 'Email and password are required'], 400);
    }
    $stmt = $pdo->prepare('SELECT * FROM owners WHERE LOWER(email) = LOWER(:email) LIMIT 1');
    $stmt->execute([':email' => $email]);
    $owner = $stmt->fetch();
    if (!$owner || !password_verify($password, $owner['password_hash'])) {
        CacheManager::sendJson(['error' => 'Invalid email or password'], 401);
    }
    $sess = SessionManager::createSession($owner['id']);
    CacheManager::sendJson([
        'authenticated' => true,
        'sessionToken' => $sess['session_id'] ?? '',
        'owner' => ['id' => $owner['id'], 'name' => $owner['name'], 'email' => $owner['email'], 'phone' => $owner['phone'], 'location' => $owner['location'], 'avatar' => $owner['avatar']]
    ]);
}

if ($action === 'google' && $method === 'POST') {
    $idToken = trim((string)($body['idToken'] ?? ''));
    if ($idToken === '') {
        CacheManager::sendJson(['error' => 'Google ID token is required'], 400);
    }
    $cfgPaths = [__DIR__ . '/../../firebase-applet-config.json', __DIR__ . '/../firebase-applet-config.json'];
    $firebaseCfg = null;
    foreach ($cfgPaths as $cfgPath) {
        if (is_file($cfgPath)) {
            $firebaseCfg = json_decode((string)file_get_contents($cfgPath), true);
            break;
        }
    }
    if (!is_array($firebaseCfg) || empty($firebaseCfg['apiKey']) || empty($firebaseCfg['projectId'])) {
        CacheManager::sendJson(['error' => 'Firebase configuration missing on server'], 500);
    }

    $jwtParts = explode('.', $idToken);
    if (count($jwtParts) !== 3) {
        CacheManager::sendJson(['error' => 'Invalid Google token format'], 401);
    }
    $payloadJson = base64_decode(strtr($jwtParts[1], '-_', '+/'));
    $claims = json_decode((string)$payloadJson, true);
    $expectedIss = 'https://securetoken.google.com/' . $firebaseCfg['projectId'];
    if (
        !is_array($claims) ||
        ($claims['aud'] ?? '') !== $firebaseCfg['projectId'] ||
        ($claims['iss'] ?? '') !== $expectedIss ||
        ((int)($claims['exp'] ?? 0) < (time() - 60))
    ) {
        CacheManager::sendJson(['error' => 'Invalid or expired Google token claims'], 401);
    }

    $lookupUrl = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' . urlencode((string)$firebaseCfg['apiKey']);
    $lookupBody = json_encode(['idToken' => $idToken]);
    $respRaw = false;
    if (function_exists('curl_init')) {
        $ch = curl_init($lookupUrl);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $lookupBody,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 10,
        ]);
        $respRaw = curl_exec($ch);
        curl_close($ch);
    } else {
        $ctx = stream_context_create([
            'http' => [
                'method' => 'POST',
                'header' => "Content-Type: application/json\r\n",
                'content' => $lookupBody,
                'timeout' => 10,
                'ignore_errors' => true,
            ],
        ]);
        $respRaw = @file_get_contents($lookupUrl, false, $ctx);
    }

    $lookupData = is_string($respRaw) ? json_decode($respRaw, true) : null;
    $fbUser = is_array($lookupData['users'] ?? null) ? ($lookupData['users'][0] ?? null) : null;
    if (!is_array($fbUser) || empty($fbUser['email'])) {
        CacheManager::sendJson(['error' => 'Unable to verify Google account with Firebase'], 401);
    }

    $email = trim((string)$fbUser['email']);
    $displayName = trim((string)($fbUser['displayName'] ?? '')) ?: explode('@', $email)[0];
    $photoUrl = trim((string)($fbUser['photoUrl'] ?? ''));
    $defaultAvatar = 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&h=100&fit=crop';

    $stmt = $pdo->prepare('SELECT * FROM owners WHERE LOWER(email) = LOWER(:email) LIMIT 1');
    $stmt->execute([':email' => $email]);
    $owner = $stmt->fetch();

    if ($owner) {
        $targetOwnerId = $owner['id'];
        if ($photoUrl !== '' && (empty($owner['avatar']) || $owner['avatar'] === $defaultAvatar)) {
            $upd = $pdo->prepare('UPDATE owners SET avatar = :av WHERE id = :id');
            $upd->execute([':av' => $photoUrl, ':id' => $targetOwnerId]);
        }
    } else {
        $targetOwnerId = 'OWN-' . strtoupper(substr(bin2hex(random_bytes(4)), 0, 6));
        $avatar = $photoUrl !== '' ? $photoUrl : $defaultAvatar;
        $randomPass = bin2hex(random_bytes(24));
        $ins = $pdo->prepare('INSERT INTO owners (id, name, email, password_hash, phone, location, avatar, cookie_consent, cache_consent) VALUES (:id, :n, :e, :ph, :p, :l, :av, 1, 1)');
        $ins->execute([
            ':id' => $targetOwnerId,
            ':n' => $displayName,
            ':e' => $email,
            ':ph' => password_hash($randomPass, PASSWORD_BCRYPT),
            ':p' => 'Not provided',
            ':l' => 'Not provided',
            ':av' => $avatar,
        ]);
    }

    $sess = SessionManager::createSession($targetOwnerId);
    CacheManager::invalidatePrefix("bootstrap_{$targetOwnerId}");
    CacheManager::sendJson([
        'authenticated' => true,
        'sessionToken' => $sess['session_id'] ?? '',
        'owner' => ['id' => $sess['owner_id'], 'name' => $sess['name'], 'email' => $sess['email'], 'phone' => $sess['phone'], 'location' => $sess['location'], 'avatar' => $sess['avatar']]
    ]);
}

if ($action === 'register' && $method === 'POST') {
    $name = trim((string)($body['name'] ?? ''));
    $email = trim((string)($body['email'] ?? ''));
    $phone = trim((string)($body['phone'] ?? '')) ?: 'Not provided';
    $location = trim((string)($body['location'] ?? '')) ?: 'Not provided';
    $password = (string)($body['password'] ?? '');
    if ($name === '' || $email === '' || strlen($password) < 6) {
        CacheManager::sendJson(['error' => 'Full name, email, and password (min 6 chars) are required'], 400);
    }
    $chk = $pdo->prepare('SELECT id FROM owners WHERE LOWER(email) = LOWER(:email) LIMIT 1');
    $chk->execute([':email' => $email]);
    if ($chk->fetch()) {
        CacheManager::sendJson(['error' => 'Email already exists'], 409);
    }
    $newId = 'OWN-' . strtoupper(substr(bin2hex(random_bytes(4)), 0, 6));
    $avatar = 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&h=100&fit=crop';
    $ins = $pdo->prepare('INSERT INTO owners (id, name, email, password_hash, phone, location, avatar, cookie_consent, cache_consent) VALUES (:id, :n, :e, :ph, :p, :l, :av, 1, 1)');
    $ins->execute([':id' => $newId, ':n' => $name, ':e' => $email, ':ph' => password_hash($password, PASSWORD_BCRYPT), ':p' => $phone, ':l' => $location, ':av' => $avatar]);
    $sess = SessionManager::createSession($newId);
    CacheManager::sendJson([
        'authenticated' => true,
        'sessionToken' => $sess['session_id'] ?? '',
        'owner' => ['id' => $newId, 'name' => $name, 'email' => $email, 'phone' => $phone, 'location' => $location, 'avatar' => $avatar]
    ], 201);
}

if ($action === 'logout' && $method === 'POST') {
    SessionManager::destroySession();
    CacheManager::sendJson(['loggedOut' => true, 'authenticated' => false]);
}

if (empty($session['authenticated'])) {
    CacheManager::sendJson(['error' => 'Not authenticated'], 401);
}

if ($method === 'PUT') {
    $name = trim((string)($body['name'] ?? ''));
    $email = trim((string)($body['email'] ?? ''));
    if ($name === '' || $email === '') {
        CacheManager::sendJson(['error' => 'Name and email are required'], 400);
    }
    $phone = trim((string)($body['phone'] ?? 'Not provided')) ?: 'Not provided';
    $location = trim((string)($body['location'] ?? 'Not provided')) ?: 'Not provided';
    $avatar = trim((string)($body['avatar'] ?? '')) ?: $session['avatar'];

    $stmt = $pdo->prepare('UPDATE owners SET name = :n, email = :e, phone = :p, location = :l, avatar = :a WHERE id = :id');
    $stmt->execute([':n' => $name, ':e' => $email, ':p' => $phone, ':l' => $location, ':a' => $avatar, ':id' => $ownerId]);

    CacheManager::invalidatePrefix("bootstrap_{$ownerId}");
    CacheManager::sendJson(['owner' => ['id' => $ownerId, 'name' => $name, 'email' => $email, 'phone' => $phone, 'location' => $location, 'avatar' => $avatar]]);
}

if ($method === 'DELETE') {
    $stmt = $pdo->prepare('DELETE FROM owners WHERE id = :id');
    $stmt->execute([':id' => $ownerId]);
    SessionManager::destroySession();
    CacheManager::invalidatePrefix("bootstrap_{$ownerId}");
    CacheManager::sendJson(['deleted' => true]);
}

CacheManager::sendJson(['error' => 'Bad request'], 400);
