<?php

use Illuminate\Support\Facades\Route;

/*
| The React web client (passenger, driver, admin, verification) is built into public/app.
| Every non-API path returns its index.html; the client router takes over.
*/
// The service worker (push notifications) must be served from the app root so its scope covers /ride, /drive and /admin.
Route::get('/sw.js', function () {
    $built = public_path('app/sw.js');
    $file = file_exists($built) ? $built : base_path('../web/public/sw.js'); // dev: not built yet
    abort_unless(file_exists($file), 404);
    return response()->file($file, ['Content-Type' => 'application/javascript; charset=utf-8', 'Cache-Control' => 'no-cache']);
});

Route::get('/{any?}', function (?string $any = null) {
    $index = public_path('app/index.html');
    if (! file_exists($index)) {
        return response('Web client not built yet. Run: cd web && npm run build', 503);
    }
    // The boot skeleton in index.html is light by default; the driver, rider and admin apps are dark.
    $html = file_get_contents($index);
    if (preg_match('#^(drive|rider|admin)(/|$)#', (string) $any)) {
        $html = str_replace('class="boot-light"', 'class="boot-night"', $html);
    }
    return response($html, 200, ['Content-Type' => 'text/html; charset=UTF-8', 'Cache-Control' => 'no-cache']);
})->where('any', '^(?!api/).*$');
