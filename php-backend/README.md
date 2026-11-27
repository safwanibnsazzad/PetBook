# AniMed+ PHP & MySQL Deployment Guide

## Files Included
- `../database.sql` — Complete MySQL 8.0+ / MariaDB schema & seed data (`animed_plus` database).
- `.htaccess` — Apache Gzip/Brotli compression, 30-day static asset browser caching, and security headers.
- `config/database.php` — Persistent PDO MySQL singleton (`utf8mb4`, prepared statements).
- `config/session.php` — HttpOnly cookie session manager (`animed_sid`) & cookie/cache consent (`animed_consent`).
- `config/cache.php` — Two-tier cache (APCu + MySQL `api_cache` table) + `ETag` `304 Not Modified` + `ob_gzhandler` compression.
- `index.php` — Main entry point loading PHP session config, cache headers, styles, and bundled frontend.
- `partials/app_shell.php` — HTML shell markup preserving all original IDs and classes.
- `assets/style.css` — Preserved original CSS stylesheet.
- `assets/app.js` — Compiled, minified asynchronous frontend controller with SWR caching & PHP API routing.
- `api/bootstrap.php` — Fast initial async payload (`owner`, `pets`, `vaccines`, `manufacturers`, `vaccineHistory`, `appointments`).
- `api/directory.php` — Lazy-loaded paginated/searchable endpoint (`clinics`, `doctors`, `campaigns`).
- `api/pets.php` — Pet CRUD (`GET`, `POST`, `PUT`, `DELETE`).
- `api/vaccines.php` — Vaccine administration, dose tracking (`POST`), and vaccine card export (`GET ?card_pet_id=...`).
- `api/appointments.php` — Book appointments, submit reviews, join campaigns.
- `api/owner.php` — Owner profile update/delete, login/register/logout, cookie & cache consent, clear cache, and SQL export.

## Quick Setup (XAMPP / LAMP / cPanel)
1. Import `database.sql` into MySQL:
   ```bash
   mysql -u root -p < database.sql
   ```
2. Set environment variables (or edit defaults in `config/database.php`):
   - `DB_HOST=127.0.0.1`
   - `DB_PORT=3306`
   - `DB_NAME=animed_plus`
   - `DB_USER=root`
   - `DB_PASS=your_password`
3. Copy `php-backend/` (and optionally `../database.sql`) to your Apache/Nginx web root (e.g., `htdocs/animed`), then open `http://localhost/animed/`.
   *(Note: A complete live interactive version with identical API, cookies, caching, and async loading is already running via `server.ts` + SQLite on port 3000.)*
