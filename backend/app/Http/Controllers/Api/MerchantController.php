<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainException;
use App\Http\Presenters\FoodOrderView;
use App\Models\FoodOrder;
use App\Models\MenuCategory;
use App\Models\MenuItem;
use App\Models\MerchantPhoto;
use App\Models\Merchant;
use App\Models\Promo;
use App\Services\FoodService;
use App\Services\PromoService;
use App\Support\Audit;
use App\Support\Media;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/** The Store app: a merchant runs their kitchen queue and menu. */
class MerchantController extends Controller
{
    private const MAX_PHOTOS = 8;

    public function __construct(private FoodService $food, private PromoService $promos) {}

    // ---------- Promos and referral rewards (the store funds them: the discount comes off its goods) ----------

    public function promos(Request $request)
    {
        $m = $this->merchant($request);
        return ['promos' => Promo::with('merchant')->where('merchant_id', $m->id)->whereIn('kind', ['code', 'referral'])->latest()->get()->map->view(true),
            'limits' => $m->city->setting('promos')];
    }

    public function storePromo(Request $request)
    {
        $m = $this->merchant($request);
        $d = $request->validate(PromoService::rules(true));
        return response()->json(['promo' => $this->promos->save($m->city, ['merchant_id' => $m->id, 'rider_group_id' => null], $d, null, $request->user())->view(true)], 201);
    }

    public function updatePromo(Request $request, Promo $promo)
    {
        $m = $this->merchant($request);
        if ($promo->merchant_id !== $m->id || $promo->kind === 'voucher') abort(404);
        $d = $request->validate(PromoService::rules(false));
        return ['promo' => $this->promos->save($m->city, ['merchant_id' => $m->id, 'rider_group_id' => null], $d, $promo, $request->user())->view(true)];
    }

    private function merchant(Request $request): Merchant
    {
        $m = Merchant::with('city')->where('owner_id', $request->user()->id)->first();
        if (! $m) abort(response()->json(['message' => 'No store is linked to this account. Contact the city business office.', 'code' => 'no_store'], 403));
        return $m;
    }

    public function me(Request $request)
    {
        $m = $this->merchant($request);
        $today = FoodOrder::where('merchant_id', $m->id)->whereDate('created_at', today());
        return [
            'merchant' => $m->card() + ['phone' => $m->phone, 'status' => $m->status, 'is_open_switch' => $m->is_open, 'billing_hold' => (bool) $m->billing_hold_at,
                'photos' => $m->photos->map->view()->values(), 'max_photos' => self::MAX_PHOTOS],
            'today' => [
                'orders' => (clone $today)->count(),
                'delivered' => (clone $today)->where('status', 'delivered')->count(),
                'sales' => (float) (clone $today)->where('status', 'delivered')->sum('subtotal'),
            ],
        ];
    }

    public function update(Request $request)
    {
        $m = $this->merchant($request);
        $d = $request->validate(['is_open' => 'sometimes|boolean', 'prep_minutes' => 'sometimes|integer|between:5,120',
            'tagline' => 'sometimes|nullable|string|max:120', 'phone' => 'sometimes|nullable|string|max:20', 'min_order' => 'sometimes|numeric|between:0,5000']);
        $m->update($d);
        Audit::log('merchant.updated', $m, ['fields' => array_keys($d)]);
        return $this->me($request);
    }

    public function cover(Request $request)
    {
        $m = $this->merchant($request);
        $request->validate(['photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:4096']);
        $m->update(['cover_path' => $this->storePhoto($request, $m->cover_path)]);
        return $this->me($request);
    }

    /** Kitchen queue: open orders (oldest first) or recent history. */
    public function orders(Request $request)
    {
        $m = $this->merchant($request);
        if ($request->query('view') === 'history') {
            return FoodOrder::where('merchant_id', $m->id)->whereIn('status', FoodOrder::TERMINAL)->latest()->paginate(20)
                ->through(fn ($o) => FoodOrderView::make($o, 'merchant'));
        }
        $orders = FoodOrder::with('city')->where('merchant_id', $m->id)->whereIn('status', FoodOrder::OPEN)->oldest()->get()
            ->map(fn ($o) => $this->food->expireIfDue($o))->filter(fn ($o) => $o->isOpen());
        return ['orders' => $orders->map(fn ($o) => FoodOrderView::make($o, 'merchant'))->values(), 'is_open' => $m->is_open];
    }

    public function act(Request $request, FoodOrder $order, string $action)
    {
        $m = $this->merchant($request);
        if ($order->merchant_id !== $m->id) abort(404);
        $to = ['accept' => 'accepted', 'reject' => 'rejected', 'ready' => 'ready', 'cancel' => 'cancelled'][$action] ?? abort(404);
        $extra = [];
        $reason = null;
        if ($to === 'accepted') $extra['prep_minutes'] = (int) ($request->validate(['prep_minutes' => 'nullable|integer|between:5,120'])['prep_minutes'] ?? $m->prep_minutes);
        if (in_array($to, ['rejected', 'cancelled'], true)) $reason = $request->validate(['reason' => 'required|string|max:200'])['reason'];
        $o = $this->food->transition($order, $to, $request->user(), 'merchant', $reason, $extra);
        return ['order' => FoodOrderView::make($o, 'merchant')];
    }

    /** Photos of the stall itself (front, counter, seating), shown on the store's Kaon page. */
    public function addPhoto(Request $request)
    {
        $m = $this->merchant($request);
        $d = $request->validate(['photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:4096', 'caption' => 'nullable|string|max:80']);
        if ($m->photos()->count() >= self::MAX_PHOTOS) throw new DomainException('Up to '.self::MAX_PHOTOS.' stall photos. Remove one first.', 'photos_full');
        $p = $m->photos()->create(['path' => Media::put($request->file('photo')), 'caption' => $d['caption'] ?? null, 'sort' => (int) $m->photos()->max('sort') + 1]);
        Audit::log('merchant.photo_added', $m, ['photo_id' => $p->id]);
        return $this->me($request);
    }

    public function deletePhoto(Request $request, MerchantPhoto $photo)
    {
        $m = $this->merchant($request);
        if ($photo->merchant_id !== $m->id) abort(404);
        Media::delete($photo->path);
        $photo->delete();
        return $this->me($request);
    }

    // ----- Menu -----

    public function menu(Request $request)
    {
        $m = $this->merchant($request)->load(['categories', 'items']);
        return ['categories' => $m->categories->map->only(['id', 'name', 'sort'])->values(), 'items' => $m->items->map->view()->values()];
    }

    public function storeItem(Request $request)
    {
        $m = $this->merchant($request);
        if ($m->items()->count() >= 200) throw new DomainException('A menu can have up to 200 items.', 'menu_full');
        $item = $m->items()->create($this->itemData($request, $m));
        return ['item' => $item->view()];
    }

    public function updateItem(Request $request, MenuItem $item)
    {
        $m = $this->merchant($request);
        if ($item->merchant_id !== $m->id) abort(404);
        $item->update($this->itemData($request, $m, true));
        return ['item' => $item->fresh()->view()];
    }

    public function deleteItem(Request $request, MenuItem $item)
    {
        $m = $this->merchant($request);
        if ($item->merchant_id !== $m->id) abort(404);
        Media::delete($item->photo_path);
        $item->delete(); // past receipts keep their own copy of the name and price
        return response()->noContent();
    }

    public function itemPhoto(Request $request, MenuItem $item)
    {
        $m = $this->merchant($request);
        if ($item->merchant_id !== $m->id) abort(404);
        $request->validate(['photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:4096']);
        $item->update(['photo_path' => $this->storePhoto($request, $item->photo_path)]);
        return ['item' => $item->fresh()->view()];
    }

    public function storeCategory(Request $request)
    {
        $m = $this->merchant($request);
        $d = $request->validate(['name' => 'required|string|max:40']);
        if ($m->categories()->count() >= 30) throw new DomainException('Up to 30 menu sections.', 'menu_full');
        $c = $m->categories()->create(['name' => $d['name'], 'sort' => (int) $m->categories()->max('sort') + 1]);
        return ['category' => $c->only(['id', 'name', 'sort'])];
    }

    public function updateCategory(Request $request, MenuCategory $category)
    {
        $m = $this->merchant($request);
        if ($category->merchant_id !== $m->id) abort(404);
        $category->update($request->validate(['name' => 'sometimes|string|max:40', 'sort' => 'sometimes|integer|between:0,999']));
        return ['category' => $category->only(['id', 'name', 'sort'])];
    }

    public function deleteCategory(Request $request, MenuCategory $category)
    {
        $m = $this->merchant($request);
        if ($category->merchant_id !== $m->id) abort(404);
        $category->delete(); // items stay, under "Other"
        return response()->noContent();
    }

    private function itemData(Request $request, Merchant $m, bool $partial = false): array
    {
        $req = $partial ? 'sometimes|' : '';
        $d = $request->validate([
            'name' => $req.'required|string|max:80', 'description' => 'sometimes|nullable|string|max:200',
            'price' => $req.'required|numeric|between:1,20000', 'category_id' => 'sometimes|nullable|integer',
            'available' => 'sometimes|boolean', 'is_popular' => 'sometimes|boolean', 'sort' => 'sometimes|integer|between:0,999',
            // Servings: stock = left today (empty = no limit); daily_stock = refill to this every morning (empty = no refill).
            'stock' => 'sometimes|nullable|integer|between:0,9999', 'daily_stock' => 'sometimes|nullable|integer|between:1,9999',
            'unit' => 'sometimes|nullable|string|max:20', 'requires_rx' => 'sometimes|boolean',
        ]);
        // Only pharmacies can mark an item "prescription needed".
        if (! empty($d['requires_rx']) && ! $m->isPharmacy()) unset($d['requires_rx']);
        if (array_key_exists('stock', $d) || array_key_exists('daily_stock', $d)) $d['stock_date'] = today();
        // A daily amount with no stock given starts today full.
        if (! empty($d['daily_stock']) && ! array_key_exists('stock', $d)) $d['stock'] = $d['daily_stock'];
        if (array_key_exists('category_id', $d)) {
            if ($d['category_id'] && ! $m->categories()->whereKey($d['category_id'])->exists()) {
                throw new DomainException('Unknown menu section.', 'invalid_category');
            }
            $d['menu_category_id'] = $d['category_id'];
            unset($d['category_id']);
        }
        return $d;
    }

    /** Photos go to the media disk (local now, Google Drive later) and are served through /media/{file} under a random name. */
    private function storePhoto(Request $request, ?string $old): string
    {
        return Media::put($request->file('photo'), $old);
    }
}
