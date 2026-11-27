<?php
declare(strict_types=1);

require_once __DIR__ . '/config/database.php';

$token = trim((string)($_GET['token'] ?? ''));
$format = strtolower(trim((string)($_GET['format'] ?? 'html')));
$pdo = Database::getConnection();

function h(mixed $val): string
{
    return htmlspecialchars((string)($val ?? ''), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function getSpeciesAvatar(string $species): string
{
    $s = strtolower(trim($species));
    if ($s === 'cat') return 'https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=300&h=300&fit=crop';
    if ($s === 'rabbit') return 'https://images.unsplash.com/photo-1585110396000-c9ffd4e4b308?w=300&h=300&fit=crop';
    if ($s === 'bird') return 'https://images.unsplash.com/photo-1552728089-57bdde30beb3?w=300&h=300&fit=crop';
    return 'https://images.unsplash.com/photo-1543466835-00a7907e9de1?w=300&h=300&fit=crop';
}

if ($token === '') {
    http_response_code(400);
    echo $format === 'json' ? json_encode(['error' => 'Missing token']) : 'Missing verification token';
    exit;
}

$stmt = $pdo->prepare(
    'SELECT l.*, p.name AS pet_name, p.date_of_birth, p.species, p.breed, p.gender, p.microchip, p.avatar AS pet_avatar,
            o.name AS owner_name, o.phone AS owner_phone, o.location AS owner_location
     FROM vaccine_share_links l
     JOIN pets p ON p.id = l.pet_id
     JOIN owners o ON o.id = l.owner_id
     WHERE l.token = :tok AND l.is_active = 1 AND l.expires_at > UTC_TIMESTAMP()
     LIMIT 1'
);
$stmt->execute([':tok' => $token]);
$link = $stmt->fetch();

if (!$link) {
    http_response_code(404);
    if ($format === 'json') {
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error' => 'Verification link is invalid, revoked, or expired.']);
        exit;
    }
    echo '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AniMed+ Verification Unavailable</title><link href="https://fonts.googleapis.com/css2?family=Outfit:wght@500;700;800&display=swap" rel="stylesheet"></head><body style="margin:0;font-family:\'Outfit\',sans-serif;background:#F8FAFC;color:#0F172A;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:1.5rem;"><div style="background:#FFF;border:1.5px solid #E2E8F0;border-radius:20px;padding:2rem;max-width:420px;width:100%;text-align:center;box-shadow:0 12px 32px rgba(15,23,42,0.08);"><div style="width:64px;height:64px;border-radius:18px;background:#FEF2F2;color:#EF4444;display:flex;align-items:center;justify-content:center;font-size:1.75rem;margin:0 auto 1rem;">!</div><h1 style="margin:0 0 0.5rem;font-size:1.25rem;font-weight:800;">QR Pass Expired or Revoked</h1><p style="margin:0;color:#64748B;font-size:0.92rem;line-height:1.5;">Ask the pet owner to generate a fresh QR vaccination share code from their AniMed+ app.</p></div></body></html>';
    exit;
}

$historyIdFilter = trim((string)($link['history_id'] ?? ''));
if ($historyIdFilter !== '') {
    $hStmt = $pdo->prepare('SELECT * FROM vaccine_history WHERE pet_id = :pid AND id = :hid ORDER BY given_date DESC');
    $hStmt->execute([':pid' => $link['pet_id'], ':hid' => $historyIdFilter]);
} else {
    $hStmt = $pdo->prepare('SELECT * FROM vaccine_history WHERE pet_id = :pid ORDER BY given_date DESC');
    $hStmt->execute([':pid' => $link['pet_id']]);
}
$history = $hStmt->fetchAll();

if ($format === 'pdf') {
    define('ANIMED_PDF_LIB_ONLY', true);
    require_once __DIR__ . '/api/vaccines.php';
    $petArr = [
        'id' => $link['pet_id'],
        'name' => $link['pet_name'],
        'species' => $link['species'],
        'breed' => $link['breed'],
        'gender' => $link['gender'],
        'date_of_birth' => $link['date_of_birth'],
        'microchip' => $link['microchip'],
    ];
    $ownerArr = [
        'name' => $link['owner_name'],
        'email' => 'Verified via QR Pass',
        'phone' => $link['owner_phone'] ?: 'Not provided',
    ];
    $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $scriptDir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/verify.php')), '/');
    $verifyUrl = $scheme . '://' . $host . $scriptDir . '/verify.php?token=' . urlencode($token);
    $pdfBinary = buildVaccinationCardPdf($petArr, $ownerArr, $history, $pdo, $verifyUrl);
    header('Content-Type: application/pdf');
    header('Content-Disposition: attachment; filename="AniMed-' . preg_replace('/[^a-z0-9]/i', '_', (string)$link['pet_name']) . '-VaccineCard.pdf"');
    header('Cache-Control: no-store');
    header('Content-Length: ' . strlen($pdfBinary));
    echo $pdfBinary;
    exit;
}

$today = gmdate('Y-m-d');
$doseStmt = $pdo->prepare('SELECT * FROM vaccine_doses WHERE history_id = :hid ORDER BY dose_num ASC');
$completedCount = 0;
$runningCount = 0;
$expiredCount = 0;
$overdueDosesCount = 0;
$records = [];

foreach ($history as $row) {
    $doseStmt->execute([':hid' => $row['id']]);
    $doses = $doseStmt->fetchAll();
    $statusRaw = (string)($row['status'] ?? 'running');
    $exp = (string)($row['expiry_date'] ?? '');
    $isDateExpired = ($statusRaw === 'completed' && $exp !== '' && $exp < $today);
    $effectiveStatus = ($statusRaw === 'expired' || $isDateExpired) ? 'expired' : $statusRaw;

    if ($effectiveStatus === 'expired') {
        $expiredCount++;
    } elseif ($effectiveStatus === 'running') {
        $runningCount++;
        foreach ($doses as $d) {
            if (($d['status'] ?? '') === 'overdue') {
                $overdueDosesCount++;
            }
        }
    } else {
        $completedCount++;
    }

    $records[] = [
        'id' => $row['id'],
        'vaccineName' => $row['vaccine_name'],
        'manufacturerName' => $row['manufacturer_name'],
        'clinicName' => $row['clinic_name'] ?: 'Not specified',
        'givenDate' => $row['given_date'] ?: null,
        'expiryDate' => $row['expiry_date'] ?: null,
        'nextDoseDate' => $row['next_dose_date'] ?: null,
        'status' => $effectiveStatus,
        'doseNumber' => (int)$row['dose_number'],
        'totalDoses' => (int)$row['total_doses'],
        'validityPeriod' => $row['validity_period'],
        'doses' => array_map(static function ($d) {
            return [
                'doseNum' => (int)$d['dose_num'],
                'dueDate' => $d['due_date'] ?: null,
                'givenDate' => $d['given_date'] ?: null,
                'status' => $d['status'],
                'batchNo' => $d['batch_no'] ?: null,
                'lotNo' => $d['lot_no'] ?: null,
                'clinicName' => $d['clinic_name'] ?: null,
                'vetName' => $d['vet_name'] ?: null,
            ];
        }, $doses),
    ];
}

$overallStatus = 'none';
$overallLabel = 'No Vaccination Records';
if (!empty($records)) {
    if ($overdueDosesCount > 0) {
        $overallStatus = 'overdue';
        $overallLabel = 'Action Needed: Dose Overdue';
    } elseif ($expiredCount > 0 && $completedCount === 0 && $runningCount === 0) {
        $overallStatus = 'expired';
        $overallLabel = 'Revaccination Needed (Expired)';
    } elseif ($expiredCount > 0) {
        $overallStatus = 'expired';
        $overallLabel = 'Expired Vaccine Alert';
    } elseif ($runningCount > 0 && $completedCount === 0) {
        $overallStatus = 'partial';
        $overallLabel = 'Immunization In Progress';
    } elseif ($runningCount > 0) {
        $overallStatus = 'partial';
        $overallLabel = 'Protected · Boosters Running';
    } else {
        $overallStatus = 'protected';
        $overallLabel = 'Up to Date & Protected';
    }
}

$summary = [
    'overallStatus' => $overallStatus,
    'overallLabel' => $overallLabel,
    'counts' => [
        'total' => count($records),
        'completed' => $completedCount,
        'running' => $runningCount,
        'expired' => $expiredCount,
        'overdueDoses' => $overdueDosesCount,
    ],
];

if ($format === 'json') {
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode([
        'verified' => true,
        'certificateId' => 'CARD-' . strtoupper((string)$link['pet_id']),
        'token' => $link['token'],
        'expiresAt' => $link['expires_at'],
        'scanCount' => (int)$link['scan_count'],
        'pet' => [
            'id' => $link['pet_id'],
            'name' => $link['pet_name'],
            'species' => $link['species'],
            'breed' => $link['breed'],
            'gender' => $link['gender'],
            'dateOfBirth' => $link['date_of_birth'],
            'microchip' => $link['microchip'] ?: 'N/A',
            'avatar' => $link['pet_avatar'] ?: getSpeciesAvatar((string)$link['species']),
        ],
        'owner' => [
            'name' => $link['owner_name'],
            'phone' => $link['owner_phone'] ?: 'Not provided',
            'location' => $link['owner_location'] ?: 'Not provided',
        ],
        'summary' => $summary,
        'records' => $records,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

$pdo->prepare('UPDATE vaccine_share_links SET scan_count = scan_count + 1, last_scanned_at = UTC_TIMESTAMP() WHERE token = :tok')->execute([':tok' => $token]);

$statusColors = [
    'protected' => ['#ECFDF5', '#047857', '#A7F3D0'],
    'partial'   => ['#EFF6FF', '#1D4ED8', '#BFDBFE'],
    'overdue'   => ['#FEF2F2', '#DC2626', '#FECACA'],
    'expired'   => ['#FEF2F2', '#DC2626', '#FECACA'],
    'none'      => ['#F1F5F9', '#475569', '#CBD5E1'],
];
[$stBg, $stFg, $stBorder] = $statusColors[$overallStatus] ?? $statusColors['none'];
$petAvatar = $link['pet_avatar'] ?: getSpeciesAvatar((string)$link['species']);
$pdfUrl = 'verify.php?token=' . urlencode($token) . '&format=pdf';
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title><?php echo h($link['pet_name']); ?> · AniMed+ Verified Vaccination Status</title>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
</head>
<body style="margin:0;font-family:'Outfit',-apple-system,BlinkMacSystemFont,sans-serif;background:linear-gradient(180deg,#FFF0EB 0%,#F8FAFC 35%,#F1F5F9 100%);color:#0F172A;min-height:100vh;padding:1rem;">
  <div style="max-width:540px;margin:0 auto 2rem;">
    <div style="background:linear-gradient(135deg,#FF6B4A 0%,#FF8E72 100%);color:#FFF;border-radius:20px;padding:1.25rem;box-shadow:0 10px 28px rgba(255,107,74,0.28);margin-bottom:1rem;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
        <div style="font-weight:900;font-size:1.15rem;">AniMed+ Vet Pass</div>
        <span style="background:rgba(255,255,255,0.22);padding:0.25rem 0.7rem;border-radius:999px;font-size:0.72rem;font-weight:800;">VERIFIED RECORD</span>
      </div>
      <div style="font-size:0.78rem;opacity:0.92;margin-top:0.35rem;font-weight:600;">Certificate ID: CARD-<?php echo h(strtoupper((string)$link['pet_id'])); ?> &middot; Checked <?php echo h($today); ?></div>
    </div>

    <div style="background:<?php echo $stBg; ?>;border:1.5px solid <?php echo $stBorder; ?>;color:<?php echo $stFg; ?>;border-radius:16px;padding:0.9rem 1rem;margin-bottom:1rem;display:flex;align-items:center;justify-content:space-between;gap:0.75rem;">
      <div>
        <div style="font-size:0.7rem;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;opacity:0.85;">Overall Vaccination Status</div>
        <div style="font-size:1.05rem;font-weight:800;margin-top:0.1rem;"><?php echo h($overallLabel); ?></div>
      </div>
      <div style="text-align:right;font-size:0.78rem;font-weight:700;">
        <div><?php echo $completedCount; ?> Completed</div>
        <div><?php echo $runningCount; ?> Running &middot; <?php echo $expiredCount; ?> Expired</div>
      </div>
    </div>

    <div style="background:#FFF;border:1.5px solid #E2E8F0;border-radius:20px;padding:1.15rem;margin-bottom:1rem;box-shadow:0 4px 12px rgba(15,23,42,0.05);">
      <div style="display:flex;align-items:center;gap:0.9rem;">
        <img src="<?php echo h($petAvatar); ?>" alt="<?php echo h($link['pet_name']); ?>" style="width:68px;height:68px;border-radius:16px;object-fit:cover;border:2px solid #FFF0EB;flex-shrink:0;">
        <div style="min-width:0;flex:1;">
          <div style="font-weight:900;font-size:1.25rem;color:#0F172A;"><?php echo h($link['pet_name']); ?></div>
          <div style="font-size:0.85rem;color:#64748B;font-weight:600;"><?php echo h($link['species']); ?> &middot; <?php echo h($link['breed']); ?></div>
          <div style="font-size:0.78rem;color:#475569;font-weight:600;margin-top:0.2rem;">Gender: <?php echo h($link['gender']); ?> &middot; DOB: <?php echo h($link['date_of_birth']); ?></div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;margin-top:0.9rem;padding-top:0.85rem;border-top:1px solid #F1F5F9;font-size:0.8rem;">
        <div><span style="color:#64748B;">Microchip:</span><br><strong><?php echo h($link['microchip'] ?: 'N/A'); ?></strong></div>
        <div><span style="color:#64748B;">Owner:</span><br><strong><?php echo h($link['owner_name']); ?></strong> (<?php echo h($link['owner_phone'] ?: 'N/A'); ?>)</div>
      </div>
    </div>

    <div style="font-weight:800;font-size:1rem;margin:0 0 0.65rem 0.25rem;">Immunization Records (<?php echo count($records); ?>)</div>
    <?php if (empty($records)): ?>
      <div style="background:#F8FAFC;border:1.5px solid #E2E8F0;border-radius:14px;padding:1.25rem;text-align:center;color:#64748B;font-size:0.9rem;">No vaccination records have been logged yet.</div>
    <?php else: foreach ($records as $rec):
      $badgeCss = $rec['status'] === 'expired' ? 'background:#FEF2F2;color:#DC2626;' : ($rec['status'] === 'running' ? 'background:#EFF6FF;color:#2563EB;' : 'background:#ECFDF5;color:#059669;');
      $stLabel = $rec['status'] === 'expired' ? 'EXPIRED' : ($rec['status'] === 'running' ? "RUNNING ({$rec['doseNumber']}/{$rec['totalDoses']})" : 'PROTECTED');
    ?>
      <div style="background:#FFF;border:1.5px solid #E2E8F0;border-radius:16px;padding:1rem;margin-bottom:0.75rem;box-shadow:0 2px 8px rgba(15,23,42,0.04);">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.6rem;">
          <div>
            <div style="font-weight:800;font-size:1rem;color:#0F172A;"><?php echo h($rec['vaccineName']); ?></div>
            <div style="font-size:0.8rem;color:#64748B;font-weight:600;margin-top:0.15rem;"><?php echo h($rec['manufacturerName']); ?> &middot; <?php echo h($rec['clinicName']); ?></div>
          </div>
          <span style="padding:0.25rem 0.65rem;border-radius:999px;font-size:0.72rem;font-weight:800;white-space:nowrap;<?php echo $badgeCss; ?>"><?php echo h($stLabel); ?></span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:0.75rem;font-size:0.78rem;color:#475569;margin-top:0.6rem;font-weight:600;">
          <span>Given: <strong><?php echo h($rec['givenDate'] ?: '-'); ?></strong></span>
          <span>Expires: <strong><?php echo h($rec['expiryDate'] ?: '-'); ?></strong></span>
        </div>
        <?php foreach ($rec['doses'] as $d):
          $dCss = $d['status'] === 'overdue' ? 'background:#FEF2F2;color:#DC2626;' : ($d['status'] === 'scheduled' ? 'background:#FEF3C7;color:#D97706;' : 'background:#ECFDF5;color:#059669;');
          $dParts = array_filter([
            !empty($d['givenDate']) ? 'Given: ' . $d['givenDate'] : 'Due: ' . ($d['dueDate'] ?: '-'),
            !empty($d['vetName']) ? 'Vet: ' . $d['vetName'] : '',
            !empty($d['batchNo']) ? 'Batch: ' . $d['batchNo'] : '',
          ]);
        ?>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;padding:0.45rem 0.65rem;background:#F8FAFC;border-radius:10px;font-size:0.78rem;margin-top:0.4rem;">
            <div><strong>Dose <?php echo (int)$d['doseNum']; ?></strong> <span style="color:#64748B;"><?php echo h(implode(' · ', $dParts)); ?></span></div>
            <span style="padding:0.18rem 0.55rem;border-radius:999px;font-weight:700;text-transform:uppercase;font-size:0.68rem;<?php echo $dCss; ?>"><?php echo h($d['status']); ?></span>
          </div>
        <?php endforeach; ?>
      </div>
    <?php endforeach; endif; ?>

    <a href="<?php echo h($pdfUrl); ?>" style="display:block;text-align:center;text-decoration:none;background:linear-gradient(135deg,#FF6B4A 0%,#FF8E72 100%);color:#FFF;padding:0.9rem 1.25rem;border-radius:14px;font-weight:800;font-size:0.95rem;box-shadow:0 6px 18px rgba(255,107,74,0.3);margin-top:1rem;">Download Official PDF Certificate</a>
  </div>
</body>
</html>
