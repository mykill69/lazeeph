<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Models\City;
use App\Models\FoodOrder;
use App\Models\LedgerEntry;
use App\Models\Merchant;
use App\Models\Promo;
use App\Models\PromoPayout;
use App\Models\Rider;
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
 *    - Rider jobs, billed to the rider and never more than the job's delivery fee: Kaon pays the flat job_fee;
 *      Pabakal and Padala pay a capped share of the fee (riderCut). Tricycle drivers are never charged.
 * 2. bill(): every finished week becomes one statement per store / rider.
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
        $promo = $o->promo_id ? Promo::find($o->promo_id) : null;
        $storePromo = (bool) $promo?->merchant_id;
        $discount = (float) $o->discount;
        $rider = $o->rider_id ? Rider::find($o->rider_id) : null;
        // The rider earns the full delivery fee: a LazeePH promo is paid back to whoever delivered.
        if ($promo?->isPlatform() && $discount > 0) $this->owePromo($o, $promo, $rider, $discount, $at);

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
            $base = max(0, (float) $o->delivery_fee);
            $r = Rates::at($city, $o->driver_assigned_at ?? $o->created_at ?? $at);
            [$fee, $amount] = ($cut = self::riderCut($o, (array) $s)) ?? [$r['job_fee'], $r['job_fee']];
            // Never more than the delivery fee itself.
            $amount = min($amount, $base);
            // A rider owed promo money by LazeePH: the fee is taken from that first.
            $credit = ! LedgerEntry::where('food_order_id', $o->id)->where('kind', 'job_fee')->exists()
                ? $this->useCredit($rider, $amount, $o->reference) : 0.0;
            $this->write($o, 'job_fee', 'rider', $rider->id, $base, $fee, $amount - $credit, $at, $rider, $credit);
        }
    }

    /**
     * LazeePH's share of a Pabakal or Padala job as [rate %, pesos]; null for other jobs (Kaon pays the flat job_fee).
     * Pabakal: pct of the distance fare; with extra stores, multi_pct of the fare plus ONE extra-store fee (more stores
     * never raise it); never below min, never over cap (multi_cap with more stores). Padala: pct of the fee. Both never more than their cap (Padala's by parcel size).
     */
    public static function riderCut(FoodOrder $o, array $earnings): ?array
    {
        $fee = max(0, (float) $o->delivery_fee);
        $c = $o->cut_rule ?: self::cutRule($o, $earnings);   // the rule saved when the rider took the job
        if (! $c) return null;
        if ($o->type === 'pabakal') {
            $extra = max(0, (float) $o->extra_store_fee);
            $ok = $extra > 0 ? array_values(array_filter((array) $o->extra_stores, fn ($x) => ($x['status'] ?? 'ok') === 'ok')) : [];
            $pct = $ok ? (float) $c['multi_pct'] : (float) $c['pct'];
            // ONE store fee counts, however many stores: the first agreed store's (older orders: the average).
            $one = $ok ? min($extra, isset($ok[0]['fee']) ? (float) $ok[0]['fee'] : $extra / count($ok)) : 0;
            $base = $fee - $extra + $one;
            // At least min (a town job is a flat ₱5, not ₱4.50), at most cap; record() still never bills over the fee.
            $cap = $ok ? (float) ($c['multi_cap'] ?? $c['cap']) : (float) $c['cap'];
            return [$pct, round(min(max($base * $pct / 100, (float) ($c['min'] ?? 0)), $cap), 2)];
        }
        if ($o->type === 'padala') {
            $cap = (float) ($c['cap'][$o->parcel_size] ?? max($c['cap']));
            return [(float) $c['pct'], round(min($fee * $c['pct'] / 100, $cap), 2)];
        }
        return null;
    }

    /** The cut rule for this kind of job from the earnings settings (null for Kaon, which pays the flat job_fee). */
    public static function cutRule(FoodOrder $o, array $earnings): ?array
    {
        $rule = in_array($o->type, ['pabakal', 'padala'], true) ? ($earnings[$o->type.'_cut'] ?? null) : null;
        return is_array($rule) ? $rule : null;
    }

    /** What LazeePH will bill the rider for this job at today's rates (shown before they take it); null when billing is off. */
    public static function riderFee(FoodOrder $o): ?float
    {
        // Job lists show this on every card: the city's settings and Kaon rate are read once per request, not per job.
        $bag = request()->attributes;
        $memo = (array) $bag->get('lazeeph.rider_fee', []);
        if (! array_key_exists($o->city_id, $memo)) {
            $city = City::find($o->city_id);
            $s = (array) ($city?->setting('earnings') ?? []);
            $memo[$o->city_id] = $city && ! empty($s['enabled']) ? ['s' => $s, 'kaon' => Rates::at($city)['job_fee']] : null;
            $bag->set('lazeeph.rider_fee', $memo);
        }
        if (! $m = $memo[$o->city_id]) return null;
        $amount = self::riderCut($o, $m['s'])[1] ?? $m['kaon'];
        return round(min($amount, max(0, (float) $o->delivery_fee)), 2);
    }

    /** LazeePH's promo: the courier collected $discount less cash, so LazeePH owes them that. Once per order. */
    private function owePromo(FoodOrder $o, Promo $promo, ?Rider $rider, float $discount, $at): void
    {
        $driver = ! $rider && $o->driver_id ? \App\Models\Driver::with('user')->find($o->driver_id) : null;
        if (! $rider && ! $driver) return;
        $payout = PromoPayout::firstOrCreate(['order_type' => $o->type, 'food_order_id' => $o->id], [
            'city_id' => $o->city_id, 'promo_id' => $promo->id, 'reference' => $o->reference,
            'payee_type' => $rider ? 'rider' : 'driver', 'payee_id' => $rider?->id ?? $driver->id,
            'payee_name' => mb_substr(($rider ? $rider->user?->name : $driver->user?->name) ?? 'Unknown', 0, 120),
            'amount' => round($discount, 2), 'earned_at' => $at,
        ]);
        if (! $payout->wasRecentlyCreated) return;
        $uid = $rider?->user_id ?? $driver->user_id;
        // A rider pays LazeePH a fee per job, so the debt is paid back by covering those fees (this job's first).
        // Tricycle drivers (never charged) are paid in cash at the office.
        $byFees = (bool) $rider;
        // billing.*, not promo.*: promo.* notifications open the customer's Deals screen.
        $this->notifier->notify($uid, 'billing.promo_payout', 'LazeePH owes you ₱'.number_format($discount, 2),
            "Order {$o->reference} had a LazeePH promo, so the customer paid you less. ".($byFees
                ? 'LazeePH pays it back by covering your next LazeePH job fees, starting with this job.'
                : 'Collect it at the LazeePH office.'), ['payout_id' => $payout->id]);
    }

    /**
     * Pay back what LazeePH owes this rider for its promos by covering a job fee: oldest debt first, never more than
     * the fee. Returns how much of the fee was covered. When a debt is used up it counts as paid.
     */
    private function useCredit(Rider $rider, float $fee, string $reference): float
    {
        $left = round($fee, 2);
        $used = 0.0;
        $owed = PromoPayout::where('payee_type', 'rider')->where('payee_id', $rider->id)->where('status', 'owed')->orderBy('id')->lockForUpdate()->get();
        foreach ($owed as $p) {
            if ($left <= 0) break;
            $take = round(min($left, $p->amount - $p->used_amount), 2);
            if ($take <= 0) continue;
            $p->used_amount = round($p->used_amount + $take, 2);
            if ($p->used_amount >= $p->amount) {
                $p->forceFill(['status' => 'paid', 'paid_at' => now(), 'payment_ref' => 'Covered LazeePH job fees']);
            }
            $p->save();
            $left = round($left - $take, 2);
            $used = round($used + $take, 2);
        }
        return $used;
    }

    private function write(FoodOrder $o, string $kind, string $payerType, int $payerId, float $base, float $rate, float $amount, $at, ?Rider $rider = null, float $credit = 0): void
    {
        LedgerEntry::firstOrCreate(['food_order_id' => $o->id, 'kind' => $kind], [
            'city_id' => $o->city_id, 'order_type' => $o->type, 'reference' => $o->reference,
            'payer_type' => $payerType, 'payer_id' => $payerId, 'merchant_id' => $o->merchant_id,
            'rider_id' => $rider?->id ?? $o->rider_id,
            'base' => round($base, 2), 'rate' => $rate, 'amount' => round($amount, 2), 'promo_credit' => round($credit, 2), 'earned_at' => $at,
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
                $what = $st->payer_type === 'merchant' ? 'Your store is closed to new orders' : 'You cannot take new jobs';
                $this->tellPayer($st, 'Account paused: unpaid LazeePH bill', "{$what} until statement {$st->number} (₱".number_format($st->amount_due, 2).') is paid.');
            });

        $released = 0;
        foreach (['merchant' => Merchant::class, 'rider' => Rider::class] as $type => $class) {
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
        return (bool) $r->billing_hold_at;
    }

    public function payer(string $type, int $id): ?Model
    {
        return match ($type) { 'merchant' => Merchant::find($id), 'rider' => Rider::find($id), default => null };
    }

    private function payerName(string $type, int $id): string
    {
        return mb_substr(match ($type) {
            'merchant' => Merchant::whereKey($id)->value('name'),
            'rider' => Rider::with('user')->find($id)?->user?->name,
            default => null,
        } ?? 'Unknown', 0, 120);
    }

    /** The people who see a payer's bills: the store owner or the rider. */
    public function payerUserIds(string $type, int $id): array
    {
        return match ($type) {
            'merchant' => array_filter([Merchant::whereKey($id)->value('owner_id')]),
            'rider' => array_filter([Rider::whereKey($id)->value('user_id')]),
            default => [],
        };
    }

    private function tellPayer(Statement $st, string $title, string $body): void
    {
        foreach ($this->payerUserIds($st->payer_type, $st->payer_id) as $uid) {
            $this->notifier->notify($uid, 'billing.statement', $title, $body, ['statement_id' => $st->id]);
        }
    }
}
