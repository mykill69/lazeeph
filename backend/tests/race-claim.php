<?php

/**
 * Child process for RaceTest: boots the app (test databases, from the inherited environment), waits for the shared
 * start time, then tries to take the job. Prints "won" or the refusal code.
 * Usage: php tests/race-claim.php <order id> <rider id> <start unix time as float>
 */

[$_, $orderId, $riderId, $start] = $argv;
require __DIR__.'/../vendor/autoload.php';
$app = require __DIR__.'/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
config(['trike.face.enabled' => false]);

$order = App\Models\FoodOrder::locate((int) $orderId);
$rider = App\Models\Rider::findOrFail((int) $riderId);
while (microtime(true) < (float) $start) usleep(200);
try {
    app(App\Services\FoodService::class)->claim($order, $rider);
    echo 'won';
} catch (App\Exceptions\DomainException $e) {
    echo $e->errorCode ?? 'refused';
}
