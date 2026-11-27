<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/qr.php';

if (!defined('ANIMED_PDF_LIB_ONLY')) {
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
}

function pdfEscapeText(string $str): string
{
    $ascii = preg_replace('/[^\x20-\x7E]/', ' ', $str) ?? '';
    return str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $ascii);
}

function pdfTruncate(string $str, int $max): string
{
    if (strlen($str) <= $max) return $str;
    return substr($str, 0, max(0, $max - 3)) . '...';
}

function buildVaccinationCardPdf(array $pet, array $session, array $history, PDO $pdo, ?string $verifyUrl = null): string
{
    $pageW = 595.28;
    $pageH = 841.89;
    $left = 36;
    $contentW = $pageW - 72;

    $pages = [];
    $stream = '';

    $addText = static function (float $x, float $yTop, string $text, float $size, bool $bold, string $rgb) use (&$stream, $pageH): void {
        $y = $pageH - $yTop;
        $font = $bold ? 'F2' : 'F1';
        $stream .= sprintf("BT /%s %.2F Tf %s rg %.2F %.2F Td (%s) Tj ET\n", $font, $size, $rgb, $x, $y, pdfEscapeText($text));
    };
    $addRect = static function (float $x, float $yTop, float $w, float $h, string $fillRgb, ?string $strokeRgb = null) use (&$stream, $pageH): void {
        $y = $pageH - $yTop - $h;
        if ($strokeRgb !== null) {
            $stream .= sprintf("q %s rg %s RG 0.8 w %.2F %.2F %.2F %.2F re B Q\n", $fillRgb, $strokeRgb, $x, $y, $w, $h);
        } else {
            $stream .= sprintf("q %s rg %.2F %.2F %.2F %.2F re f Q\n", $fillRgb, $x, $y, $w, $h);
        }
    };

    $hasQr = ($verifyUrl !== null && $verifyUrl !== '');

    // Header banner
    $addRect($left, 32, $contentW, 74, '1.00 0.42 0.29');
    $addText($left + 20, 58, 'AniMed+ Official Pet Vaccination Card', $hasQr ? 17.5 : 19, true, '1 1 1');
    $addText($left + 20, 82, 'Certificate ID: CARD-' . strtoupper((string)$pet['id']) . '   |   Issued: ' . gmdate('Y-m-d'), 9.5, false, '1 1 1');

    if ($hasQr) {
        $qrMatrix = AnimedQr::encode((string)$verifyUrl);
        $modCount = count($qrMatrix);
        if ($modCount > 0) {
            $qrBoxX = $left + $contentW - 68;
            $qrBoxY = 39;
            $addRect($qrBoxX, $qrBoxY, 60, 60, '1 1 1');
            $qrDrawSize = 52.0;
            $modSize = $qrDrawSize / $modCount;
            $qrStartX = $qrBoxX + 4.0;
            $qrStartYTop = $qrBoxY + 4.0;
            $stream .= "q 0.06 0.09 0.16 rg ";
            for ($r = 0; $r < $modCount; $r++) {
                for ($c = 0; $c < $modCount; $c++) {
                    if ($qrMatrix[$r][$c] === 1) {
                        $mx = $qrStartX + ($c * $modSize);
                        $my = $pageH - ($qrStartYTop + (($r + 1) * $modSize));
                        $stream .= sprintf("%.2F %.2F %.2F %.2F re ", $mx, $my, $modSize + 0.03, $modSize + 0.03);
                    }
                }
            }
            $stream .= "f Q\n";
        }
    }

    // Summary Box
    $y = 122;
    $addRect($left, $y, $contentW, 102, '0.97 0.98 0.99', '0.89 0.91 0.94');
    $addText($left + 16, $y + 20, 'PET PROFILE', 10, true, '1.00 0.42 0.29');
    $addText($left + 16, $y + 39, pdfTruncate((string)$pet['name'], 32), 14, true, '0.06 0.09 0.16');
    $addText($left + 16, $y + 57, 'Species: ' . $pet['species'] . '   |   Breed: ' . pdfTruncate((string)$pet['breed'], 26), 9.5, false, '0.28 0.33 0.41');
    $addText($left + 16, $y + 73, 'Gender: ' . $pet['gender'] . '   |   DOB: ' . $pet['date_of_birth'], 9.5, false, '0.28 0.33 0.41');
    $addText($left + 16, $y + 89, 'Microchip ID: ' . ($pet['microchip'] ?: 'N/A'), 9.5, false, '0.28 0.33 0.41');

    $rx = $left + ($contentW * 0.54);
    $addText($rx, $y + 20, 'OWNER DETAILS', 10, true, '0.39 0.40 0.95');
    $addText($rx, $y + 39, pdfTruncate((string)$session['name'], 28), 12, true, '0.06 0.09 0.16');
    $addText($rx, $y + 57, 'Email: ' . pdfTruncate((string)$session['email'], 32), 9.5, false, '0.28 0.33 0.41');
    $addText($rx, $y + 73, 'Phone: ' . pdfTruncate((string)($session['phone'] ?? 'Not provided'), 28), 9.5, false, '0.28 0.33 0.41');
    $addText($rx, $y + 89, 'Records Included: ' . count($history), 9.5, false, '0.28 0.33 0.41');

    $y += 120;
    $addText($left, $y + 12, 'Immunization History & Dose Certificate', 13, true, '0.06 0.09 0.16');
    $y += 24;

    $cols = [118, 92, 68, 68, 102, 75];
    $hdrs = ['Vaccine', 'Manufacturer', 'Given', 'Expiry', 'Clinic', 'Status'];
    $addRect($left, $y, $contentW, 24, '1.00 0.94 0.92');
    $cx = $left + 8;
    foreach ($hdrs as $idx => $hLabel) {
        $addText($cx, $y + 15, $hLabel, 9, true, '0.06 0.09 0.16');
        $cx += $cols[$idx];
    }
    $y += 26;

    $doseStmt = $pdo->prepare('SELECT * FROM vaccine_doses WHERE history_id = :hid ORDER BY dose_num ASC');

    if (empty($history)) {
        $addRect($left, $y, $contentW, 40, '0.97 0.98 0.99', '0.89 0.91 0.94');
        $addText($left + 14, $y + 24, 'No vaccination records logged for this pet yet.', 10, false, '0.39 0.45 0.55');
        $y += 50;
    } else {
        foreach ($history as $rowIdx => $h) {
            if ($y > $pageH - 130) {
                $pages[] = $stream;
                $stream = '';
                $y = 44;
            }
            $bg = ($rowIdx % 2 === 0) ? '1 1 1' : '0.97 0.98 0.99';
            $addRect($left, $y, $contentW, 26, $bg, '0.89 0.91 0.94');
            $stUpper = strtoupper((string)$h['status']);
            $stRgb = $stUpper === 'EXPIRED' ? '0.94 0.27 0.27' : ($stUpper === 'RUNNING' ? '0.23 0.51 0.96' : '0.06 0.73 0.51');
            $vals = [
                pdfTruncate((string)$h['vaccine_name'], 22),
                pdfTruncate((string)$h['manufacturer_name'], 17),
                (string)($h['given_date'] ?: '-'),
                (string)($h['expiry_date'] ?: '-'),
                pdfTruncate((string)($h['clinic_name'] ?: '-'), 19),
                $stUpper . ' (' . $h['dose_number'] . '/' . $h['total_doses'] . ')',
            ];
            $rx2 = $left + 8;
            foreach ($vals as $idx => $v) {
                $addText($rx2, $y + 16, $v, 8.5, ($idx === 0 || $idx === 5), $idx === 5 ? $stRgb : '0.06 0.09 0.16');
                $rx2 += $cols[$idx];
            }
            $y += 26;

            $doseStmt->execute([':hid' => $h['id']]);
            $doses = $doseStmt->fetchAll();
            if (!empty($doses)) {
                $boxH = count($doses) * 14 + 10;
                if ($y + $boxH > $pageH - 90) {
                    $pages[] = $stream;
                    $stream = '';
                    $y = 44;
                }
                $addRect($left, $y, $contentW, $boxH, '1.00 0.99 0.99', '0.95 0.96 0.98');
                foreach ($doses as $di => $d) {
                    $dy = $y + 14 + ($di * 14);
                    $parts = [
                        'Dose ' . $d['dose_num'],
                        'Status: ' . strtoupper((string)$d['status']),
                        !empty($d['given_date']) ? 'Given: ' . $d['given_date'] : 'Due: ' . ($d['due_date'] ?: '-'),
                        !empty($d['vet_name']) ? 'Vet: ' . $d['vet_name'] : '',
                        !empty($d['batch_no']) ? 'Batch: ' . $d['batch_no'] : '',
                    ];
                    $line = '* ' . implode('  |  ', array_filter($parts));
                    $addText($left + 12, $dy, pdfTruncate($line, 96), 8, false, '0.39 0.45 0.55');
                }
                $y += $boxH + 6;
            }
        }
    }

    $footerH = $hasQr ? 54 : 44;
    $footerY = min($pageH - 86, max($y + 18, 676));
    $addRect($left, $footerY, $contentW, $footerH, '0.93 0.99 0.96', '0.65 0.95 0.82');
    $addText($left + 14, $footerY + 18, 'VERIFIED ANIMED+ DIGITAL IMMUNIZATION CERTIFICATE', 9.5, true, '0.02 0.47 0.34');
    $addText($left + 14, $footerY + 32, 'Keep this official PDF card for veterinary visits, boarding, and travel compliance.', 8.5, false, '0.02 0.37 0.27');
    if ($hasQr) {
        $addText($left + 14, $footerY + 46, 'Scan top-right QR code or verify online: ' . pdfTruncate((string)$verifyUrl, 86), 7.8, false, '0.02 0.47 0.34');
    }

    $pages[] = $stream;

    // Assemble PDF 1.4 objects
    $objects = [];
    $objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    $pageObjIds = [];
    $nextId = 5;
    foreach ($pages as $pStream) {
        $contentId = $nextId++;
        $pageId = $nextId++;
        $objects[$contentId] = "<< /Length " . strlen($pStream) . " >>\nstream\n" . $pStream . "\nendstream";
        $objects[$pageId] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {$contentId} 0 R >>";
        $pageObjIds[] = $pageId . ' 0 R';
    }
    $objects[2] = '<< /Type /Pages /Kids [' . implode(' ', $pageObjIds) . '] /Count ' . count($pageObjIds) . ' >>';
    $objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
    $objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';
    ksort($objects);

    $pdf = "%PDF-1.4\n";
    $offsets = [0 => 0];
    foreach ($objects as $id => $obj) {
        $offsets[$id] = strlen($pdf);
        $pdf .= "{$id} 0 obj\n{$obj}\nendobj\n";
    }
    $xrefPos = strlen($pdf);
    $totalObjs = count($objects) + 1;
    $pdf .= "xref\n0 {$totalObjs}\n0000000000 65535 f \n";
    for ($i = 1; $i < $totalObjs; $i++) {
        $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
    }
    $pdf .= "trailer\n<< /Size {$totalObjs} /Root 1 0 R >>\nstartxref\n{$xrefPos}\n%%EOF";
    return $pdf;
}

function buildPhpVaccinationSummary(PDO $pdo, string $petId, string $historyIdFilter = ''): array
{
    if ($historyIdFilter !== '') {
        $hStmt = $pdo->prepare('SELECT * FROM vaccine_history WHERE pet_id = :pid AND id = :hid ORDER BY given_date DESC');
        $hStmt->execute([':pid' => $petId, ':hid' => $historyIdFilter]);
    } else {
        $hStmt = $pdo->prepare('SELECT * FROM vaccine_history WHERE pet_id = :pid ORDER BY given_date DESC');
        $hStmt->execute([':pid' => $petId]);
    }
    $history = $hStmt->fetchAll();
    $doseStmt = $pdo->prepare('SELECT * FROM vaccine_doses WHERE history_id = :hid ORDER BY dose_num ASC');
    $today = gmdate('Y-m-d');

    $completedCount = 0;
    $runningCount = 0;
    $expiredCount = 0;
    $overdueDosesCount = 0;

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
    }

    $overallStatus = 'none';
    $overallLabel = 'No Vaccination Records';
    if (!empty($history)) {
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

    return [
        'overallStatus' => $overallStatus,
        'overallLabel' => $overallLabel,
        'counts' => [
            'total' => count($history),
            'completed' => $completedCount,
            'running' => $runningCount,
            'expired' => $expiredCount,
            'overdueDoses' => $overdueDosesCount,
        ],
        'historyRows' => $history,
    ];
}

function ensurePhpShareToken(PDO $pdo, string $petId, string $ownerId, string $historyId = ''): string
{
    $findStmt = $pdo->prepare(
        "SELECT token FROM vaccine_share_links
         WHERE pet_id = :pid AND owner_id = :oid AND COALESCE(history_id, '') = :hid AND is_active = 1 AND expires_at > UTC_TIMESTAMP()
         ORDER BY created_at DESC LIMIT 1"
    );
    $findStmt->execute([':pid' => $petId, ':oid' => $ownerId, ':hid' => $historyId]);
    $existing = $findStmt->fetch();
    if ($existing && !empty($existing['token'])) {
        return (string)$existing['token'];
    }
    $token = rtrim(strtr(base64_encode(random_bytes(18)), '+/', '-_'), '=');
    $expiresAt = gmdate('Y-m-d H:i:s', time() + 30 * 86400);
    $insLink = $pdo->prepare(
        'INSERT INTO vaccine_share_links (token, pet_id, owner_id, history_id, is_active, scan_count, expires_at)
         VALUES (:tok, :pid, :oid, :hid, 1, 0, :exp)'
    );
    $insLink->execute([
        ':tok' => $token,
        ':pid' => $petId,
        ':oid' => $ownerId,
        ':hid' => $historyId !== '' ? $historyId : null,
        ':exp' => $expiresAt,
    ]);
    return $token;
}

if (defined('ANIMED_PDF_LIB_ONLY')) {
    return;
}

if (!empty($_GET['share_pet_id'])) {
    $petId = trim((string)$_GET['share_pet_id']);
    $pStmt = $pdo->prepare('SELECT * FROM pets WHERE id = :pid AND owner_id = :oid LIMIT 1');
    $pStmt->execute([':pid' => $petId, ':oid' => $ownerId]);
    $pet = $pStmt->fetch();
    if (!$pet) {
        CacheManager::sendJson(['error' => 'Pet not found'], 404);
    }

    if ($method === 'DELETE') {
        $historyId = trim((string)($_GET['historyId'] ?? ''));
        if ($historyId !== '') {
            $delStmt = $pdo->prepare("UPDATE vaccine_share_links SET is_active = 0 WHERE pet_id = :pid AND owner_id = :oid AND COALESCE(history_id, '') = :hid");
            $delStmt->execute([':pid' => $petId, ':oid' => $ownerId, ':hid' => $historyId]);
        } else {
            $delStmt = $pdo->prepare('UPDATE vaccine_share_links SET is_active = 0 WHERE pet_id = :pid AND owner_id = :oid');
            $delStmt->execute([':pid' => $petId, ':oid' => $ownerId]);
        }
        CacheManager::sendJson(['revoked' => true]);
    }

    if ($method === 'POST') {
        $historyId = trim((string)($body['historyId'] ?? ''));
        $regenerate = !empty($body['regenerate']);
        $existing = null;

        if (!$regenerate) {
            $findStmt = $pdo->prepare(
                "SELECT * FROM vaccine_share_links
                 WHERE pet_id = :pid AND owner_id = :oid AND COALESCE(history_id, '') = :hid AND is_active = 1 AND expires_at > UTC_TIMESTAMP()
                 ORDER BY created_at DESC LIMIT 1"
            );
            $findStmt->execute([':pid' => $petId, ':oid' => $ownerId, ':hid' => $historyId]);
            $existing = $findStmt->fetch();
        }

        if ($existing) {
            $token = (string)$existing['token'];
            $expiresAt = (string)$existing['expires_at'];
            $scanCount = (int)$existing['scan_count'];
        } else {
            $revStmt = $pdo->prepare("UPDATE vaccine_share_links SET is_active = 0 WHERE pet_id = :pid AND owner_id = :oid AND COALESCE(history_id, '') = :hid");
            $revStmt->execute([':pid' => $petId, ':oid' => $ownerId, ':hid' => $historyId]);

            $token = rtrim(strtr(base64_encode(random_bytes(18)), '+/', '-_'), '=');
            $expiresAt = gmdate('Y-m-d H:i:s', time() + 30 * 86400);
            $scanCount = 0;

            $insLink = $pdo->prepare(
                'INSERT INTO vaccine_share_links (token, pet_id, owner_id, history_id, is_active, scan_count, expires_at)
                 VALUES (:tok, :pid, :oid, :hid, 1, 0, :exp)'
            );
            $insLink->execute([
                ':tok' => $token,
                ':pid' => $petId,
                ':oid' => $ownerId,
                ':hid' => $historyId !== '' ? $historyId : null,
                ':exp' => $expiresAt,
            ]);
        }

        $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
        $scriptDir = rtrim(str_replace('\\', '/', dirname(dirname($_SERVER['SCRIPT_NAME'] ?? '/api/vaccines.php'))), '/');
        $shareUrl = $scheme . '://' . $host . $scriptDir . '/verify.php?token=' . urlencode($token);
        $summary = buildPhpVaccinationSummary($pdo, $petId, $historyId);

        CacheManager::sendJson([
            'token' => $token,
            'shareUrl' => $shareUrl,
            'expiresAt' => $expiresAt,
            'scanCount' => $scanCount,
            'historyId' => $historyId !== '' ? $historyId : null,
            'pet' => [
                'id' => $pet['id'],
                'name' => $pet['name'],
                'species' => $pet['species'],
                'breed' => $pet['breed'],
                'gender' => $pet['gender'],
                'dateOfBirth' => $pet['date_of_birth'],
                'microchip' => $pet['microchip'],
                'avatar' => $pet['avatar'],
            ],
            'summary' => [
                'overallStatus' => $summary['overallStatus'],
                'overallLabel' => $summary['overallLabel'],
                'counts' => $summary['counts'],
            ],
        ]);
    }
}

if ($method === 'GET' && !empty($_GET['card_pet_id'])) {
    $petId = trim((string)$_GET['card_pet_id']);
    $pStmt = $pdo->prepare('SELECT * FROM pets WHERE id = :pid AND owner_id = :oid LIMIT 1');
    $pStmt->execute([':pid' => $petId, ':oid' => $ownerId]);
    $pet = $pStmt->fetch();
    if (!$pet) {
        http_response_code(404);
        echo 'Pet not found';
        exit;
    }
    $historyIdFilter = trim((string)($_GET['historyId'] ?? ''));
    if ($historyIdFilter !== '') {
        $hStmt = $pdo->prepare('SELECT * FROM vaccine_history WHERE pet_id = :pid AND id = :hid ORDER BY given_date DESC');
        $hStmt->execute([':pid' => $petId, ':hid' => $historyIdFilter]);
    } else {
        $hStmt = $pdo->prepare('SELECT * FROM vaccine_history WHERE pet_id = :pid ORDER BY given_date DESC');
        $hStmt->execute([':pid' => $petId]);
    }
    $rows = $hStmt->fetchAll();
    $token = ensurePhpShareToken($pdo, $petId, $ownerId, $historyIdFilter);
    $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $scriptDir = rtrim(str_replace('\\', '/', dirname(dirname($_SERVER['SCRIPT_NAME'] ?? '/api/vaccines.php'))), '/');
    $verifyUrl = $scheme . '://' . $host . $scriptDir . '/verify.php?token=' . urlencode($token);
    $pdfBinary = buildVaccinationCardPdf($pet, $session, $rows, $pdo, $verifyUrl);

    header('Content-Type: application/pdf');
    header('Content-Disposition: attachment; filename="AniMed-' . preg_replace('/[^a-z0-9]/i', '_', $pet['name']) . '-VaccineCard.pdf"');
    header('Cache-Control: no-store');
    header('Content-Length: ' . strlen($pdfBinary));
    echo $pdfBinary;
    exit;
}

if ($method === 'POST') {
    $vaccineId = trim((string)($body['vaccineId'] ?? ''));
    $petId = trim((string)($body['petId'] ?? ''));
    $manufacturerName = trim((string)($body['manufacturerName'] ?? ''));
    $date = trim((string)($body['date'] ?? ''));
    $lot = trim((string)($body['lot'] ?? '')) ?: null;
    $batch = trim((string)($body['batch'] ?? '')) ?: null;
    $clinic = trim((string)($body['clinic'] ?? '')) ?: 'Not specified';
    $vet = trim((string)($body['vet'] ?? '')) ?: 'Not specified';
    $doseIndex = (int)($body['doseIndex'] ?? 0);
    $historyItemId = $body['historyItemId'] ?? null;

    if ($vaccineId === '' || $petId === '' || $date === '') {
        CacheManager::sendJson(['error' => 'vaccineId, petId, and date are required'], 400);
    }

    $vStmt = $pdo->prepare('SELECT * FROM vaccines WHERE id = :vid LIMIT 1');
    $vStmt->execute([':vid' => $vaccineId]);
    $vaccine = $vStmt->fetch();

    $pStmt = $pdo->prepare('SELECT * FROM pets WHERE id = :pid AND owner_id = :oid LIMIT 1');
    $pStmt->execute([':pid' => $petId, ':oid' => $ownerId]);
    $pet = $pStmt->fetch();

    if (!$vaccine || !$pet) {
        CacheManager::sendJson(['error' => 'Vaccine or pet not found'], 404);
    }

    $validityDays = $vaccine['validity_period'] === '6mo' ? 180 : ($vaccine['validity_period'] === '3yr' ? 1095 : 365);
    $expiryDate = gmdate('Y-m-d', strtotime($date . " +{$validityDays} days"));

    $existingHist = null;
    if ($historyItemId) {
        $hStmt = $pdo->prepare('SELECT * FROM vaccine_history WHERE id = :hid AND pet_id = :pid LIMIT 1');
        $hStmt->execute([':hid' => $historyItemId, ':pid' => $petId]);
        $existingHist = $hStmt->fetch();
    }

    $isExpiredRevaccination = false;
    if ($existingHist) {
        if ($existingHist['status'] === 'expired') {
            $isExpiredRevaccination = true;
        } elseif ($existingHist['status'] === 'completed' && !empty($existingHist['expiry_date'])) {
            if (strtotime($existingHist['expiry_date']) < strtotime(gmdate('Y-m-d'))) {
                $isExpiredRevaccination = true;
            }
        }
    }

    $pdo->beginTransaction();
    try {
        if ($existingHist && !$isExpiredRevaccination) {
            $dStmt = $pdo->prepare('SELECT * FROM vaccine_doses WHERE history_id = :hid ORDER BY dose_num ASC');
            $dStmt->execute([':hid' => $existingHist['id']]);
            $doses = $dStmt->fetchAll();

            if (!isset($doses[$doseIndex])) {
                throw new RuntimeException('Dose index not found');
            }
            $targetDose = $doses[$doseIndex];
            $isLate = ($targetDose['status'] === 'overdue') || (!empty($targetDose['due_date']) && $date > $targetDose['due_date']);
            $newDoseStatus = $isLate ? 'given-late' : 'given';

            $updDose = $pdo->prepare('UPDATE vaccine_doses SET status = :st, given_date = :gd, batch_no = :bn, lot_no = :ln, clinic_name = :cn, vet_name = :vn WHERE id = :id');
            $updDose->execute([
                ':st' => $newDoseStatus, ':gd' => $date, ':bn' => $batch, ':ln' => $lot,
                ':cn' => $clinic, ':vn' => $vet, ':id' => $targetDose['id']
            ]);

            $doses[$doseIndex]['status'] = $newDoseStatus;
            $hasPending = false;
            $givenCount = 0;
            foreach ($doses as $d) {
                if ($d['status'] === 'scheduled' || $d['status'] === 'overdue') {
                    $hasPending = true;
                }
                if ($d['status'] === 'given' || $d['status'] === 'given-late') {
                    $givenCount++;
                }
            }
            $newStatus = $hasPending ? 'running' : 'completed';

            $updHist = $pdo->prepare('UPDATE vaccine_history SET status = :st, dose_number = :dn, given_date = :gd, expiry_date = :ed, clinic_name = :cn WHERE id = :id');
            $updHist->execute([
                ':st' => $newStatus, ':dn' => $givenCount, ':gd' => $date,
                ':ed' => $expiryDate, ':cn' => $clinic, ':id' => $existingHist['id']
            ]);

            $recordId = $existingHist['id'];
        } else {
            $recordId = 'HIST-' . strtoupper(substr(bin2hex(random_bytes(4)), 0, 6));
            $totalDoses = (int)$vaccine['total_doses'];
            $intervalDays = (int)$vaccine['interval_days'];
            $nextDoseDate = $totalDoses > 1 ? gmdate('Y-m-d', strtotime($date . " +{$intervalDays} days")) : null;
            $status = $totalDoses > 1 ? 'running' : 'completed';

            $insHist = $pdo->prepare(
                'INSERT INTO vaccine_history (id, pet_id, vaccine_id, vaccine_name, manufacturer_name, clinic_name, given_date, expiry_date, next_dose_date, status, dose_number, total_doses, validity_period)
                 VALUES (:id, :pid, :vid, :vname, :mfg, :cn, :gd, :ed, :ndd, :st, 1, :td, :vp)'
            );
            $insHist->execute([
                ':id' => $recordId, ':pid' => $petId, ':vid' => $vaccineId, ':vname' => $vaccine['name'],
                ':mfg' => $manufacturerName, ':cn' => $clinic, ':gd' => $date, ':ed' => $expiryDate,
                ':ndd' => $nextDoseDate, ':st' => $status, ':td' => $totalDoses, ':vp' => $vaccine['validity_period']
            ]);

            $ageAtDose = (int)floor((time() - strtotime($pet['date_of_birth'])) / 86400);
            $insDose = $pdo->prepare(
                'INSERT INTO vaccine_doses (history_id, dose_num, due_date, given_date, status, age_at_dose, batch_no, lot_no, clinic_name, vet_name)
                 VALUES (:hid, :dn, :dd, :gd, :st, :age, :bn, :ln, :cn, :vn)'
            );
            for ($i = 0; $i < $totalDoses; $i++) {
                $dueDate = $i === 0 ? $date : gmdate('Y-m-d', strtotime($date . ' +' . ($intervalDays * $i) . ' days'));
                $insDose->execute([
                    ':hid' => $recordId, ':dn' => $i + 1, ':dd' => $dueDate,
                    ':gd' => $i === 0 ? $date : null, ':st' => $i === 0 ? 'given' : 'scheduled',
                    ':age' => $ageAtDose, ':bn' => $i === 0 ? $batch : null, ':ln' => $i === 0 ? $lot : null,
                    ':cn' => $i === 0 ? $clinic : null, ':vn' => $i === 0 ? $vet : null
                ]);
            }
        }
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        CacheManager::sendJson(['error' => $e->getMessage()], 500);
    }

    CacheManager::invalidatePrefix("bootstrap_{$ownerId}");
    CacheManager::sendJson(['success' => true, 'historyId' => $recordId, 'revaccinated' => $isExpiredRevaccination]);
}

CacheManager::sendJson(['error' => 'Method not allowed'], 405);
