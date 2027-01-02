<?php

namespace App\Models\Ilista;

use App\Models\InDomain;
use Illuminate\Database\Eloquent\Model;

class Budget extends Model
{
    use InDomain;

    protected const DOMAIN = 'ilista';
    protected $table = 'ilista_budgets';
    protected $guarded = ['id', 'user_id'];
    protected $casts = ['amount' => 'decimal:2', 'alerts' => 'array', 'alerted' => 'array'];
}
