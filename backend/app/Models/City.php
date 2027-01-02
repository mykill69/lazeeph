<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class City extends Model
{
    protected $guarded = ['id'];
    protected $casts = [
        'emergency_contacts' => 'array',
        'driver_requirements' => 'array',
        'settings' => 'array',
        'active' => 'boolean',
        'map_center_lat' => 'float',
        'map_center_lng' => 'float',
    ];

    public function barangays() { return $this->hasMany(Barangay::class)->orderBy('name'); }

    /** City setting with platform default fallback (dot notation). */
    /** Store kinds customers may browse and order from (food; grocery and pharmacy when switched on). */
    public function storeTypes(): array
    {
        return array_values(array_intersect(array_keys(Merchant::TYPES), (array) $this->setting('food.store_types', ['food'])));
    }

    public function setting(string $key, $default = null)
    {
        return data_get($this->allSettings(), $key, $default);
    }

    /** Defaults merged with this city's overrides; memoised per settings value (called many times per request). */
    public function allSettings(): array
    {
        $sig = json_encode($this->settings);
        if ($this->mergedSig !== $sig) {
            $this->merged = array_replace_recursive(config('trike.city_defaults'), $this->settings ?? []);
            $this->mergedSig = $sig;
        }
        return $this->merged;
    }

    private ?array $merged = null;
    private ?string $mergedSig = null;

    /** Public, non-sensitive configuration consumed by the apps. */
    public function publicConfig(): array
    {
        $s = $this->allSettings();
        return [
            'id' => $this->id,
            'slug' => $this->slug,
            'name' => $this->name,
            'province' => $this->province,
            'app_name' => $this->app_name ?: config('trike.platform_name'),
            'office' => [
                'name' => $this->office_name, 'short_name' => $this->office_short_name,
                'phone' => $this->office_phone, 'email' => $this->office_email, 'address' => $this->office_address,
            ],
            'logo_url' => $this->logo_url,
            'primary_color' => $this->primary_color,
            'map' => [
                'center' => [$this->map_center_lng, $this->map_center_lat],
                'zoom' => $this->map_zoom,
                'style_url' => config('trike.maps.style_url'),
                'dark_style_url' => config('trike.maps.dark_style_url'),
                'attribution' => config('trike.maps.attribution'),
            ],
            'emergency_contacts' => $this->emergency_contacts ?? [],
            'driver_requirements' => $this->driver_requirements ?? [],
            'barangays' => $this->barangays->map->only(['id', 'name'])->values(),
            'booking' => [
                'accept_timeout_seconds' => $s['accept_timeout_seconds'],
                'location_interval_seconds' => $s['location_interval_seconds'],
                'location_stale_seconds' => $s['location_stale_seconds'],
                'sos_cancel_window_seconds' => $s['sos_cancel_window_seconds'],
                'operating_hours' => $s['operating_hours'],
            ],
            'fare' => $s['fare'],
            'ads_enabled' => (bool) $s['ads_enabled'],
            'store_types' => $this->storeTypes(),
            // What the ride screen may offer: booking ahead, extra stops and Sabay (sharing the tricycle).
            'rides' => [
                'schedule' => ['enabled' => (bool) $s['rides']['schedule']['enabled'], 'min_lead_minutes' => (int) $s['rides']['schedule']['min_lead_minutes'], 'max_days' => (int) $s['rides']['schedule']['max_days']],
                'max_stops' => (int) $s['rides']['max_stops'],
                'pool' => (bool) $s['rides']['pool']['enabled'],
                'pickup_fee' => ($f = $s['rides']['pickup_fee'] ?? null) && ! empty($f['enabled'])
                    ? ['max' => (int) $f['max'], 'step' => (int) $f['step'], 'min_distance_m' => (int) $f['min_distance_m'], 'answer_seconds' => (int) $f['answer_seconds']] : null,
            ],
        ];
    }

    public function isWithinOperatingHours(?\DateTimeInterface $at = null): bool
    {
        $hours = $this->setting('operating_hours');
        if (! $hours) return true;
        $now = ($at ? \Carbon\Carbon::instance($at) : now())->format('H:i');
        [$open, $close] = $hours;
        return $open <= $close ? ($now >= $open && $now < $close) : ($now >= $open || $now < $close);
    }
}
