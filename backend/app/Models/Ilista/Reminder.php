<?php

namespace App\Models\Ilista;

use App\Models\InDomain;
use Illuminate\Database\Eloquent\Model;

/** One notification to send at fire_at. The unique `key` stops an occurrence from ever being sent twice. */
class Reminder extends Model
{
    use InDomain;

    protected const DOMAIN = 'ilista';
    protected $table = 'ilista_reminders';
    protected $guarded = ['id'];
    protected $casts = ['fire_at' => 'datetime', 'sent_at' => 'datetime', 'held' => 'boolean'];
}
