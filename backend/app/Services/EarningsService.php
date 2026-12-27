<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Models\City;
use App\Models\FoodOrder;
use App\Models\LedgerEntry;
use App\Models\Merchant;
use App\Models\Promo;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\Statement;
use App\Models\User;
use App\Support\Audit;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

/**
 * What LazeePH earns, with cash-only payments (no wallet: see config trike.city_defaults.earnings).
 *
 * 1. record(): when an order is delivered, write LazeePH's share to the ledger with today's rate.
 *    - Store orders: store_commission_pct of the food the store actually sold (after the store's own promo).
 *    - Rider jobs: a flat fee per delivered job (job_fee_pabakal, job_fee_padala; Kaon uses job_fee), billed to the rider's group (or the rider, if they have no group),
 *      never more than the job's delivery fee (a group's own promo is the group's cost). Tricycle drivers are never charged.
 * 2. bill(): every finished week becomes one statement per store / group / rider.
 * 3. enforce(): a reminder before the due date; past it, the account is paused until the bill is settled.
 */
class EarningsService
{
    public function __construct(private Notifier $notifier) {}

    /** Called inside the "delivered" transaction. Safe to call twice: one entry per order and kind. */
    public function record(FoodOrder $o): void
    {
        if ($o->status !== 'delivered') return;
        $at = $o->delivered_at ?? now();
        $storePromo = $o->promo_id && Promo::whereKey($o->promo_id)->value('merchant_id');
        $discount = (float) $o->discount;
        $rider = $o->rider_id ? Rider::find($o->rider_id) : null;
        // What the rider earned: the delivery fee, less a promo their group paid for.
        $riderEarned = max(0, (float) $o->delivery_fee - ($o->promo_id && ! $storePromo ? $discount : 0));
        // The rider's group takes its share whether or not LazeePH charges anything.
        if ($rider) app(GroupIncomeService::class)->record($o, $rider, $riderEarned);

        $city = City::find($o->city_id);
        $s = ($city?->setting('earnings')) ?? [];
        if (empty($s['enabled'])) return;
        // The rate in force when the order was placed (store) or the job was taken (rider): a later change never
        // reaches back to jobs already under way. See App\Services\Rates.

        if ($o->type === 'store' && $o->merchant_id) {
            $base = max(0, (float) $o->subtotal - ($storePromo ? $discount : 0));
            $pct = Rates::at($city, $o->created_at ?? $at)['store_commission_pct'];
            $this->write($o, 'store_commission', 'merchant', $o->merchant_id, $base, $pct, $base * $pct / 100, $at);
        }
        if ($rider) {
            $base = $riderEarned;
            $r = Rates::at($city, $o->driver_assigned_at ?? $o->created_at ?? $at);
            $fee = $r['job_fee_'.$o->type] ?? $r['job_fee']; // Pabakal and Padala have their own rate; Kaon (type store) uses job_fee
            [$type, $id] = $rider->rider_group_id ? ['rider_group', $rider->rider_group_id] : ['rider', $rider->id];
            // The fee is measured on the delivery fee before the group's own promo: a group's discount is the group's cost,
            // so a big group promo can't bring LazeePH's fee to zero. Never more than the delivery fee itself.
            $this->write($o, 'job_fee', $type, $id, $base, $fee, min($fee, max(0, (float) $o->delivery_fee)), $at, $rider);
        }
    }

    private function write(FoodOrder $o, string $kind, string $payerType, int $payerId, float $base, float $rate, float $amount, $at, ?Rider $rider = null): void
    {
        LedgerEntry::firstOrCreate(['food_order_id' => $o->id, 'kind' => $kind], [
            'city_id' => $o->city_id, 'order_type' => $o->type, 'reference' => $o->reference,
            'payer_type' => $payerType, 'payer_id' => $payerId, 'merchant_id' => $o->merchant_id,
            'rider_id' => $rider?->id ?? $o->rider_id, 'rider_group_id' => $rider?->rider_group_id,
            'base' => round($base, 2), 'rate' => $rate, 'amount' => round($amount, 2), 'earned_at' => $at,
        ]);
    }

    /** Ledger entries for orders delivered before this feature existed (uses today's rates). */
    public function backfill(): int
    {
        $n = 0;
        foreach ([FoodOrder::class, \App\Models\PasugoOrder::class] as $kind) {
            $table = (new $kind)->getTable();
            $kind::where('status', 'delivered')->whereNotExists(fn ($q) => $q->from('ledger_entries')->whereColumn('ledger_entries.food_order_id', $table.'.id'))
                ->chunkById(500, function ($orders) use (&$n) { foreach ($orders as $o) { $this->record($o); $n++; } });
        }
        return $n;
    }

    /** One statement per payer for each finished week (Monday to Sunday) not yet billed. Returns how many were made. */
    public function bill(?CarbonImmutable $now = null): int
    {
        $thisWeek = ($now ?? CarbonImmutable::now())->startOfWeek();
        $payers = LedgerEntry::whereNull('statement_id')->where('earned_at', '<', $thisWeek)
            ->select('city_id', 'payer_type', 'payer_id')->distinct()->get();
        $made = [];
        foreach ($payers as $p) {
            $made = array_merge($made, DB::transaction(function () use ($p, $thisWeek) {
                $city = City::find($p->city_id);
                $weeks = LedgerEntry::where('payer_type', $p->payer_type)->where('payer_id', $p->payer_id)->whereNull('statement_id')
                    ->where('earned_at', '<', $thisWeek)->lockForUpdate()->get()
                    ->groupBy(fn ($e) => CarbonImmutable::parse($e->earned_at)->startOfWeek()->toDateString());
                $out = [];
                foreach ($weeks as $start => $entries) {
                    $start = CarbonImmutable::parse($start);
                    $end = $start->addDays(6);
                    $amount = round($entries->sum('amount'), 2);
                    $st = Statement::create([
                        'city_id' => $p->city_id, 'number' => 'tmp-'.bin2hex(random_bytes(6)), 'payer_type' => $p->payer_type, 'payer_id' => $p->payer_id,
                        'payer_name' => $this->payerName($p->payer_type, $p->payer_id), 'period_start' => $start->toDateString(),
                        'period_end' => $end->toDateString(), 'jobs' => $entries->pluck('food_order_id')->unique()->count(),
                        'gross' => round($entries->sum('base'), 2), 'amount_due' => $amount,
                        'due_on' => $end->addDays((int) $city->setting('earnings.due_days', 7))->toDateString(),
                    ] + ($amount <= 0 ? ['status' => 'paid', 'paid_at' => now(), 'note' => 'Nothing to pay this week.'] : []));
                    $st->update(['number' => sprintf('%s-%s-%06d', strtoupper(substr($city->slug, 0, 3)), $end->format('o\WW'), $st->id)]);
                    LedgerEntry::whereIn('id', $entries->pluck('id'))->update(['statement_id' => $st->id]);
                    $out[] = $st;
                }
                return $out;
            }));
        }
        foreach ($made as $st) {
            Audit::log('billing.statement_created', $st, ['amount' => $st->amount_due], null, $st->city_id);
            if ($st->amount_due > 0) {
                $this->tellPayer($st, 'Your LazeePH bill: ₱'.number_format($st->amount_due, 2),
                    "Statement {$st->number} for {$st->period_start->format('M j')}–{$st->period_end->format('M j')}. Please pay by {$st->due_on->format('M j')}.");
            }
        }
        return count($made);
    }

    /** Daily: remind two days before the due date, pause accounts with an overdue bill, release paused accounts that are clear. */
    public function enforce(): array
    {
        $reminded = 0;
        Statement::with('city')->where('status', 'open')->whereNull('reminded_at')->whereBetween('due_on', [today(), today()->addDays(2)])->get()
            ->each(function (Statement $st) use (&$reminded) {
                $st->update(['reminded_at' => now()]);
                $this->tellPayer($st, 'LazeePH bill due '.$st->due_on->format('M j'), "Statement {$st->number}: ₱".number_format($st->amount_due, 2).' is still unpaid. '.$st->city?->setting('earnings.pay_note'));
                $reminded++;
            });

        $paused = 0;
        Statement::with('city')->where('status', 'open')->where('due_on', '<', today())->get()
            ->each(function (Statement $st) use (&$paused) {
                if (! $st->city?->setting('earnings.pause_when_overdue')) return;
                $payer = $this->payer($st->payer_type, $st->payer_id);
                if (! $payer || $payer->billing_hold_at) return;
                $payer->forceFill(['billing_hold_at' => now()])->save();
                $paused++;
                Audit::log('billing.paused', $payer, ['statement' => $st->number], null, $st->city_id);
                $what = $st->payer_type === 'merchant' ? 'Your store is closed to new orders' : 'Your riders cannot take new jobs';
                $this->tellPayer($st, 'Account paused: unpaid LazeePH bill', "{$what} until statement {$st->number} (₱".number_format($st->amount_due, 2).') is paid.');
            });

        $released = 0;
        foreach (['merchant' => Merchant::class, 'rider_group' => RiderGroup::class, 'rider' => Rider::class] as $type => $class) {
            $class::whereNotNull('billing_hold_at')->get()->each(function (Model $m) use ($type, &$released) { if ($this->releaseIfClear($type, $m)) $released++; });
        }
        return ['reminded' => $reminded, 'paused' => $paused, 'released' => $released];
    }

    /** Staff record a payment (paid) or cancel a bill with a reason (waived). */
    public function settle(Statement $statement, User $by, string $action, ?string $ref, ?string $note): Statement
    {
        $st = DB::transaction(function () use ($statement, $by, $action, $ref, $note) {
            $st = Statement::whereKey($statement->id)->lockForUpdate()->firstOrFail();
            if ($st->status !== 'open') throw new DomainException('This statement is already '.$st->status.'.', 'statement_closed', 409);
            $st->update(['status' => $action === 'paid' ? 'paid' : 'waived', 'paid_at' => now(), 'settled_by' => $by->id, 'payment_ref' => $ref, 'note' => $note]);
            return $st;
        });
        Audit::log('billing.'.$st->status, $st, ['amount' => $st->amount_due, 'ref' => $ref, 'note' => $note], $by);
        if ($payer = $this->payer($st->payer_type, $st->payer_id)) $this->releaseIfClear($st->payer_type, $payer);
        $this->tellPayer($st, $st->status === 'paid' ? 'Payment received' : 'Bill cancelled',
            "Statement {$st->number} (₱".number_format($st->amount_due, 2).') is '.($st->status === 'paid' ? 'paid. Thank you!' : 'cancelled by LazeePH.'));
        return $st;
    }

    private function releaseIfClear(string $type, Model $payer): bool
    {
        if (! $payer->billing_hold_at) return false;
        $owing = Statement::where('payer_type', $type)->where('payer_id', $payer->id)->where('status', 'open')->where('due_on', '<', today())->exists();
        if ($owing) return false;
        $payer->forceFill(['billing_hold_at' => null])->save();
        Audit::log('billing.released', $payer, [], null, $payer->city_id);
        return true;
    }

    /** True when a store must not take orders, or a rider must not take jobs, because of an unpaid bill. */
    public static function riderOnHold(Rider $r): bool
    {
        return (bool) ($r->billing_hold_at || ($r->rider_group_id && RiderGroup::whereKey($r->rider_group_id)->value('billing_hold_at')));
    }

    public function payer(string $type, int $id): ?Model
    {
        return match ($type) { 'merchant' => Merchant::find($id), 'rider_group' => RiderGroup::find($id), 'rider' => Rider::find($id), default => null };
    }

    private function payerName(string $type, int $id): string
    {
        return mb_substr(match ($type) {
            'merchant' => Merchant::whereKey($id)->value('name'),
            'rider_group' => RiderGroup::whereKey($id)->value('name'),
            default => Rider::with('user')->find($id)?->user?->name,
        } ?? 'Unknown', 0, 120);
    }

    /** The people who see a payer's bills: the store owner, the group's owners, or the rider. */
    public function payerUserIds(string $type, int $id): array
    {
        return match ($type) {
            'merchant' => array_filter([Merchant::whereKey($id)->value('owner_id')]),
            'rider_group' => User::where('role', 'group_admin')->where('rider_group_id', $id)->where('status', 'active')->pluck('id')->all(),
            default => array_filter([Rider::whereKey($id)->value('user_id')]),
        };
    }

    private function tellPayer(Statement $st, string $title, string $body): void
    {
        foreach ($this->payerUserIds($st->payer_type, $st->payer_id) as $uid) {
            $this->notifier->notify($uid, 'billing.statement', $title, $body, ['statement_id' => $st->id]);
        }
    }
}
