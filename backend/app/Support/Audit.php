<?php

namespace App\Support;

use App\Jobs\WriteAuditLog;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Log;

/**
 * Writes to the separate audit database.
 * Routine events are queued (WriteAuditLog) so they never slow down booking operations.
 * SOS events are written synchronously (with a file-log fallback) because they must not be lost.
 * Never pass passwords, OTPs or tokens in $meta.
 */
class Audit
{
    public static function log(string $action, ?Model $subject = null, array $meta = [], ?User $actor = null, ?int $cityId = null): void
    {
        $actor ??= auth()->user();
        self::queue('activity_logs', [
            'city_id' => $cityId ?? $subject?->city_id ?? $actor?->city_id,
            'actor_id' => $actor?->id,
            'actor_role' => $actor?->role,
            'action' => $action,
            'subject_type' => $subject ? class_basename($subject) : null,
            'subject_id' => $subject?->getKey(),
            'meta' => $meta ? json_encode($meta) : null,
        ] + self::requestContext(true));
    }

    public static function login(?User $user, string $identifier, string $method, bool $success, ?string $reason = null): void
    {
        self::queue('login_history', [
            'user_id' => $user?->id, 'identifier' => $identifier, 'method' => $method,
            'success' => $success, 'reason' => $reason,
        ] + self::requestContext(true));
    }

    public static function bookingStatus(Model $booking, ?string $from, string $to, ?User $actor, string $actorRole, ?string $note = null): void
    {
        self::queue('booking_status_logs', [
            'booking_id' => $booking->id, 'city_id' => $booking->city_id, 'from_status' => $from, 'to_status' => $to,
            'actor_id' => $actor?->id, 'actor_role' => $actorRole, 'note' => $note, 'created_at' => now(),
        ]);
    }

    public static function security(string $type, array $meta = [], string $severity = 'info', ?User $user = null): void
    {
        $user ??= auth()->user();
        self::queue('security_events', [
            'city_id' => $user?->city_id, 'user_id' => $user?->id, 'type' => $type, 'severity' => $severity,
            'meta' => $meta ? json_encode($meta) : null, 'ip' => request()?->ip(), 'created_at' => now(),
        ]);
    }

    /** Synchronous: SOS trail must be durable. */
    public static function sos(Model $incident, string $action, array $fields = [], ?User $actor = null): void
    {
        $actor ??= auth()->user();
        $row = [
            'sos_incident_id' => $incident->id, 'city_id' => $incident->city_id, 'action' => $action,
            'actor_id' => $actor?->id, 'actor_role' => $actor?->role, 'ip' => request()?->ip(), 'created_at' => now(),
        ] + $fields;
        try {
            \DB::connection('audit')->table('sos_logs')->insert($row);
        } catch (\Throwable $e) {
            Log::critical('SOS audit write failed; record kept in file log', $row + ['error' => $e->getMessage()]);
        }
    }

    private static function queue(string $table, array $row): void
    {
        $row['created_at'] ??= now();
        try {
            WriteAuditLog::dispatch($table, $row);
        } catch (\Throwable $e) {
            // Audit failure must never break the user's operation.
            // Only what identifies the event: the row itself may hold phone numbers and addresses.
            Log::error("Audit write to {$table} failed", ['type' => $row['type'] ?? $row['action'] ?? null, 'error' => $e->getMessage()]);
        }
    }

    private static function requestContext(bool $withAgent): array
    {
        $r = request();
        return ['ip' => $r?->ip()] + ($withAgent ? ['user_agent' => substr((string) $r?->userAgent(), 0, 255)] : []);
    }
}
