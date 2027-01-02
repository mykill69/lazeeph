<?php

namespace App\Models\Ilista;

use App\Models\InDomain;
use Illuminate\Database\Eloquent\Model;

class Goal extends Model
{
    use InDomain;

    protected const DOMAIN = 'ilista';
    protected $table = 'ilista_goals';
    protected $guarded = ['id', 'user_id', 'saved'];
    protected $casts = ['target' => 'decimal:2', 'saved' => 'decimal:2', 'target_date' => 'date:Y-m-d', 'archived_at' => 'datetime'];

    public function moves() { return $this->hasMany(GoalMove::class, 'goal_id')->orderByDesc('on')->orderByDesc('id'); }
}
