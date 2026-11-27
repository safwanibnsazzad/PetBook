<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';

/**
 * Cookie & Database-Backed Session Manager
 */
final class SessionManager
{
    public const SESSION_COOKIE = 'animed_sid';
    public const CONSENT_COOKIE = 'animed_consent';
    private const SESSION_TTL_SECONDS = 2592000; // 30 days

    public static function boot(): array
    {
        $pdo = Database::getConnection();
        $headerSid = trim((string)($_SERVER['HTTP_X_ANIMED_SESSION'] ?? $_GET['sid'] ?? ''));
        $cookieSid = trim((string)($_COOKIE[self::SESSION_COOKIE] ?? ''));
        $sid = $headerSid !== '' ? $headerSid : $cookieSid;
        $loggedOut = !empty($_COOKIE['animed_logged_out']) || (($_SERVER['HTTP_X_ANIMED_LOGGED_OUT'] ?? '') === '1');

        if ($loggedOut && $headerSid === '') {
            return ['authenticated' => false, 'owner_id' => ''];
        }

        if ($sid !== '') {
            $stmt = $pdo->prepare(
                'SELECT s.session_id, s.owner_id, s.csrf_token, o.name, o.email, o.phone, o.location, o.avatar, o.cookie_consent, o.cache_consent
                 FROM user_sessions s
                 JOIN owners o ON o.id = s.owner_id
                 WHERE s.session_id = :sid AND s.expires_at > UTC_TIMESTAMP()
                 LIMIT 1'
            );
            $stmt->execute([':sid' => $sid]);
            $row = $stmt->fetch();
            if ($row) {
                $nextExp = gmdate('Y-m-d H:i:s', time() + self::SESSION_TTL_SECONDS);
                $upd = $pdo->prepare('UPDATE user_sessions SET expires_at = :exp WHERE session_id = :sid');
                $upd->execute([':exp' => $nextExp, ':sid' => $row['session_id']]);
                self::setCookie(self::SESSION_COOKIE, (string)$row['session_id'], self::SESSION_TTL_SECONDS, true);
                $row['authenticated'] = true;
                return $row;
            }
        }

        // Always start unauthenticated on initial visit without an active session
        return ['authenticated' => false, 'owner_id' => ''];
    }

    public static function createSession(string $ownerId): array
    {
        $pdo = Database::getConnection();
        $sid = bin2hex(random_bytes(32));
        $csrf = bin2hex(random_bytes(24));
        $expiresAt = gmdate('Y-m-d H:i:s', time() + self::SESSION_TTL_SECONDS);

        $stmt = $pdo->prepare(
            'INSERT INTO user_sessions (session_id, owner_id, csrf_token, ip_address, user_agent, expires_at)
             VALUES (:sid, :owner_id, :csrf, :ip, :ua, :exp)'
        );
        $stmt->execute([
            ':sid'      => $sid,
            ':owner_id' => $ownerId,
            ':csrf'     => $csrf,
            ':ip'       => $_SERVER['REMOTE_ADDR'] ?? null,
            ':ua'       => substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 250),
            ':exp'      => $expiresAt,
        ]);

        self::setCookie('animed_logged_out', '', -3600, true);
        self::setCookie(self::SESSION_COOKIE, $sid, self::SESSION_TTL_SECONDS, true);

        $ownerStmt = $pdo->prepare('SELECT id AS owner_id, name, email, phone, location, avatar, cookie_consent, cache_consent FROM owners WHERE id = :id LIMIT 1');
        $ownerStmt->execute([':id' => $ownerId]);
        $owner = $ownerStmt->fetch() ?: [];
        $owner['session_id'] = $sid;
        $owner['csrf_token'] = $csrf;
        $owner['authenticated'] = true;
        return $owner;
    }

    public static function destroySession(): void
    {
        $sid = trim((string)($_SERVER['HTTP_X_ANIMED_SESSION'] ?? $_COOKIE[self::SESSION_COOKIE] ?? ''));
        if ($sid !== '') {
            $pdo = Database::getConnection();
            $stmt = $pdo->prepare('DELETE FROM user_sessions WHERE session_id = :sid');
            $stmt->execute([':sid' => $sid]);
        }
        self::setCookie(self::SESSION_COOKIE, '', -3600, true);
        self::setCookie('animed_logged_out', '1', 86400 * 30, true);
    }

    public static function getConsent(): array
    {
        $raw = $_COOKIE[self::CONSENT_COOKIE] ?? '';
        if ($raw !== '') {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) {
                return [
                    'decided'     => true,
                    'necessary'   => true,
                    'preferences' => !empty($decoded['preferences']),
                    'cache'       => !empty($decoded['cache']),
                    'acceptedAt'  => $decoded['acceptedAt'] ?? null,
                ];
            }
        }
        return [
            'decided'     => false,
            'necessary'   => true,
            'preferences' => false,
            'cache'       => false,
            'acceptedAt'  => null,
        ];
    }

    public static function saveConsent(string $ownerId, bool $preferences, bool $cache): array
    {
        $payload = [
            'necessary'   => true,
            'preferences' => $preferences,
            'cache'       => $cache,
            'acceptedAt'  => gmdate('c'),
        ];
        self::setCookie(self::CONSENT_COOKIE, json_encode($payload, JSON_UNESCAPED_SLASHES), 31536000, false);

        $pdo = Database::getConnection();
        $stmt = $pdo->prepare('UPDATE owners SET cookie_consent = :cc, cache_consent = :cac WHERE id = :id');
        $stmt->execute([
            ':cc'  => $preferences ? 1 : 0,
            ':cac' => $cache ? 1 : 0,
            ':id'  => $ownerId,
        ]);

        return array_merge(['decided' => true], $payload);
    }

    public static function setCookie(string $name, string $value, int $ttlSeconds, bool $httpOnly): void
    {
        $isSecure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || (($_SERVER['SERVER_PORT'] ?? '') === '443')
            || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');

        setcookie($name, $value, [
            'expires'  => $ttlSeconds > 0 ? time() + $ttlSeconds : time() + $ttlSeconds,
            'path'     => '/',
            'secure'   => $isSecure,
            'httponly' => $httpOnly,
            'samesite' => $isSecure ? 'None' : 'Lax',
        ]);
    }
}
