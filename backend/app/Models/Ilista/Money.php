<?php

namespace App\Models\Ilista;

use App\Models\InDomain;
use Illuminate\Database\Eloquent\Model;

/** An income or expense entry, typed in by hand. */
class Money extends Model
{
    use InDomain;

    protected const DOMAIN = 'ilista';
    protected $table = 'ilista_money';
    protected $guarded = ['id', 'user_id'];
    protected $casts = ['amount' => 'decimal:2', 'on' => 'date:Y-m-d'];

    public const METHODS = ['cash', 'gcash', 'maya', 'card', 'bank', 'other'];
}
