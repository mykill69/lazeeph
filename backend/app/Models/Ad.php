<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class Ad extends Model
{
    use BelongsToCity;

    protected $guarded = ['id'];
    protected $casts = ['active' => 'boolean', 'paid' => 'boolean', 'starts_on' => 'date', 'ends_on' => 'date', 'contract_amount' => 'float',
        'reviewed_at' => 'datetime', 'paid_at' => 'datetime'];

    /** Fields that change what customers see: editing them sends a Business admin's ad back for review. */
    public const CONTENT = ['advertiser', 'headline', 'body', 'cta_label', 'link_url', 'bg_color', 'image'];

    public function stats() { return $this->hasMany(AdStat::class); }

    /** The ads an app shows (AdController::index) are cached for a minute per city and placement; a change shows at once. */
    public static function liveKey(int $cityId, string $placement): string { return "ads:{$cityId}:{$placement}"; }

    protected static function booted(): void
    {
        $forget = function (Ad $a) { foreach (['home', 'food'] as $p) \Cache::forget(self::liveKey((int) $a->city_id, $p)); };
        static::saved($forget);
        static::deleted($forget);
    }

    /** Running today in this city for this placement. */
    public function scopeLive(Builder $q, int $cityId, string $placement): Builder
    {
        return $q->where('city_id', $cityId)->where('active', true)->where('review_status', 'approved')
            ->whereIn('placement', ['all', $placement])
            ->where(fn ($w) => $w->whereNull('starts_on')->orWhere('starts_on', '<=', today()))
            ->where(fn ($w) => $w->whereNull('ends_on')->orWhere('ends_on', '>=', today()));
    }

    public function imageUrl(): ?string { return \App\Support\Media::url($this->image_path); }

    public function publicView(): array
    {
        return ['id' => $this->id, 'advertiser' => $this->advertiser, 'headline' => $this->headline, 'body' => $this->body,
            'cta_label' => $this->cta_label, 'link_url' => $this->link_url, 'image_url' => $this->imageUrl(), 'bg_color' => $this->bg_color];
    }
}
