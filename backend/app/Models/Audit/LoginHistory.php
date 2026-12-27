<?php

namespace App\Models\Audit;

use Illuminate\Database\Eloquent\Model;

class LoginHistory extends Model
{
    protected $connection = 'audit';
    protected $table = 'login_history';
    public $timestamps = false;
    protected $guarded = ['id'];
    protected $casts = ['created_at' => 'datetime', 'meta' => 'array'];
}
