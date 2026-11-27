<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/session.php';
require_once __DIR__ . '/../config/cache.php';

$session = SessionManager::boot();
$consent = SessionManager::getConsent();

if (empty($session['authenticated'])) {
    CacheManager::sendJson([
        'authenticated' => false,
        'consent' => $consent,
    ]);
}

$ownerId = $session['owner_id'];

CacheManager::sendJsonCached("bootstrap_{$ownerId}", function () use ($session, $ownerId, $consent): array {
    $pdo = Database::getConnection();

    // Pets
    $petStmt = $pdo->prepare('SELECT id, name, date_of_birth AS dateOfBirth, species, breed, gender, microchip, avatar FROM pets WHERE owner_id = :oid ORDER BY created_at ASC');
    $petStmt->execute([':oid' => $ownerId]);
    $pets = $petStmt->fetchAll();

    // Vaccines & Manufacturers
    $vaccines = $pdo->query('SELECT id, name, min_age_days AS minAgeDays, interval_days AS intervalDays, total_doses AS totalDoses, validity_period AS validityPeriod FROM vaccines')->fetchAll();
    foreach ($vaccines as &$v) {
        $v['minAgeDays'] = (int)$v['minAgeDays'];
        $v['intervalDays'] = (int)$v['intervalDays'];
        $v['totalDoses'] = (int)$v['totalDoses'];
        $v['doses'] = [];
    }
    unset($v);

    $mfgRows = $pdo->query('SELECT id, vaccine_id, name, min_price AS minPrice, max_price AS maxPrice, code FROM vaccine_manufacturers')->fetchAll();
    $manufacturers = [];
    foreach ($mfgRows as $m) {
        $vid = $m['vaccine_id'];
        unset($m['vaccine_id']);
        $m['minPrice'] = (int)$m['minPrice'];
        $m['maxPrice'] = (int)$m['maxPrice'];
        $manufacturers[$vid][] = $m;
    }

    // Vaccine History + Doses
    $histStmt = $pdo->prepare(
        'SELECT vh.id, vh.pet_id AS petId, vh.vaccine_id AS vaccineId, vh.vaccine_name AS vaccineName,
                vh.manufacturer_name AS manufacturerName, vh.clinic_name AS clinicName,
                vh.given_date AS givenDate, vh.expiry_date AS expiryDate, vh.next_dose_date AS nextDoseDate,
                vh.status, vh.dose_number AS doseNumber, vh.total_doses AS totalDoses, vh.validity_period AS validityPeriod
         FROM vaccine_history vh
         JOIN pets p ON p.id = vh.pet_id
         WHERE p.owner_id = :oid
         ORDER BY vh.created_at ASC'
    );
    $histStmt->execute([':oid' => $ownerId]);
    $history = $histStmt->fetchAll();

    if (!empty($history)) {
        $histIds = array_column($history, 'id');
        $placeholders = implode(',', array_fill(0, count($histIds), '?'));
        $doseStmt = $pdo->prepare(
            "SELECT history_id, dose_num AS doseNum, due_date AS dueDate, given_date AS givenDate,
                    status, age_at_dose AS ageAtDose, batch_no AS batchNo, lot_no AS lotNo,
                    clinic_name AS clinicName, vet_name AS vetName
             FROM vaccine_doses
             WHERE history_id IN ({$placeholders})
             ORDER BY dose_num ASC"
        );
        $doseStmt->execute($histIds);
        $dosesByHist = [];
        foreach ($doseStmt->fetchAll() as $d) {
            $hid = $d['history_id'];
            unset($d['history_id']);
            $d['doseNum'] = (int)$d['doseNum'];
            $d['ageAtDose'] = $d['ageAtDose'] !== null ? (int)$d['ageAtDose'] : null;
            $dosesByHist[$hid][] = $d;
        }
        foreach ($history as &$h) {
            $h['doseNumber'] = (int)$h['doseNumber'];
            $h['totalDoses'] = (int)$h['totalDoses'];
            $h['doses'] = $dosesByHist[$h['id']] ?? [];
        }
        unset($h);
    }

    // Appointments & Campaigns
    $apptStmt = $pdo->prepare('SELECT target_type AS type, target_id AS id, status, appointment_date AS date FROM appointments WHERE owner_id = :oid');
    $apptStmt->execute([':oid' => $ownerId]);
    $appointments = $apptStmt->fetchAll();

    $campStmt = $pdo->prepare('SELECT campaign_id FROM campaign_registrations WHERE owner_id = :oid');
    $campStmt->execute([':oid' => $ownerId]);
    $registeredCampaignIds = array_column($campStmt->fetchAll(), 'campaign_id');

    return [
        'authenticated' => true,
        'sessionToken'  => $session['session_id'] ?? '',
        'owner' => [
            'id'       => $ownerId,
            'name'     => $session['name'],
            'email'    => $session['email'],
            'phone'    => $session['phone'],
            'location' => $session['location'],
            'avatar'   => $session['avatar'],
        ],
        'consent'               => $consent,
        'csrfToken'             => $session['csrf_token'],
        'pets'                  => $pets,
        'vaccines'              => $vaccines,
        'vaccineManufacturers'  => $manufacturers,
        'vaccineHistory'        => $history,
        'appointments'          => $appointments,
        'registeredCampaignIds' => $registeredCampaignIds,
    ];
}, 120, 0);
