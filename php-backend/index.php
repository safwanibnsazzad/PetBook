<?php
declare(strict_types=1);

require_once __DIR__ . '/config/session.php';
require_once __DIR__ . '/config/cache.php';

CacheManager::startOutputCompression();
$session = SessionManager::boot();
$consent = SessionManager::getConsent();

header('Cache-Control: private, no-cache');
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <title>Vaccination - AniMed+</title>
    <script>
      (function () {
        try {
          var d = Object.getOwnPropertyDescriptor(window, 'fetch');
          if (d && d.get && !d.set && d.configurable) {
            Object.defineProperty(window, 'fetch', {
              configurable: true,
              enumerable: d.enumerable !== false,
              get: d.get,
              set: function () {}
            });
          }
          window.addEventListener('error', function (ev) {
            if (ev && ev.filename && ev.filename.indexOf('chrome-extension://') === 0) {
              ev.preventDefault();
              ev.stopImmediatePropagation();
            }
          }, true);
        } catch (e) {}
      })();
    </script>
    <link rel="preconnect" href="https://cdnjs.cloudflare.com" crossorigin>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.2/css/all.min.css" rel="stylesheet">
    <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800;900&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="assets/select2.min.css">
    <link rel="stylesheet" href="assets/style.css">
</head>
<body>
    <script>
      window.__ANIMED_CONFIG__ = {
        mode: 'php',
        endpoints: {
          bootstrap: 'api/bootstrap.php',
          directory: 'api/directory.php',
          pets: 'api/pets.php',
          vaccines: 'api/vaccines.php',
          appointments: 'api/appointments.php',
          owner: 'api/owner.php'
        },
        csrfToken: <?php echo json_encode($session['csrf_token'] ?? ''); ?>,
        consent: <?php echo json_encode($consent); ?>
      };
    </script>
    <?php include __DIR__ . '/partials/app_shell.php'; ?>
    <script src="assets/app.js" defer></script>
</body>
</html>
