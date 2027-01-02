<?php

use App\Http\Controllers\Api\Admin;
use App\Http\Controllers\Api\AdController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\BillingController;
use App\Http\Controllers\Api\DriverFoodController;
use App\Http\Controllers\Api\FoodController;
use App\Http\Controllers\Api\MerchantController;
use App\Http\Controllers\Api\OrderChatController;
use App\Http\Controllers\Api\PabakalListController;
use App\Http\Controllers\Api\RiderController;
use App\Http\Controllers\Api\FaceCheckController;
use App\Http\Controllers\Api\DriverApplicationController;
use App\Http\Controllers\Api\DriverController;
use App\Http\Controllers\Api\PassengerController;
use App\Http\Controllers\Api\PublicController;
use App\Http\Controllers\Api\PushController;
use App\Http\Controllers\Api\SosController;
use App\Http\Controllers\Api\TripInteractionController as Trip;
use App\Http\Controllers\Api\Ilista;
use Illuminate\Support\Facades\Route;

/*
| LazeePH API v1. See docs/api-documentation.md.
| All business rules are enforced here, never only in the apps.
*/
Route::prefix('v1')->group(function () {

    // ---------- Public ----------
    Route::middleware('throttle:public')->group(function () {
        Route::get('health', [PublicController::class, 'health']);
        Route::get('push/key', [PushController::class, 'key']);
        Route::get('cities', [PublicController::class, 'cities']);
        Route::get('config', [PublicController::class, 'config']);
        Route::get('verify/{token}', [PublicController::class, 'verifyDriver']);
        Route::get('media/driver/{token}', [PublicController::class, 'driverPhoto']);
        Route::get('geo/search', [PublicController::class, 'geocode'])->middleware('throttle:geo');
        Route::get('geo/reverse', [PublicController::class, 'reverse'])->middleware('throttle:geo');
        Route::get('geo/route', [PublicController::class, 'route'])->middleware('throttle:geo');
        Route::post('driver-applications', [DriverApplicationController::class, 'store'])->middleware('throttle:apply');
        Route::post('driver-applications/status', [DriverApplicationController::class, 'status']);
        Route::get('ads', [AdController::class, 'index']);
    });
    Route::post('ads/{ad}/event', [AdController::class, 'event'])->middleware('throttle:ads');
    Route::get('media/{file}', [AdController::class, 'media'])->middleware('throttle:media');

    Route::post('auth/otp/request', [AuthController::class, 'requestOtp'])->middleware('throttle:otp');
    Route::post('auth/otp/verify', [AuthController::class, 'verifyOtp'])->middleware('throttle:otp-verify');
    Route::post('auth/quick', [\App\Http\Controllers\Api\QuickLoginController::class, 'login'])->middleware('throttle:otp-verify');
    Route::post('auth/{provider}', [AuthController::class, 'social'])->whereIn('provider', ['google', 'apple', 'facebook'])->middleware('throttle:otp-verify');
    // The confirm-your-email link (signed, 24 hours). Opened in a browser from the email.
    Route::get('email/verify/{user}/{hash}', [\App\Http\Controllers\Api\EmailVerificationController::class, 'verify'])
        ->name('email.verify')->whereNumber('user')->middleware(['signed:relative', 'throttle:30,1']);
    Route::post('auth/staff/login', [AuthController::class, 'staffLogin'])->middleware('throttle:login');
    Route::post('auth/staff/two-factor', [AuthController::class, 'staffTwoFactor'])->middleware('throttle:login');

    // ---------- Any signed-in user ----------
    Route::middleware(['auth:sanctum', 'role:passenger,driver,merchant,rider,staff'])->group(function () {
        Route::get('me', [AuthController::class, 'me']);
        Route::patch('me', [AuthController::class, 'updateProfile']);
        // My profile picture (encrypted; only I can load it).
        Route::get('me/avatar', [\App\Http\Controllers\Api\AvatarController::class, 'show'])->middleware('throttle:60,1');
        Route::post('me/avatar', [\App\Http\Controllers\Api\AvatarController::class, 'store'])->middleware('throttle:booking');
        Route::delete('me/avatar', [\App\Http\Controllers\Api\AvatarController::class, 'destroy'])->middleware('throttle:booking');
        Route::post('auth/logout', [AuthController::class, 'logout']);
        Route::get('realtime/ticket', [AuthController::class, 'realtimeTicket'])->middleware('throttle:60,1');
        Route::post('auth/quick/enable', [\App\Http\Controllers\Api\QuickLoginController::class, 'enable'])->middleware('throttle:otp-verify');
        Route::delete('auth/quick', [\App\Http\Controllers\Api\QuickLoginController::class, 'disable']);
        Route::post('devices', [AuthController::class, 'registerDevice'])->middleware('throttle:booking');
        Route::delete('devices', [AuthController::class, 'unregisterDevice']);
        // Delete my account (App Store and Google Play require it in the app).
        Route::delete('me', [AuthController::class, 'deleteAccount'])->middleware('throttle:otp-verify');
        Route::get('notifications', [Trip::class, 'notifications']);
        Route::post('notifications/read', [Trip::class, 'readNotifications']);
        Route::post('push/subscriptions', [PushController::class, 'subscribe'])->middleware('throttle:booking');
        Route::delete('push/subscriptions', [PushController::class, 'unsubscribe']);
        Route::post('push/test', [PushController::class, 'test'])->middleware('throttle:booking');
    });

    // ---------- Booking participants (passenger or driver) ----------
    Route::middleware(['auth:sanctum', 'role:passenger,driver', 'app:passenger,partner'])->group(function () {
        Route::get('bookings/{booking}/messages', [Trip::class, 'messages']);
        Route::post('bookings/{booking}/messages', [Trip::class, 'sendMessage'])->middleware('throttle:booking');
        Route::post('bookings/{booking}/rating', [Trip::class, 'rate']);
        Route::post('safety-reports', [Trip::class, 'report'])->middleware('throttle:reports');
    });

    // ---------- Passenger ----------
    Route::middleware(['auth:sanctum', 'role:passenger'])->post('me/register', [AuthController::class, 'register'])->middleware('throttle:booking');
    Route::middleware(['auth:sanctum', 'role:passenger'])->post('me/{provider}', [AuthController::class, 'linkSocial'])->whereIn('provider', ['google', 'apple', 'facebook'])->middleware('throttle:otp-verify');
    Route::middleware(['auth:sanctum', 'role:passenger'])->post('me/email/verify', [\App\Http\Controllers\Api\EmailVerificationController::class, 'send'])->middleware('throttle:otp-verify');

    Route::middleware(['auth:sanctum', 'role:passenger', 'app:passenger'])->prefix('passenger')->group(function () {
        // E-wallet: built but hidden from passengers (trike.wallet.passengers_visible) and not live yet.
        Route::get('wallet', [\App\Http\Controllers\Api\WalletController::class, 'passenger']);
        Route::post('wallet/cash-in', [\App\Http\Controllers\Api\WalletController::class, 'passengerCashIn'])->middleware('throttle:booking');
        // Inbox: personal updates, deals near you, city news
        Route::get('inbox', [\App\Http\Controllers\Api\InboxController::class, 'index']);
        Route::get('inbox/unread', [\App\Http\Controllers\Api\InboxController::class, 'unread']);
        Route::post('inbox/read', [\App\Http\Controllers\Api\InboxController::class, 'read']);
        Route::get('drivers/nearby', [PassengerController::class, 'nearby']);
        Route::post('estimate', [PassengerController::class, 'estimate']);
        Route::get('bookings/active', [PassengerController::class, 'active']);
        Route::get('bookings', [PassengerController::class, 'history']);
        Route::post('bookings', [PassengerController::class, 'store'])->middleware('throttle:booking');
        Route::get('bookings/{booking}', [PassengerController::class, 'show']);
        Route::post('bookings/{booking}/cancel', [PassengerController::class, 'cancel']);
        Route::post('bookings/{booking}/pickup-fee', [PassengerController::class, 'pickupFee'])->middleware('throttle:booking');
        Route::post('bookings/{booking}/location', [PassengerController::class, 'location'])->middleware('throttle:location');

        // Share my ride: trusted contacts (registered users who accept) follow the trips the passenger picks.
        Route::get('trusted-contacts', [\App\Http\Controllers\Api\TrustedContactController::class, 'index']);
        Route::post('trusted-contacts', [\App\Http\Controllers\Api\TrustedContactController::class, 'store'])->middleware('throttle:contacts');
        Route::patch('trusted-contacts/settings', [\App\Http\Controllers\Api\TrustedContactController::class, 'settings']);
        Route::post('trusted-contacts/{contact}/respond', [\App\Http\Controllers\Api\TrustedContactController::class, 'respond']);
        Route::delete('trusted-contacts/{contact}', [\App\Http\Controllers\Api\TrustedContactController::class, 'destroy']);
        Route::post('bookings/{booking}/share', [\App\Http\Controllers\Api\TrustedContactController::class, 'share'])->middleware('throttle:booking');
        Route::get('shared-trips', [\App\Http\Controllers\Api\TrustedContactController::class, 'shared']);
        Route::get('shared-trips/{booking}', [\App\Http\Controllers\Api\TrustedContactController::class, 'follow']);

        // Kaon (food delivery)
        Route::prefix('food')->group(function () {
            Route::get('merchants', [FoodController::class, 'merchants']);
            Route::get('merchants/{merchant}', [FoodController::class, 'merchant']);
            Route::post('quote', [FoodController::class, 'quote'])->middleware('throttle:booking');
            Route::get('orders/active', [FoodController::class, 'active']);
            Route::get('orders', [FoodController::class, 'history']);
            Route::post('orders', [FoodController::class, 'store'])->middleware('throttle:booking');
            Route::get('orders/{order}', [FoodController::class, 'show']);
            Route::post('orders/{order}/cancel', [FoodController::class, 'cancel']);
            Route::post('orders/{order}/rating', [FoodController::class, 'rate']);
            Route::post('pabakal/quote', [FoodController::class, 'pabakalQuote'])->middleware('throttle:booking');
            Route::post('pabakal', [FoodController::class, 'storePabakal'])->middleware('throttle:booking');
            Route::get('pabakal/riders', [FoodController::class, 'pabakalRiders']);
            Route::get('orders/{order}/messages', [OrderChatController::class, 'index']);
            Route::post('orders/{order}/messages', [OrderChatController::class, 'store'])->middleware('throttle:booking');
            Route::get('orders/{order}/receipt', [OrderChatController::class, 'receipt']);
            Route::get('orders/{order}/pickup-photo', [OrderChatController::class, 'pickupPhoto']);
            // Pabakal shopping list: the customer and the rider edit it one at a time.
            Route::post('orders/{order}/list/lock', [PabakalListController::class, 'lock'])->middleware('throttle:booking');
            Route::delete('orders/{order}/list/lock', [PabakalListController::class, 'unlock']);
            Route::put('orders/{order}/list', [PabakalListController::class, 'save'])->middleware('throttle:booking');
            Route::post('orders/{order}/stores/{key}', [PabakalListController::class, 'store'])->where('key', 's[0-9a-f]{1,8}')->middleware('throttle:booking');
            Route::get('orders/{order}/prescription', [OrderChatController::class, 'prescription']);
            Route::post('orders/{order}/received', [FoodController::class, 'confirmReceived']);
            Route::post('orders/{order}/budget', [FoodController::class, 'raiseBudget'])->middleware('throttle:booking');
            // Padala (parcels) and pharmacy prescriptions
            Route::post('padala/quote', [FoodController::class, 'padalaQuote'])->middleware('throttle:promo');
            Route::post('padala', [FoodController::class, 'storePadala'])->middleware('throttle:booking');
            Route::post('prescriptions', [FoodController::class, 'uploadPrescription'])->middleware('throttle:booking');
            // Promos: checking codes is throttled so they can't be guessed by brute force.
            Route::post('promos/check', [FoodController::class, 'checkPromo'])->middleware('throttle:promo');
            Route::post('promos/auto', [FoodController::class, 'autoPromo'])->middleware('throttle:promo-auto');
            Route::post('promos/available', [FoodController::class, 'availablePromos'])->middleware('throttle:promo-auto');
            Route::get('vouchers', [FoodController::class, 'vouchers']);
        });

        Route::middleware('throttle:sos')->group(function () {
            Route::post('sos', [SosController::class, 'store']);
            Route::get('sos/{sos}', [SosController::class, 'show']);
            Route::post('sos/{sos}/location', [SosController::class, 'location']);
            Route::post('sos/{sos}/cancel', [SosController::class, 'cancel']);
        });

        // iLista: the personal organizer. Every record is looked up with the user's own id (someone else's is a 404).
        Route::prefix('ilista')->middleware('throttle:ilista')->group(function () {
            Route::get('home', [Ilista\TaskController::class, 'home']);
            Route::get('calendar', [Ilista\TaskController::class, 'calendar']);
            Route::get('prefs', [Ilista\TaskController::class, 'prefsShow']);
            Route::put('prefs', [Ilista\TaskController::class, 'prefsUpdate']);
            Route::get('tasks', [Ilista\TaskController::class, 'index']);
            Route::post('tasks', [Ilista\TaskController::class, 'store']);
            Route::get('tasks/{id}', [Ilista\TaskController::class, 'show'])->whereNumber('id');
            Route::put('tasks/{id}', [Ilista\TaskController::class, 'update'])->whereNumber('id');
            Route::delete('tasks/{id}', [Ilista\TaskController::class, 'destroy'])->whereNumber('id');
            Route::post('tasks/{id}/done', [Ilista\TaskController::class, 'done'])->whereNumber('id');
            Route::post('tasks/{id}/snooze', [Ilista\TaskController::class, 'snooze'])->whereNumber('id');
            Route::post('tasks/{id}/steps', [Ilista\TaskController::class, 'steps'])->whereNumber('id');

            Route::get('lists', [Ilista\ListController::class, 'index']);
            Route::post('lists', [Ilista\ListController::class, 'store']);
            Route::get('lists/for-pabakal', [Ilista\ListController::class, 'forPabakal']);
            Route::get('lists/{id}', [Ilista\ListController::class, 'show'])->whereNumber('id');
            Route::put('lists/{id}', [Ilista\ListController::class, 'update'])->whereNumber('id');
            Route::delete('lists/{id}', [Ilista\ListController::class, 'destroy'])->whereNumber('id');
            Route::post('lists/{id}/duplicate', [Ilista\ListController::class, 'duplicate'])->whereNumber('id');
            Route::post('lists/{id}/clear-done', [Ilista\ListController::class, 'clearDone'])->whereNumber('id');
            Route::post('lists/{id}/items', [Ilista\ListController::class, 'addItems'])->whereNumber('id');
            Route::put('lists/{id}/items/{item}', [Ilista\ListController::class, 'updateItem'])->whereNumber(['id', 'item']);
            Route::delete('lists/{id}/items/{item}', [Ilista\ListController::class, 'deleteItem'])->whereNumber(['id', 'item']);
            Route::post('lists/{id}/reorder', [Ilista\ListController::class, 'reorder'])->whereNumber('id');
            Route::post('lists/{id}/snooze', [Ilista\ListController::class, 'snooze'])->whereNumber('id');
            Route::post('lists/{id}/used', [Ilista\ListController::class, 'used'])->whereNumber('id');

            Route::get('notes', [Ilista\NoteController::class, 'index']);
            Route::post('notes', [Ilista\NoteController::class, 'store']);
            Route::put('notes/{id}', [Ilista\NoteController::class, 'update'])->whereNumber('id');
            Route::delete('notes/{id}', [Ilista\NoteController::class, 'destroy'])->whereNumber('id');

            Route::get('money', [Ilista\MoneyController::class, 'index']);
            Route::post('money', [Ilista\MoneyController::class, 'store']);
            Route::put('money/{id}', [Ilista\MoneyController::class, 'update'])->whereNumber('id');
            Route::delete('money/{id}', [Ilista\MoneyController::class, 'destroy'])->whereNumber('id');
            Route::put('budgets', [Ilista\MoneyController::class, 'saveBudget']);
            Route::delete('budgets/{id}', [Ilista\MoneyController::class, 'deleteBudget'])->whereNumber('id');
            Route::get('goals', [Ilista\MoneyController::class, 'goals']);
            Route::post('goals', [Ilista\MoneyController::class, 'storeGoal']);
            Route::put('goals/{id}', [Ilista\MoneyController::class, 'updateGoal'])->whereNumber('id');
            Route::delete('goals/{id}', [Ilista\MoneyController::class, 'deleteGoal'])->whereNumber('id');
            Route::post('goals/{id}/moves', [Ilista\MoneyController::class, 'move'])->whereNumber('id');

            Route::get('ai', [Ilista\AiController::class, 'status']);
            Route::post('ai', [Ilista\AiController::class, 'ask'])->middleware('throttle:ilista-ai');
        });
    });

    // ---------- Driver ----------
    Route::middleware(['auth:sanctum', 'role:driver', 'app:partner'])->prefix('driver')->group(function () {
        Route::get('me', [DriverController::class, 'me']);
        Route::post('availability', [DriverController::class, 'availability']);
        Route::post('location', [DriverController::class, 'location'])->middleware('throttle:location');
        Route::get('current', [DriverController::class, 'current']);
        Route::get('bookings', [DriverController::class, 'history']);
        Route::post('bookings/{booking}/{action}', [DriverController::class, 'act'])
            ->where('action', 'accept|reject|pickup-fee|arriving|arrived|start|complete|cancel|no-show')->middleware('throttle:courier-act');

        Route::get('deliveries', [DriverFoodController::class, 'index']);
        Route::get('deliveries/history', [DriverFoodController::class, 'history']);
        Route::post('deliveries/{order}/claim', [DriverFoodController::class, 'claim'])->middleware('throttle:booking');
        Route::get('deliveries/{order}/messages', [OrderChatController::class, 'index']);
        Route::post('deliveries/{order}/messages', [OrderChatController::class, 'store'])->middleware('throttle:booking');
        Route::post('deliveries/{order}/{action}', [DriverFoodController::class, 'act'])->where('action', 'pickup|deliver|release')->middleware('throttle:courier-act');
    });

    // ---------- Delivery rider (Pabakal and Kaon couriers) ----------
    Route::middleware(['auth:sanctum', 'role:rider', 'app:partner', 'rider.device'])->prefix('rider')->group(function () {
        Route::get('me', [RiderController::class, 'me']);
        Route::post('device/start', [FaceCheckController::class, 'startMove'])->middleware('throttle:booking');
        Route::post('apply', [RiderController::class, 'apply'])->middleware('throttle:booking');
        Route::post('face/start', [FaceCheckController::class, 'start'])->middleware('throttle:booking');
        Route::post('face/check', [FaceCheckController::class, 'check'])->middleware('throttle:booking');
        Route::post('availability', [RiderController::class, 'availability']);
        Route::post('vehicle', [RiderController::class, 'vehicle'])->middleware('throttle:booking');
        Route::post('location', [RiderController::class, 'location'])->middleware('throttle:location');
        Route::get('jobs', [RiderController::class, 'jobs']);
        Route::get('jobs/history', [RiderController::class, 'history']);
        Route::get('earnings', [BillingController::class, 'rider']);
        // E-wallet (prepared; cash-in answers "not available yet" until a payment provider is connected).
        Route::get('wallet', [\App\Http\Controllers\Api\WalletController::class, 'rider']);
        Route::post('wallet/cash-in', [\App\Http\Controllers\Api\WalletController::class, 'riderCashIn'])->middleware('throttle:booking');
        Route::post('jobs/{order}/claim', [RiderController::class, 'claim'])->middleware('throttle:booking');
        Route::get('jobs/{order}/messages', [OrderChatController::class, 'index']);
        Route::post('jobs/{order}/messages', [OrderChatController::class, 'store'])->middleware('throttle:booking');
        Route::get('jobs/{order}/receipt', [OrderChatController::class, 'receipt']);
        Route::get('jobs/{order}/pickup-photo', [OrderChatController::class, 'pickupPhoto']);
        Route::post('jobs/{order}/list/lock', [PabakalListController::class, 'lock'])->middleware('throttle:booking');
        Route::delete('jobs/{order}/list/lock', [PabakalListController::class, 'unlock']);
        Route::put('jobs/{order}/list', [PabakalListController::class, 'save'])->middleware('throttle:booking');
        Route::post('jobs/{order}/{action}', [RiderController::class, 'act'])->where('action', 'purchase|pickup|deliver|release')->middleware('throttle:courier-act');
    });

    // ---------- Store app (merchant) ----------
    Route::middleware(['auth:sanctum', 'role:merchant'])->prefix('merchant')->group(function () {
        Route::get('me', [MerchantController::class, 'me']);
        Route::patch('me', [MerchantController::class, 'update']);
        Route::post('cover', [MerchantController::class, 'cover']);
        Route::post('photos', [MerchantController::class, 'addPhoto']);
        Route::delete('photos/{photo}', [MerchantController::class, 'deletePhoto']);
        Route::get('orders', [MerchantController::class, 'orders']);
        Route::post('orders/{order}/{action}', [MerchantController::class, 'act'])->where('action', 'accept|reject|ready|cancel');
        Route::get('orders/{order}/prescription', [OrderChatController::class, 'prescription']);
        Route::get('billing', [BillingController::class, 'merchant']);
        Route::get('promos', [MerchantController::class, 'promos']);
        Route::post('promos', [MerchantController::class, 'storePromo']);
        Route::patch('promos/{promo}', [MerchantController::class, 'updatePromo']);
        Route::get('menu', [MerchantController::class, 'menu']);
        Route::post('menu/items', [MerchantController::class, 'storeItem']);
        Route::patch('menu/items/{item}', [MerchantController::class, 'updateItem']);
        Route::delete('menu/items/{item}', [MerchantController::class, 'deleteItem']);
        Route::post('menu/items/{item}/photo', [MerchantController::class, 'itemPhoto']);
        Route::post('menu/categories', [MerchantController::class, 'storeCategory']);
        Route::patch('menu/categories/{category}', [MerchantController::class, 'updateCategory']);
        Route::delete('menu/categories/{category}', [MerchantController::class, 'deleteCategory']);
    });

    // ---------- CTRAMO / city administration ----------
    Route::middleware(['auth:sanctum', 'role:staff', 'staff2fa'])->prefix('admin')->group(function () {
        // Two-step sign-in set-up (open even before it is turned on, so required roles can set it up).
        Route::get('me/two-factor', [Admin\TwoFactorController::class, 'show']);
        Route::post('me/two-factor/setup', [Admin\TwoFactorController::class, 'setup'])->middleware('throttle:otp-verify');
        Route::post('me/two-factor/confirm', [Admin\TwoFactorController::class, 'confirm'])->middleware('throttle:otp-verify');
        Route::post('me/two-factor/disable', [Admin\TwoFactorController::class, 'disable'])->middleware('throttle:otp-verify');
        Route::post('me/password', [Admin\TwoFactorController::class, 'password'])->middleware('throttle:otp-verify');
        Route::get('overview', [Admin\DashboardController::class, 'overview'])->middleware('perm:dashboard.view');
        // Pabakal and Padala prices and LazeePH's cut: on the dashboard for staff; only the super admin changes them.
        Route::get('delivery-pricing', [Admin\DeliveryPricingController::class, 'show'])->middleware('perm:dashboard.view');
        Route::put('delivery-pricing', [Admin\DeliveryPricingController::class, 'update'])->middleware(['perm:billing.rates', 'throttle:booking']);
        Route::get('platform', [Admin\PlatformController::class, 'overview'])->middleware('perm:platform.view');
        // Business advisor: unpaid bills to chase, and the local AI's review (super admin; the AI is slow, so few per minute).
        Route::get('advisor', [Admin\AdvisorController::class, 'show'])->middleware('perm:advisor.use');
        Route::post('advisor/analyse', [Admin\AdvisorController::class, 'analyse'])->middleware(['perm:advisor.use', 'throttle:6,1']);
        // LazeePH income per service (Sakay, Pabakal, Padala, Kaon, Ads) and every income record.
        Route::get('income', [Admin\IncomeController::class, 'overview'])->middleware('perm:platform.view');
        Route::get('income/records', [Admin\IncomeController::class, 'records'])->middleware('perm:platform.view');
        Route::get('live', [Admin\DashboardController::class, 'live'])->middleware('perm:live.view');

        Route::middleware('perm:applications.review')->group(function () {
            Route::get('applications', [Admin\ApplicationController::class, 'index']);
            Route::get('applications/{application}', [Admin\ApplicationController::class, 'show']);
            Route::get('applications/{application}/files/{key}', [Admin\ApplicationController::class, 'file']);
            Route::post('applications/{application}/approve', [Admin\ApplicationController::class, 'approve']);
            Route::post('applications/{application}/{decision}', [Admin\ApplicationController::class, 'decide'])
                ->where('decision', 'reject|request-documents');
        });

        Route::get('drivers', [Admin\DriverController::class, 'index'])->middleware('perm:drivers.view');
        Route::get('drivers/{driver}', [Admin\DriverController::class, 'show'])->middleware('perm:drivers.view');
        Route::post('drivers/{driver}/status', [Admin\DriverController::class, 'setStatus'])->middleware('perm:drivers.manage');
        Route::patch('drivers/{driver}', [Admin\DriverController::class, 'updateCredentials'])->middleware('perm:drivers.manage');

        Route::get('bookings', [Admin\BookingController::class, 'index'])->middleware('perm:bookings.view');
        Route::get('bookings/{booking}', [Admin\BookingController::class, 'show'])->middleware('perm:bookings.view');
        Route::post('bookings/{booking}/cancel', [Admin\BookingController::class, 'cancel'])->middleware('perm:bookings.manage');
        // Fake-booking protection: flagged and paused passengers, cleared or suspended by staff.
        Route::get('passenger-reviews', [Admin\PassengerReviewController::class, 'index'])->middleware('perm:bookings.view');
        Route::post('passenger-reviews/{user}', [Admin\PassengerReviewController::class, 'decide'])->middleware('perm:bookings.manage');

        Route::get('sos', [Admin\SosController::class, 'index'])->middleware('perm:sos.view');
        Route::get('sos/{sos}', [Admin\SosController::class, 'show'])->middleware('perm:sos.view');
        Route::middleware('perm:sos.manage')->group(function () {
            Route::post('sos/{sos}/status', [Admin\SosController::class, 'status']);
            Route::post('sos/{sos}/assign', [Admin\SosController::class, 'assign']);
            Route::post('sos/{sos}/notes', [Admin\SosController::class, 'note']);
        });

        Route::get('reports/{type}', [Admin\ReportController::class, 'show'])->middleware('perm:reports.view')
            ->where('type', 'drivers|bookings|sos|complaints');

        Route::get('team', [Admin\TeamController::class, 'index'])->middleware('perm:staff.view');
        Route::get('team/sos-actions', [Admin\TeamController::class, 'sosActions'])->middleware('perm:staff.view');
        Route::patch('team/{user}/deployment', [Admin\TeamController::class, 'deploy'])->middleware('perm:staff.deploy');
        Route::post('me/duty', [Admin\TeamController::class, 'duty']);

        Route::middleware('perm:users.manage')->group(function () {
            Route::get('users', [Admin\ManagementController::class, 'users']);
            Route::post('users', [Admin\ManagementController::class, 'storeUser']);
            Route::patch('users/{user}', [Admin\ManagementController::class, 'updateUser']);
        });
        Route::middleware('perm:city.settings')->group(function () {
            Route::get('cities', [Admin\ManagementController::class, 'cities']);
            Route::patch('cities/{city}', [Admin\ManagementController::class, 'updateCity']);
        });
        Route::post('cities', [Admin\ManagementController::class, 'storeCity'])->middleware('perm:cities.manage');

        Route::middleware('perm:ratings.moderate')->group(function () {
            Route::get('ratings', [Admin\ManagementController::class, 'ratings']);
            Route::patch('ratings/{rating}', [Admin\ManagementController::class, 'moderateRating']);
        });
        Route::get('safety-reports', [Admin\ManagementController::class, 'reports'])->middleware('perm:drivers.manage');
        Route::patch('safety-reports/{report}', [Admin\ManagementController::class, 'updateReport'])->middleware('perm:drivers.manage');
        Route::get('audit', [Admin\ManagementController::class, 'audit'])->middleware('perm:audit.view');

        // Business admin: Kaon and ads
        Route::get('commerce/overview', [Admin\CommerceController::class, 'overview'])->middleware('perm:commerce.manage');

        // News, safety notices and deals sent to passengers' Inboxes
        Route::middleware('perm:announcements.manage')->group(function () {
            Route::get('announcements', [Admin\AnnouncementController::class, 'index']);
            Route::post('announcements', [Admin\AnnouncementController::class, 'store'])->middleware('throttle:booking');
            Route::post('announcements/{announcement}/end', [Admin\AnnouncementController::class, 'end']);
        });
        Route::middleware('perm:commerce.manage')->group(function () {
            Route::get('merchants', [Admin\CommerceController::class, 'merchants']);
            Route::post('merchants', [Admin\CommerceController::class, 'storeMerchant']);
            Route::patch('merchants/{merchant}', [Admin\CommerceController::class, 'updateMerchant']);
            Route::get('food-orders', [Admin\CommerceController::class, 'orders']);
            Route::post('food-orders/{order}/cancel', [Admin\CommerceController::class, 'cancelOrder']);
            Route::post('food-orders/{order}/deliver', [Admin\CommerceController::class, 'deliverOrder']);
            Route::get('food-orders/{order}/receipt', [OrderChatController::class, 'receipt']);
            Route::get('food-orders/{order}/prescription', [OrderChatController::class, 'prescription']);
            Route::get('promos', [Admin\CommerceController::class, 'promos']);
            Route::post('promos/{promo}/suspend', [Admin\CommerceController::class, 'suspendPromo']);
        });
        // LazeePH's own promos (it pays the discount) and paying riders back: super admin only.
        // E-wallet: super admin and LazeePH staff. Confirming a top-up needs the payment's own reference.
        // Support LazeePH donations: totals for the super admin, LazeePH staff and partners; only the super admin records.
        Route::get('donations', [Admin\DonationController::class, 'index'])->middleware('perm:donations.view');
        Route::post('donations', [Admin\DonationController::class, 'store'])->middleware(['perm:donations.record', 'throttle:booking']);
        Route::post('donations/{donation}/void', [Admin\DonationController::class, 'void'])->middleware(['perm:donations.record', 'throttle:booking']);
        Route::get('wallet/transactions', [Admin\WalletAdminController::class, 'index'])->middleware('perm:wallet.view');
        Route::post('wallet/transactions/{transaction}/decide', [Admin\WalletAdminController::class, 'decide'])->middleware(['perm:wallet.confirm', 'throttle:booking']);
        Route::middleware('perm:promos.platform')->group(function () {
            Route::get('platform-promos', [Admin\PlatformPromoController::class, 'index']);
            Route::post('platform-promos', [Admin\PlatformPromoController::class, 'store'])->middleware('throttle:booking');
            Route::patch('platform-promos/{promo}', [Admin\PlatformPromoController::class, 'update'])->middleware('throttle:booking');
            Route::get('promo-payouts', [Admin\PlatformPromoController::class, 'payouts']);
            Route::post('promo-payouts/{payout}/paid', [Admin\PlatformPromoController::class, 'markPaid'])->middleware('throttle:booking');
        });
        // Riders: LazeePH staff review applications (face check, documents), approve, suspend and spot-check.
        Route::middleware('perm:riders.manage')->group(function () {
            Route::get('riders', [Admin\RiderAdminController::class, 'index']);
            Route::get('riders/{rider}/files/{key}', [Admin\RiderAdminController::class, 'file'])->where('key', 'id|selfie|or|cr');
            Route::post('riders/{rider}/decide', [Admin\RiderAdminController::class, 'decide'])->middleware('perm:riders.approve');
        });
        // LazeePH fees: staff see every bill, mark them paid and (super admin) set the rates.
        Route::middleware('perm:billing.manage')->prefix('billing')->group(function () {
            Route::get('summary', [BillingController::class, 'summary']);
            Route::get('statements', [BillingController::class, 'statements']);
            Route::get('statements/{statement}', [BillingController::class, 'statement']);
            Route::post('statements/{statement}/settle', [BillingController::class, 'settle'])->middleware('throttle:booking');
            Route::get('rates', [BillingController::class, 'showRates']);
            Route::put('rates', [BillingController::class, 'updateRates'])->middleware('perm:billing.rates');
            Route::get('rate-changes', [BillingController::class, 'rateChanges']);
            Route::post('rate-changes', [BillingController::class, 'scheduleRates'])->middleware(['perm:billing.rates', 'throttle:booking']);
            Route::post('rate-changes/{change}/cancel', [BillingController::class, 'cancelRateChange'])->middleware(['perm:billing.rates', 'throttle:booking']);
        });
        // Delivery income per rider (delivery.analytics); scoped to the city in the controller.
        Route::prefix('delivery')->group(function () {
            Route::get('summary', [Admin\DeliveryAnalyticsController::class, 'summary']);
            Route::get('riders', [Admin\DeliveryAnalyticsController::class, 'riders']);
            Route::get('riders/{rider}', [Admin\DeliveryAnalyticsController::class, 'transactions']);
        });
        Route::middleware('perm:ads.manage')->group(function () {
            Route::get('ads', [Admin\CommerceController::class, 'ads']);
            Route::post('ads', [Admin\CommerceController::class, 'storeAd']);
            Route::post('ads/{ad}', [Admin\CommerceController::class, 'updateAd']);
            Route::delete('ads/{ad}', [Admin\CommerceController::class, 'deleteAd']);
            Route::get('ads-quote', [Admin\CommerceController::class, 'quoteAd']);
            Route::post('ads/{ad}/review', [Admin\CommerceController::class, 'reviewAd'])->middleware('perm:ads.approve');
            Route::put('ad-rates', [Admin\CommerceController::class, 'saveRates'])->middleware('perm:ads.rates');
        });
    });
});
