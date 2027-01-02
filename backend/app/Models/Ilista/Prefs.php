<?php

namespace App\Models\Ilista;

use App\Models\InDomain;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Model;

/** A user's iLista settings. Made on first use with the defaults below. */
class Prefs extends Model
{
    use InDomain;

    protected const DOMAIN = 'ilista';
    protected $table = 'ilista_prefs';
    protected $primaryKey = 'user_id';
    public $incrementing = false;
    protected $guarded = ['user_id', 'next_summary_at'];
    protected $casts = ['push' => 'boolean', 'push_details' => 'boolean', 'summary' => 'boolean', 'ai' => 'boolean',
        'muted' => 'array', 'categories' => 'array', 'next_summary_at' => 'datetime', 'nag_hours' => 'integer'];

    public const DEFAULT_CATEGORIES = ['Personal', 'Work', 'School', 'Family', 'Shopping', 'Health', 'Bills', 'Other'];

    public static function for(int $userId): self
    {
        $p = static::find($userId);
        if ($p) return $p;
        $p = new static(['tz' => config('trike.ilista.timezone', 'Asia/Manila')]);
        $p->user_id = $userId;
        $p->forceFill(['push' => true, 'push_details' => false, 'summary' => true, 'summary_at' => '07:00', 'nag_hours' => 3, 'ai' => true]);
        $p->next_summary_at = $p->nextSummary();
        $p->save();
        return $p;
    }

    public function categoryList(): array
    {
        return array_values(array_unique(array_merge(self::DEFAULT_CATEGORIES, $this->categories ?? [])));
    }

    /** "Now" on the user's clock. */
    public function now(): CarbonImmutable
    {
        return CarbonImmutable::now($this->tz);
    }

    /** The next daily summary, as a instant in the app time zone (APP_TIMEZONE). */
    public function nextSummary(): CarbonImmutable
    {
        [$h, $m] = array_map('intval', explode(':', $this->summary_at ?: '07:00'));
        $at = $this->now()->setTime($h, $m);
        if ($at->lessThanOrEqualTo($this->now())) $at = $at->addDay();
        return $at->setTimezone(config('app.timezone'));
    }

    /** When quiet hours end if $at falls inside them, else null. Handles windows over midnight (22:00-06:00). */
    public function quietEnd(CarbonImmutable $at): ?CarbonImmutable
    {
        if (! $this->quiet_from || ! $this->quiet_to || $this->quiet_from === $this->quiet_to) return null;
        $local = $at->setTimezone($this->tz);
        $min = fn (string $hm) => (int) substr($hm, 0, 2) * 60 + (int) substr($hm, 3, 2);
        $now = $local->hour * 60 + $local->minute;
        $from = $min($this->quiet_from);
        $to = $min($this->quiet_to);
        $inside = $from < $to ? ($now >= $from && $now < $to) : ($now >= $from || $now < $to);
        if (! $inside) return null;
        $end = $local->setTime(intdiv($to, 60), $to % 60);
        if ($end->lessThanOrEqualTo($local)) $end = $end->addDay();
        return $end->setTimezone(config('app.timezone'));
    }
}
