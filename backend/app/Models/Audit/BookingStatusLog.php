<?php

namespace App\Models\Audit;

use Illuminate\Database\Eloquent\Model;

class BookingStatusLog extends Model
{
    protected $connection = 'audit';
    protected $table = 'booking_status_logs';
    public $timestamps = false;
    protected $guarded = ['id'];
    protected $casts = ['created_at' => 'datetime', 'meta' => 'array'];
}
