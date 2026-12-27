<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/** A message from the city or business admins to every passenger in a city (shown in the Inbox under News). */
class Announcement extends Model
{
    public const KINDS = ['news', 'safety', 'deal', 'system'];

    protected $guarded = ['id'];
    protected $casts = ['starts_at' => 'datetime', 'ends_at' => 'datetime'];

    public function city() { return $this->belongsTo(City::class); }
    public function author() { return $this->belongsTo(User::class, 'created_by'); }

    /** Showing now to people in $cityId (city-wide ones and ones for every city). */
    public function scopeLiveFor(Builder $q, ?int $cityId): void
    {
        $q->where(fn ($w) => $w->whereNull('city_id')->orWhere('city_id', $cityId))
          ->where(fn ($w) => $w->whereNull('starts_at')->orWhere('starts_at', '<=', now()))
          ->where(fn ($w) => $w->whereNull('ends_at')->orWhere('ends_at', '>', now()));
    }

    public function at(): \Illuminate\Support\Carbon { return $this->starts_at ?? $this->created_at; }

    public function view(bool $admin = false): array
    {
        return [
            'id' => $this->id, 'kind' => $this->kind, 'title' => $this->title, 'body' => $this->body, 'link' => $this->link_url,
            'at' => $this->at()->toIso8601String(),
        ] + ($admin ? [
            'city' => $this->city?->name, 'city_id' => $this->city_id, 'author' => $this->author?->name,
            'starts_at' => $this->starts_at?->toIso8601String(), 'ends_at' => $this->ends_at?->toIso8601String(),
            'live' => (! $this->starts_at || $this->starts_at->isPast()) && (! $this->ends_at || $this->ends_at->isFuture()),
        ] : []);
    }
}
