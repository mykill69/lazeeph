<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens;

    protected $guarded = ['id'];
    protected $hidden = ['password', 'remember_token', 'avatar_path', 'google_sub', 'apple_sub', 'facebook_sub', 'two_factor_secret'];

    /** Display name from its parts: "Liza M. Ramos" (the middle initial is optional). */
    public static function composeName(string $first, ?string $middleInitial, string $last): string
    {
        return trim(preg_replace('/\s+/', ' ', trim($first).($middleInitial ? ' '.mb_strtoupper($middleInitial).'.' : '').' '.trim($last)));
    }
    protected $attributes = ['status' => 'active', 'role' => 'passenger', 'is_guest' => false];
    protected $casts = [
        'is_guest' => 'boolean',
        'birthdate' => 'date:Y-m-d', 'marketing_opt_in' => 'boolean', 'terms_accepted_at' => 'datetime', 'inbox_seen_at' => 'datetime', 'google_linked_at' => 'datetime', 'apple_linked_at' => 'datetime', 'email_verified_at' => 'datetime', 'avatar_at' => 'datetime',
        'emergency_contact' => 'array',
        'auto_share_night' => 'boolean',
        'saved_places' => 'array',
        'last_login_at' => 'datetime',
        'booking_paused_until' => 'datetime', 'strikes_cleared_at' => 'datetime',
        'two_factor_secret' => 'encrypted', 'two_factor_confirmed_at' => 'datetime',
        'red_flag_at' => 'datetime',
        'on_duty' => 'boolean',
        'duty_changed_at' => 'datetime',
        'post_lat' => 'float',
        'post_lng' => 'float',
    ];

    public function city() { return $this->belongsTo(City::class); }
    public function postBarangay() { return $this->belongsTo(Barangay::class, 'post_barangay_id'); }
    public function driver() { return $this->hasOne(Driver::class); }

    public function isStaff(): bool { return in_array($this->role, config('trike.staff_roles'), true); }
    public function isSuperAdmin(): bool { return $this->role === 'super_admin'; }

    public function hasPermission(string $permission): bool
    {
        $perms = config("trike.roles.{$this->role}", []);
        if (in_array($permission, $perms, true)) return true;
        // '*' is everything except the permissions that stay with their office (CTRAMO).
        return in_array('*', $perms, true) && ! in_array($permission, config('trike.owner_only', []), true);
    }

    public function permissions(): array
    {
        $perms = config("trike.roles.{$this->role}", []);
        if (in_array('*', $perms, true)) {
            $all = collect(config('trike.roles'))->flatten()->unique()->reject(fn ($p) => $p === '*');
            return $all->reject(fn ($p) => in_array($p, config('trike.owner_only', []), true) && ! in_array($p, $perms, true))->values()->all();
        }
        return $perms;
    }

    /** Can this user see records belonging to $cityId? */
    public function canAccessCity(?int $cityId): bool
    {
        return $this->isSuperAdmin() || ($cityId !== null && $this->city_id === $cityId);
    }

    /** Masked phone for display to other parties, e.g. 0917***4567 */
    /** Staff roles that must use two-step sign-in (config trike.security.staff_2fa_roles). */
    public function twoFactorRequired(): bool
    {
        return $this->isStaff() && in_array($this->role, (array) config('trike.security.staff_2fa_roles'), true);
    }

    public function maskedPhone(): ?string
    {
        if (! $this->phone) return null;
        return substr($this->phone, 0, 4).'***'.substr($this->phone, -4);
    }

    public function scopeStaff(Builder $q) { $q->whereIn('role', config('trike.staff_roles')); }
}
