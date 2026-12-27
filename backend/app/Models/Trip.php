<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Archived booking in the transaction database. */
class Trip extends Model
{
    protected $connection = 'transactions';
    public $timestamps = false;
    protected $guarded = ['id'];
    protected $casts = [
        'passenger_is_guest' => 'boolean', 'requested_at' => 'datetime', 'accepted_at' => 'datetime',
        'started_at' => 'datetime', 'ended_at' => 'datetime', 'archived_at' => 'datetime',
        'fare_estimate' => 'float',
    ];
}
