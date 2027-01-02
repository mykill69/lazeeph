<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One peso movement in a rider's or passenger's e-wallet (see the create_wallet_transactions migration). */
class WalletTransaction extends Model
{
    public const METHODS = ['gcash' => 'GCash', 'maya' => 'Maya', 'otc' => 'Over the counter'];

    protected $guarded = ['id'];
    protected $casts = ['amount' => 'float'];

    public function user() { return $this->belongsTo(User::class); }

    /** Completed rows only: a pending cash-in is not money yet. */
    public static function balanceOf(int $userId): float
    {
        return round((float) static::where('user_id', $userId)->where('status', 'completed')->sum('amount'), 2);
    }

    public function view(bool $staff = false): array
    {
        return [
            'id' => $this->id, 'reference' => $this->reference, 'type' => $this->type, 'amount' => $this->amount,
            'method' => $this->method, 'method_label' => self::METHODS[$this->method] ?? null, 'status' => $this->status,
            'note' => $this->note, 'at' => $this->created_at?->toIso8601String(),
        ] + ($staff ? ['owner_type' => $this->owner_type, 'user' => $this->user?->name, 'provider_ref' => $this->provider_ref] : []);
    }
}
