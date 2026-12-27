<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** The rider group's share of one delivered job. Written once at delivery, with the group's rate then; never edited. */
class GroupShare extends Model
{
    use InDomain;
    protected const DOMAIN = 'pasugo';
    public const UPDATED_AT = null;

    protected $guarded = ['id'];
    protected $casts = ['fee' => 'float', 'rate' => 'float', 'amount' => 'float', 'earned_at' => 'datetime'];

    public function rider() { return $this->belongsTo(Rider::class); }
}
