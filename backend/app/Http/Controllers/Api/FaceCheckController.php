<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainException;
use App\Http\Controllers\Controller;
use App\Models\FaceCheck;
use App\Models\Rider;
use App\Services\Notifier;
use App\Support\Audit;
use App\Support\SecureFile;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;

/**
 * Live face check for a rider applicant. 1) start: the server picks a random order of head moves.
 * 2) check: the app sends the camera frames; the local face service (face-service/) checks they are live,
 * the same person, not a photo or screen, the same face as the licence photo and not on another account.
 * Frames are checked in memory and thrown away; only one encrypted selfie is kept for the reviewer.
 */
class FaceCheckController extends Controller
{
    private const MOVES = ['left', 'right'];   // "look up" was dropped: phones measure it too weakly to judge

    /** What the rider is told for each reason the service gives. */
    private const SAY = [
        'no_face' => 'We could not see your face. Hold the phone at eye level in good light.',
        'more_than_one_face' => 'Only you should be in the camera.',
        'face_too_far' => 'Move the phone closer: your face should fill the oval.',
        'too_dark' => 'It is too dark. Face a window or a light.',
        'too_blurry' => 'The picture is blurry. Hold the phone still and wipe the camera.',
        'look_straight' => 'Look straight at the camera at the start.',
        'move_left' => 'Turn your head further to your left when asked.',
        'move_right' => 'Turn your head further to your right when asked.',
        'missing_step' => 'Some moves were missed. Try again and follow each step.',
        'different_people' => 'The face changed during the check. Only you should do it.',
        'not_live' => 'This looks like a photo or a screen, not a live face. Use your own face in front of the camera.',
        'not_same_as_id' => 'Your face does not match the photo on your licence.',
        'id_no_face' => 'We could not find a face on your licence photo. Upload a clearer photo of your licence.',
        'id_missing' => 'Upload a photo of your licence first.',
        'face_on_another_account' => 'This face is already registered on another account.',
        'emulator' => 'Use a real phone for the face check.',
        'expired' => 'The check took too long. Start again.',
        'bad_image' => 'A picture could not be read. Try again.',
    ];

    public function start(Request $request)
    {
        $this->applicant($request);
        return $this->issue($request, 'rider_signup');
    }

    /** A new check with a random order of moves, within the daily tries limit. */
    private function issue(Request $request, string $purpose): array
    {
        // Data Privacy Act: no face is processed without the rider's consent to the notice they were shown.
        $request->validate(['consent' => 'accepted', 'consent_version' => 'required|string|max:20'],
            ['consent.accepted' => 'Agree to the privacy notice to do the face check.']);
        $limit = (int) config('trike.face.tries_per_day', 5);   // 0 = no limit (testing)
        $tries = FaceCheck::where('user_id', $request->user()->id)->where('created_at', '>', now()->subDay())->count();
        if ($limit > 0 && $tries >= $limit) {
            throw new DomainException('Too many tries today. Try again tomorrow, in good light.', 'face_tries', 429);
        }
        $moves = self::MOVES;
        shuffle($moves);   // a new random order every time: a recorded video can't follow it
        $check = FaceCheck::create(['user_id' => $request->user()->id, 'purpose' => $purpose, 'steps' => ['center', ...$moves],
            'consent_version' => $request->input('consent_version'), 'consented_at' => now(),
            'expires_at' => now()->addSeconds((int) config('trike.face.seconds', 120))]);
        return ['check' => ['id' => $check->id, 'steps' => $check->steps, 'expires_at' => $check->expires_at->toIso8601String()],
            'tries_left' => $limit > 0 ? $limit - $tries - 1 : null];
    }

    /** A verified rider on a new phone: a face check against their verified face moves the account to this phone. */
    public function startMove(Request $request)
    {
        $rider = Rider::where('user_id', $request->user()->id)->first();
        if (! $rider || $rider->status !== 'active' || $rider->face_status !== 'passed') throw new DomainException('Only a verified rider account can be moved.', 'not_verified', 409);
        if (! preg_match('/^[A-Za-z0-9-]{16,64}$/', (string) $request->header('X-Klik-Device'))) throw new DomainException('Use the LazeePH Partner app on your phone.', 'no_device', 422);
        if ($rider->deviceState($request) === 'ok') throw new DomainException('Your account already works on this phone.', 'device_ok', 409);
        return $this->issue($request, 'device_move');
    }

    public function check(Request $request, Notifier $notifier)
    {
        $move = FaceCheck::where('user_id', $request->user()->id)->whereKey($request->input('check_id'))->value('purpose') === 'device_move';
        $rider = $move ? Rider::with('user')->where('user_id', $request->user()->id)->firstOrFail() : $this->applicant($request);
        $d = $request->validate(['check_id' => 'required|integer', 'frames' => 'required|array|min:4|max:16',
            'frames.*' => 'required|image|mimes:jpg,jpeg,png,webp|max:3000', 'steps' => 'required|array', 'steps.*' => 'required|string|in:center,left,right',
            'device' => 'nullable|array', 'device.virtual' => 'nullable|boolean', 'device.model' => 'nullable|string|max:80', 'device.platform' => 'nullable|string|max:20']);
        $check = FaceCheck::where('user_id', $request->user()->id)->whereKey($d['check_id'])->where('status', 'issued')->first();
        if (! $check) throw new DomainException('Start the face check again.', 'face_check_gone', 409);
        if (count($d['steps']) !== count($d['frames'])) throw new DomainException('Start the face check again.', 'face_bad_request', 422);

        $fail = function (array $reasons) use ($check, $rider, $move) {
            $check->update(['status' => 'failed', 'reasons' => $reasons, 'completed_at' => now()]);
            if (! $move) $rider->update(['face_status' => 'failed']);
            Audit::log($move ? 'rider.device_move_failed' : 'rider.face_failed', $rider, ['reasons' => $reasons]);
            return response()->json(['passed' => false, 'reasons' => $reasons, 'messages' => array_values(array_unique(array_map(fn ($r) => self::SAY[$r] ?? 'Try again.', $reasons)))], 422);
        };
        // Claim the check first, so the same check can't be sent twice in parallel.
        if (! FaceCheck::whereKey($check->id)->where('status', 'issued')->update(['status' => 'checking', 'device' => $d['device'] ?? null])) {
            throw new DomainException('Start the face check again.', 'face_check_gone', 409);
        }
        if ($check->expires_at->isPast()) return $fail(['expired']);
        if (! empty($d['device']['virtual']) && ! config('trike.face.allow_emulator')) return $fail(['emulator']);
        // A new phone is checked against the rider's verified live face (same kind of picture), else the licence photo.
        $reference = $move && SecureFile::exists($rider->selfie_path) ? $rider->selfie_path : $rider->id_photo_path;
        if (! SecureFile::exists($reference)) return $fail(['id_missing']);

        // Other accounts' faces, to catch one person behind several accounts (or a removed rider coming back).
        $known = $move ? [] : FaceCheck::where('status', 'passed')->where('user_id', '!=', $request->user()->id)->whereNotNull('embedding')
            ->latest()->limit(5000)->get(['id', 'user_id', 'embedding'])
            ->map(fn ($k) => ['id' => $k->user_id, 'embedding' => $k->embedding])->values()->all();
        $frames = collect($d['frames'])->map(fn (UploadedFile $f, $i) => ['step' => $d['steps'][$i], 'image' => base64_encode((string) file_get_contents($f->getRealPath()))])->all();

        $res = \App\Services\FaceService::post('/check', [
            'steps' => $check->steps, 'frames' => $frames, 'known' => $known,
            'id_photo' => base64_encode(SecureFile::read($reference)),
        ], 40);
        if (! $res || ! $res->ok() || ! is_array($res->json())) {
            // Our side is down: not the rider's fault, so it doesn't count as a failed try.
            $check->delete();
            throw new DomainException('The face check is not available right now. Try again in a few minutes.', 'face_service_down', 503);
        }
        $r = $res->json();
        $check->update(['match_score' => $r['match'] ?? null, 'real_score' => $r['real'] ?? null]);
        if (empty($r['passed'])) return $fail($r['reasons'] ?? ['bad_image']);

        if ($move) {
            // Same person: this phone becomes the only one. Every other sign-in and its notifications end now.
            $check->update(['status' => 'passed', 'reasons' => [], 'completed_at' => now()]);
            $rider->update(['device_hash' => hash('sha256', (string) $request->header('X-Klik-Device')), 'device_bound_at' => now(), 'is_online' => false]);
            $user = $request->user();
            $user->tokens()->where('id', '!=', $user->currentAccessToken()?->id ?? 0)->delete();
            \App\Models\PushSubscription::where('user_id', $user->id)->delete();
            Audit::log('rider.device_moved', $rider, ['match' => $r['match'] ?? null]);
            return ['passed' => true, 'moved' => true];
        }

        // Passed: keep one encrypted selfie for the reviewer, and the encrypted face data for duplicate checks.
        $tmp = tempnam(sys_get_temp_dir(), 'face');
        file_put_contents($tmp, base64_decode((string) ($r['selfie'] ?? '')));
        $old = $rider->selfie_path;
        $selfie = SecureFile::put(new UploadedFile($tmp, 'selfie.jpg', 'image/jpeg', null, true), 'riders');
        @unlink($tmp);
        if ($old && $old !== $selfie) SecureFile::delete($old);
        $check->update(['status' => 'passed', 'reasons' => [], 'embedding' => $r['embedding'] ?? null, 'completed_at' => now()]);
        // A matching face with a valid licence and OR/CR is approved automatically after a short wait, like a real
        // review (Rider::approveDue). Staff can approve sooner or reject during the wait, and suspend later.
        // Only when the licence, OR and CR were read and checked by the machine (motorcycle / tricycle with document
        // reading on). Everyone else (bicycle with another ID, typed details) waits for staff to look.
        $auto = Rider::motorised((string) $rider->vehicle_type) && \App\Http\Controllers\Api\RiderController::readsDocuments() && $rider->documentProblem() === null;
        $at = now()->addSeconds(max(0, (int) config('trike.face.approve_after_seconds')));
        $rider->update(['face_status' => 'passed', 'face_score' => $r['match'] ?? null, 'face_checked_at' => now(), 'selfie_path' => $selfie, 'approve_at' => $auto ? $at : null]);
        Audit::log('rider.face_passed', $rider, ['match' => $r['match'] ?? null, 'real' => $r['real'] ?? null, 'auto_approve_at' => $auto ? $at->toIso8601String() : null]);
        $name = $rider->user?->name ?? 'A rider';
        $notifier->notifyStaff($rider->city_id, 'riders.manage', 'rider.applied', 'New rider application',
            $auto ? $name.' passed the face and document checks and is approved automatically. You can suspend the account if something is wrong.' : $name.' passed the face check. Review the documents.', ['rider_id' => $rider->id]);
        Rider::approveDue($rider->id);   // no wait configured: approved now
        return ['passed' => true, 'match' => $r['match'] ?? null, 'approved' => $rider->fresh()->status === 'active'];
    }

    /** The signed-in user's rider application, still waiting for review. */
    private function applicant(Request $request): Rider
    {
        $rider = Rider::with('user')->where('user_id', $request->user()->id)->first();
        if (! $rider || ! $rider->id_photo_path) throw new DomainException('Fill in your rider application first.', 'not_applied', 409);
        if ($rider->status !== 'pending') throw new DomainException('Your application is already '.$rider->status.'.', 'not_pending', 409);
        if ($rider->face_status === 'passed') throw new DomainException('Your face check is already done.', 'face_done', 409);
        return $rider;
    }
}
