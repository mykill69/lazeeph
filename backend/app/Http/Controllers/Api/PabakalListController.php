<?php

namespace App\Http\Controllers\Api;

use App\Http\Presenters\FoodOrderView;
use App\Models\FoodOrder;
use App\Services\PabakalListService;
use Illuminate\Http\Request;

/**
 * Editing a Pabakal shopping list after ordering, by the customer or the rider, one at a time
 * (PabakalListService). The same routes serve both apps; who is asking decides what they see.
 */
class PabakalListController extends Controller
{
    public function __construct(private PabakalListService $lists) {}

    private function view(FoodOrder $o, Request $r): array
    {
        return ['order' => FoodOrderView::make($o, $r->user()->id === $o->customer_id ? 'customer' : 'rider')];
    }

    /** Open the editor: takes the edit lock or says who has it. */
    public function lock(Request $request, FoodOrder $order)
    {
        $o = $this->lists->lock($order, $request->user());
        return $this->view($o, $request) + ['lock_minutes' => PabakalListService::LOCK_MINUTES];
    }

    public function unlock(Request $request, FoodOrder $order)
    {
        $this->lists->unlock($order, $request->user());
        return response()->noContent();
    }

    public function save(Request $request, FoodOrder $order)
    {
        $d = $request->validate(['request_text' => 'present|nullable|string|max:1000', 'version' => 'required|integer|min:1', 'note' => 'nullable|string|max:200',
            'stores' => 'nullable|array|max:5', 'stores.*.key' => 'nullable|string|max:20', 'stores.*.name' => 'required_without:stores.*.key|string|max:120',
            'stores.*.address' => 'nullable|string|max:200', 'stores.*.lat' => 'required_without:stores.*.key|numeric|between:-90,90',
            'stores.*.lng' => 'required_without:stores.*.key|numeric|between:-180,180', 'stores.*.items' => 'nullable|string|max:1000']);
        return $this->view($this->lists->save($order, $request->user(), (string) ($d['request_text'] ?? ''), (int) $d['version'], $d['note'] ?? null,
            array_key_exists('stores', $d) ? ($d['stores'] ?? []) : null), $request);
    }

    /** Customer only: OK or refuse the ₱20 for a store the rider added. */
    public function store(Request $request, FoodOrder $order, string $key)
    {
        $d = $request->validate(['accept' => 'required|boolean']);
        $o = $d['accept'] ? $this->lists->approveStore($order, $request->user(), $key) : $this->lists->declineStore($order, $request->user(), $key);
        return $this->view($o, $request);
    }
}
