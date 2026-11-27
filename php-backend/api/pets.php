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
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$body = json_decode((string)file_get_contents('php://input'), true) ?: [];

function getSpeciesDefaultAvatar(string $species): string
{
    $s = strtolower(trim($species));
    if ($s === 'cat') return 'https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=300&h=300&fit=crop';
    if ($s === 'rabbit') return 'https://images.unsplash.com/photo-1585110396000-c9ffd4e4b308?w=300&h=300&fit=crop';
    if ($s === 'bird') return 'https://images.unsplash.com/photo-1552728089-57bdde30beb3?w=300&h=300&fit=crop';
    return 'https://images.unsplash.com/photo-1543466835-00a7907e9de1?w=300&h=300&fit=crop';
}

if ($method === 'GET') {
    $stmt = $pdo->prepare('SELECT id, name, date_of_birth AS dateOfBirth, species, breed, gender, microchip, avatar FROM pets WHERE owner_id = :oid ORDER BY created_at ASC');
    $stmt->execute([':oid' => $ownerId]);
    CacheManager::sendJson(['pets' => $stmt->fetchAll()]);
}

if ($method === 'POST') {
    $name = trim((string)($body['name'] ?? ''));
    $dob = trim((string)($body['dateOfBirth'] ?? ''));
    $species = trim((string)($body['species'] ?? ''));
    if ($name === '' || $dob === '' || $species === '') {
        CacheManager::sendJson(['error' => 'Name, date of birth, and species are required'], 400);
    }

    $id = 'PET-' . strtoupper(substr(bin2hex(random_bytes(4)), 0, 6));
    $breed = trim((string)($body['breed'] ?? 'Unknown')) ?: 'Unknown';
    $gender = trim((string)($body['gender'] ?? 'Unknown')) ?: 'Unknown';
    $microchip = trim((string)($body['microchip'] ?? 'N/A')) ?: 'N/A';
    $avatar = trim((string)($body['avatar'] ?? '')) ?: getSpeciesDefaultAvatar($species);

    $stmt = $pdo->prepare('INSERT INTO pets (id, owner_id, name, date_of_birth, species, breed, gender, microchip, avatar) VALUES (:id, :oid, :name, :dob, :sp, :br, :gn, :mc, :av)');
    $stmt->execute([
        ':id' => $id, ':oid' => $ownerId, ':name' => $name, ':dob' => $dob,
        ':sp' => $species, ':br' => $breed, ':gn' => $gender, ':mc' => $microchip, ':av' => $avatar
    ]);

    CacheManager::invalidatePrefix("bootstrap_{$ownerId}");
    CacheManager::sendJson(['pet' => ['id' => $id, 'name' => $name, 'dateOfBirth' => $dob, 'species' => $species, 'breed' => $breed, 'gender' => $gender, 'microchip' => $microchip, 'avatar' => $avatar]], 201);
}

if ($method === 'PUT') {
    $id = trim((string)($body['id'] ?? $_GET['id'] ?? ''));
    $name = trim((string)($body['name'] ?? ''));
    $dob = trim((string)($body['dateOfBirth'] ?? ''));
    $species = trim((string)($body['species'] ?? ''));
    if ($id === '' || $name === '' || $dob === '' || $species === '') {
        CacheManager::sendJson(['error' => 'Missing required fields'], 400);
    }

    $breed = trim((string)($body['breed'] ?? 'Unknown')) ?: 'Unknown';
    $gender = trim((string)($body['gender'] ?? 'Unknown')) ?: 'Unknown';
    $microchip = trim((string)($body['microchip'] ?? 'N/A')) ?: 'N/A';
    $avatar = trim((string)($body['avatar'] ?? '')) ?: getSpeciesDefaultAvatar($species);

    $stmt = $pdo->prepare('UPDATE pets SET name = :name, date_of_birth = :dob, species = :sp, breed = :br, gender = :gn, microchip = :mc, avatar = :av WHERE id = :id AND owner_id = :oid');
    $stmt->execute([
        ':name' => $name, ':dob' => $dob, ':sp' => $species, ':br' => $breed,
        ':gn' => $gender, ':mc' => $microchip, ':av' => $avatar, ':id' => $id, ':oid' => $ownerId
    ]);

    CacheManager::invalidatePrefix("bootstrap_{$ownerId}");
    CacheManager::sendJson(['pet' => ['id' => $id, 'name' => $name, 'dateOfBirth' => $dob, 'species' => $species, 'breed' => $breed, 'gender' => $gender, 'microchip' => $microchip, 'avatar' => $avatar]]);
}

if ($method === 'DELETE') {
    $id = trim((string)($_GET['id'] ?? $body['id'] ?? ''));
    if ($id === '') {
        CacheManager::sendJson(['error' => 'Pet ID is required'], 400);
    }
    $stmt = $pdo->prepare('DELETE FROM pets WHERE id = :id AND owner_id = :oid');
    $stmt->execute([':id' => $id, ':oid' => $ownerId]);
    CacheManager::invalidatePrefix("bootstrap_{$ownerId}");
    CacheManager::sendJson(['deleted' => true, 'id' => $id]);
}

CacheManager::sendJson(['error' => 'Method not allowed'], 405);
