<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';

/**
 * Multi-tier Response Cache (APCu -> MySQL api_cache) + ETag + Gzip
 */
final class CacheManager
{
    private const DEFAULT_TTL = 120; // 2 minutes for dynamic datasets

    public static function startOutputCompression(): void
    {
        if (!headers_sent() && extension_loaded('zlib') && !ini_get('zlib.output_compression')) {
            ob_start('ob_gzhandler');
        }
    }

    public static function get(string $key): ?array
    {
        if (function_exists('apcu_fetch')) {
            $ok = false;
            $val = apcu_fetch('animed_' . $key, $ok);
            if ($ok && is_array($val)) {
                return $val;
            }
        }

        $pdo = Database::getConnection();
        $stmt = $pdo->prepare('SELECT cache_value, etag FROM api_cache WHERE cache_key = :k AND expires_at > UTC_TIMESTAMP() LIMIT 1');
        $stmt->execute([':k' => $key]);
        $row = $stmt->fetch();
        if (!$row) {
            return null;
        }
        $data = ['json' => $row['cache_value'], 'etag' => $row['etag']];
        if (function_exists('apcu_store')) {
            apcu_store('animed_' . $key, $data, self::DEFAULT_TTL);
        }
        return $data;
    }

    public static function set(string $key, array $payload, int $ttl = self::DEFAULT_TTL): array
    {
        $json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $etag = '"' . sha1($json) . '"';
        $expiresAt = gmdate('Y-m-d H:i:s', time() + $ttl);

        $pdo = Database::getConnection();
        $stmt = $pdo->prepare(
            'INSERT INTO api_cache (cache_key, cache_value, etag, expires_at)
             VALUES (:k, :v, :e, :exp)
             ON DUPLICATE KEY UPDATE cache_value = VALUES(cache_value), etag = VALUES(etag), expires_at = VALUES(expires_at)'
        );
        $stmt->execute([
            ':k'   => $key,
            ':v'   => $json,
            ':e'   => $etag,
            ':exp' => $expiresAt,
        ]);

        $entry = ['json' => $json, 'etag' => $etag];
        if (function_exists('apcu_store')) {
            apcu_store('animed_' . $key, $entry, $ttl);
        }
        return $entry;
    }

    public static function invalidatePrefix(string $prefix): void
    {
        if (function_exists('apcu_clear_cache')) {
            apcu_clear_cache();
        }
        $pdo = Database::getConnection();
        $stmt = $pdo->prepare('DELETE FROM api_cache WHERE cache_key LIKE :p');
        $stmt->execute([':p' => $prefix . '%']);
    }

    public static function clearAll(): void
    {
        if (function_exists('apcu_clear_cache')) {
            apcu_clear_cache();
        }
        Database::getConnection()->exec('TRUNCATE TABLE api_cache');
    }

    public static function sendJsonCached(string $key, callable $producer, int $ttl = self::DEFAULT_TTL, int $browserMaxAge = 30): void
    {
        self::startOutputCompression();
        header('Content-Type: application/json; charset=utf-8');
        header('Vary: Accept-Encoding, Cookie, X-Animed-Session, X-Animed-Logged-Out');
        if ($browserMaxAge > 0) {
            header("Cache-Control: private, max-age={$browserMaxAge}, stale-while-revalidate=60");
        } else {
            header('Cache-Control: private, no-cache');
        }

        $cached = self::get($key);
        if ($cached === null) {
            $payload = $producer();
            $cached = self::set($key, $payload, $ttl);
        }

        header('ETag: ' . $cached['etag']);
        $ifNoneMatch = $_SERVER['HTTP_IF_NONE_MATCH'] ?? '';
        if ($ifNoneMatch === $cached['etag']) {
            http_response_code(304);
            exit;
        }

        echo $cached['json'];
        exit;
    }

    public static function sendJson(array $payload, int $statusCode = 200): void
    {
        self::startOutputCompression();
        http_response_code($statusCode);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }
}
