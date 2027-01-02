<?php

namespace App\Models\Ilista;

use App\Models\InDomain;
use Illuminate\Database\Eloquent\Model;

class GoalMove extends Model
{
    use InDomain;

    protected const DOMAIN = 'ilista';
    protected $table = 'ilista_goal_moves';
    const UPDATED_AT = null;
    protected $guarded = ['id', 'goal_id'];
    protected $casts = ['amount' => 'decimal:2', 'on' => 'date:Y-m-d'];
}
