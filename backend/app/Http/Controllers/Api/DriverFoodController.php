<?php

namespace App\Http\Controllers\Api;

use App\Http\Presenters\FoodOrderView;
use App\Models\Booking;
use App\Models\Driver;
use App\Models\FoodOrder;
use App\Services\FoodService;
use App\Services\MapService;
use Illuminate\Http\Request;

/** Food deliveries for accredited drivers: a job board of accepted orders nearby, first to claim wins. */
class DriverFoodController extends Controller
{
    public function __construct(private FoodService $food) {}

    private function driver(Request $request): Driver
    {
        $d = $request->user()->driver()->with(['user', 'vehicle', 'city'])->first();
        if (! $d) abort(403, 'No driver profile.');
        return $d;
    }

    /** The rider's current delivery, and (when free and online) the jobs they can take. */
    public function index(Request $request)
    {
        $d = $this->driver($request);
        $current = FoodOrder::where('active_driver_id', $d->id)->first();
        $jobs = collect();
        $free = ! $current && $d->is_online && $d->hasFreshLocation() && $d->isEligible()
            && ! Booking::where('active_driver_id', $d->id)->exists();
        if ($free) {
            $radius = $d->city->setting('food.job_radius_km') * 1000;
            // Tricycle drivers take Kaon store orders only; Pabakal (fronting cash) is for verified delivery riders.
            $jobs = FoodOrder::with(['merchant', 'items'])->where('city_id', $d->city_id)->where('type', 'store')->whereIn('status', FoodOrder::CLAIMABLE)
                ->whereNull('driver_id')->whereNull('rider_id')->oldest('accepted_at')->limit(50)->get()
                ->map(fn ($o) => [$o, MapService::haversine($d->lat, $d->lng, $o->merchant->lat, $o->merchant->lng)])
                ->filter(fn ($x) => $x[1] <= $radius)->sortBy(fn ($x) => $x[1])->take(10)
                ->map(fn ($x) => [
                    'id' => $x[0]->id, 'reference' => $x[0]->reference, 'status' => $x[0]->status,
                    'merchant' => ['name' => $x[0]->merchant->name, 'address' => $x[0]->merchant->address, 'lat' => $x[0]->merchant->lat, 'lng' => $x[0]->merchant->lng],
                    // Drop-off to ~100 m until the driver takes the job (same as the rider job board).
                    'deliver' => ['lat' => round($x[0]->deliver_lat, 3), 'lng' => round($x[0]->deliver_lng, 3), 'address' => null],
                    'to_store_m' => (int) round($x[1]), 'distance_m' => $x[0]->distance_m, 'items_count' => $x[0]->items_count,
                    'subtotal' => $x[0]->subtotal, 'delivery_fee' => $x[0]->delivery_fee, 'total' => $x[0]->total,
                    'ready_in_min' => $x[0]->status === 'ready' ? 0 : max(0, (int) ceil(($x[0]->prep_minutes ?? 0) - $x[0]->accepted_at->diffInSeconds(now()) / 60)),
                ])->values();
        }
        return ['current' => $current ? FoodOrderView::make($current, 'driver') : null, 'jobs' => $jobs, 'can_take_jobs' => $free];
    }

    public function claim(Request $request, FoodOrder $order)
    {
        return ['order' => FoodOrderView::make($this->food->claim($order, $this->driver($request)), 'driver')];
    }

    public function act(Request $request, FoodOrder $order, string $action)
    {
        $d = $this->driver($request);
        if ($order->driver_id !== $d->id) abort(404);
        if ($action === 'release') {
            $this->food->release($order, $d);
            return ['order' => null];
        }
        $to = ['pickup' => 'picked_up', 'deliver' => 'delivered'][$action] ?? abort(404);
        return ['order' => FoodOrderView::make($this->food->transition($order, $to, $request->user(), 'driver'), 'driver')];
    }

    public function history(Request $request)
    {
        $d = $this->driver($request);
        return FoodOrder::with(FoodOrderView::WITH)->where('driver_id', $d->id)->where('status', 'delivered')->latest('delivered_at')->paginate(15)
            ->through(fn ($o) => FoodOrderView::make($o, 'driver'));
    }
}
