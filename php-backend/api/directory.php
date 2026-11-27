<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/session.php';
require_once __DIR__ . '/../config/cache.php';

SessionManager::boot();

$type = $_GET['type'] ?? 'all';
$q = trim((string)($_GET['q'] ?? ''));

$cacheKey = 'directory_' . md5($type . '|' . strtolower($q));

CacheManager::sendJsonCached($cacheKey, function () use ($type, $q): array {
    $pdo = Database::getConnection();
    $result = [];

    if ($type === 'clinics' || $type === 'all') {
        if ($q !== '') {
            $like = '%' . $q . '%';
            $stmt = $pdo->prepare('SELECT * FROM clinics WHERE name LIKE ? OR division LIKE ? OR district LIKE ? OR upazila LIKE ? OR address LIKE ? ORDER BY rating DESC');
            $stmt->execute([$like, $like, $like, $like, $like]);
        } else {
            $stmt = $pdo->query('SELECT * FROM clinics ORDER BY rating DESC');
        }
        $clinics = [];
        foreach ($stmt->fetchAll() as $row) {
            $clinics[] = [
                'id'           => $row['id'],
                'name'         => $row['name'],
                'division'     => $row['division'],
                'district'     => $row['district'],
                'upazila'      => $row['upazila'],
                'address'      => $row['address'],
                'phone'        => $row['phone'],
                'email'        => $row['email'],
                'rating'       => (float)$row['rating'],
                'totalReviews' => (int)$row['total_reviews'],
                'isOpen'       => (bool)$row['is_open'],
                'openHours'    => $row['open_hours'],
                'services'     => json_decode((string)$row['services_json'], true) ?: [],
                'logo'         => $row['logo'],
                'images'       => json_decode((string)$row['images_json'], true) ?: [],
            ];
        }
        $result['clinics'] = $clinics;
    }

    if ($type === 'doctors' || $type === 'all') {
        if ($q !== '') {
            $like = '%' . $q . '%';
            $stmt = $pdo->prepare(
                'SELECT d.*, c.name AS clinic_name FROM doctors d
                 JOIN clinics c ON c.id = d.clinic_id
                 WHERE d.name LIKE ? OR d.specialty LIKE ? OR c.name LIKE ?
                 ORDER BY d.rating DESC'
            );
            $stmt->execute([$like, $like, $like]);
        } else {
            $stmt = $pdo->query('SELECT d.*, c.name AS clinic_name FROM doctors d JOIN clinics c ON c.id = d.clinic_id ORDER BY d.rating DESC');
        }
        $docRows = $stmt->fetchAll();
        $revRows = $pdo->query('SELECT doctor_id, reviewer_name AS name, reviewer_avatar AS avatar, review_date AS date, rating, review_text AS text FROM doctor_reviews ORDER BY review_date DESC, id DESC')->fetchAll();
        $reviewsByDoc = [];
        foreach ($revRows as $r) {
            $did = $r['doctor_id'];
            unset($r['doctor_id']);
            $r['rating'] = (int)$r['rating'];
            $reviewsByDoc[$did][] = $r;
        }
        $doctors = [];
        foreach ($docRows as $row) {
            $doctors[] = [
                'id'           => $row['id'],
                'name'         => $row['name'],
                'avatar'       => $row['avatar'],
                'specialty'    => $row['specialty'],
                'degree'       => $row['degree'],
                'university'   => $row['university'],
                'experience'   => $row['experience'],
                'rating'       => (float)$row['rating'],
                'totalReviews' => (int)$row['total_reviews'],
                'status'       => $row['status'],
                'whatsapp'     => $row['whatsapp'],
                'facebook'     => $row['facebook'],
                'email'        => $row['email'],
                'clinicName'   => $row['clinic_name'],
                'clinicId'     => $row['clinic_id'],
                'about'        => $row['about'],
                'reviews'      => $reviewsByDoc[$row['id']] ?? [],
            ];
        }
        $result['doctors'] = $doctors;
    }

    if ($type === 'campaigns' || $type === 'all') {
        if ($q !== '') {
            $like = '%' . $q . '%';
            $stmt = $pdo->prepare('SELECT * FROM campaigns WHERE name LIKE ? OR organizer LIKE ? OR division LIKE ? OR campaign_type LIKE ? ORDER BY start_date DESC');
            $stmt->execute([$like, $like, $like, $like]);
        } else {
            $stmt = $pdo->query('SELECT * FROM campaigns ORDER BY start_date DESC');
        }
        $campaigns = [];
        foreach ($stmt->fetchAll() as $row) {
            $campaigns[] = [
                'id'          => $row['id'],
                'name'        => $row['name'],
                'organizer'   => $row['organizer'],
                'division'    => $row['division'],
                'district'    => $row['district'],
                'upazila'     => $row['upazila'],
                'address'     => $row['address'],
                'phone'       => $row['phone'],
                'email'       => $row['email'],
                'startDate'   => $row['start_date'],
                'endDate'     => $row['end_date'],
                'startTime'   => $row['start_time'],
                'endTime'     => $row['end_time'],
                'status'      => $row['status'],
                'type'        => $row['campaign_type'],
                'vaccines'    => json_decode((string)$row['vaccines_json'], true) ?: [],
                'targetPets'  => $row['target_pets'],
                'description' => $row['description'],
                'images'      => json_decode((string)$row['images_json'], true) ?: [],
            ];
        }
        $result['campaigns'] = $campaigns;
    }

    return $result;
}, 300, 60);
