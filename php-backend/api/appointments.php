<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/session.php';
require_once __DIR__ . '/../config/cache.php';

$session = SessionManager::boot();
if (empty($session['authenticated'])) {
    CacheManager::sendJson(['error' => 'Not authenticated'], 401);
}
$ownerId = $session['owner_id'];
$pdo = Database::getConnection();
$body = json_decode((string)file_get_contents('php://input'), true) ?: [];
$action = $_GET['action'] ?? ($body['action'] ?? 'appointment');

if ($action === 'appointment') {
    $type = $body['type'] ?? '';
    $targetId = trim((string)($body['targetId'] ?? ''));
    if (!in_array($type, ['clinic', 'doctor'], true) || $targetId === '') {
        CacheManager::sendJson(['error' => 'Invalid appointment parameters'], 400);
    }
    $id = 'APT-' . strtoupper(substr(bin2hex(random_bytes(4)), 0, 6));
    $today = gmdate('Y-m-d');
    $stmt = $pdo->prepare('INSERT INTO appointments (id, owner_id, target_type, target_id, status, appointment_date) VALUES (:id, :oid, :tt, :tid, "accepted", :dt)');
    $stmt->execute([':id' => $id, ':oid' => $ownerId, ':tt' => $type, ':tid' => $targetId, ':dt' => $today]);
    CacheManager::invalidatePrefix("bootstrap_{$ownerId}");
    CacheManager::sendJson(['appointment' => ['id' => $id, 'type' => $type, 'targetId' => $targetId, 'status' => 'accepted', 'date' => $today]], 201);
}

if ($action === 'review') {
    $type = $body['type'] ?? '';
    $targetId = trim((string)($body['targetId'] ?? ''));
    $rating = (int)($body['rating'] ?? 0);
    $text = trim((string)($body['text'] ?? ''));

    if (!in_array($type, ['clinic', 'doctor'], true) || $targetId === '' || $rating < 1 || $rating > 5 || $text === '') {
        CacheManager::sendJson(['error' => 'Valid rating (1-5) and review text are required'], 400);
    }

    $today = gmdate('Y-m-d');
    if ($type === 'doctor') {
        $ins = $pdo->prepare('INSERT INTO doctor_reviews (doctor_id, owner_id, reviewer_name, reviewer_avatar, review_date, rating, review_text) VALUES (:did, :oid, :rn, :ra, :rd, :rt, :txt)');
        $ins->execute([
            ':did' => $targetId, ':oid' => $ownerId, ':rn' => $session['name'],
            ':ra' => $session['avatar'], ':rd' => $today, ':rt' => $rating, ':txt' => $text
        ]);
        $pdo->prepare('UPDATE doctors SET total_reviews = (SELECT COUNT(*) FROM doctor_reviews WHERE doctor_id = :d1), rating = ROUND((SELECT AVG(rating) FROM doctor_reviews WHERE doctor_id = :d2), 2) WHERE id = :d3')
            ->execute([':d1' => $targetId, ':d2' => $targetId, ':d3' => $targetId]);
    } else {
        $pdo->prepare('UPDATE clinics SET total_reviews = total_reviews + 1 WHERE id = :cid')->execute([':cid' => $targetId]);
    }

    CacheManager::invalidatePrefix('directory_');
    CacheManager::sendJson(['success' => true, 'review' => ['name' => $session['name'], 'avatar' => $session['avatar'], 'date' => $today, 'rating' => $rating, 'text' => $text]], 201);
}

if ($action === 'campaign') {
    $campaignId = trim((string)($body['campaignId'] ?? ''));
    if ($campaignId === '') {
        CacheManager::sendJson(['error' => 'campaignId is required'], 400);
    }
    $chk = $pdo->prepare('SELECT id FROM campaigns WHERE id = :cid LIMIT 1');
    $chk->execute([':cid' => $campaignId]);
    if (!$chk->fetch()) {
        CacheManager::sendJson(['error' => 'Campaign not found'], 404);
    }
    $stmt = $pdo->prepare('INSERT IGNORE INTO campaign_registrations (campaign_id, owner_id) VALUES (:cid, :oid)');
    $stmt->execute([':cid' => $campaignId, ':oid' => $ownerId]);
    CacheManager::invalidatePrefix("bootstrap_{$ownerId}");
    CacheManager::sendJson(['registered' => true, 'campaignId' => $campaignId], 201);
}

CacheManager::sendJson(['error' => 'Unknown action'], 400);
