<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainException;
use App\Models\FoodOrder;
use App\Models\OrderMessage;
use App\Services\Notifier;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

/**
 * Chat between a customer and their courier, and the Pabakal receipt photo.
 * Only the two people on the order can read or write; the chat opens when a courier takes the job
 * and closes (read-only) when the order ends.
 */
class OrderChatController extends Controller
{
    public function __construct(private Notifier $notifier) {}

    /** @return array{0: FoodOrder, 1: int|null} the order and the other participant's user id */
    private function participant(Request $request, FoodOrder $order): array
    {
        $u = $request->user();
        $order->loadMissing(['driver', 'rider']);
        $courierUser = $order->driver?->user_id ?? $order->rider?->user_id;
        if ($u->id === $order->customer_id) return [$order, $courierUser];
        if ($courierUser && $u->id === $courierUser) return [$order, $order->customer_id];
        abort(404);
    }

    public function index(Request $request, FoodOrder $order)
    {
        [$o] = $this->participant($request, $order);
        $me = $request->user()->id;
        OrderMessage::where('food_order_id', $o->id)->where('sender_id', '!=', $me)->whereNull('read_at')->update(['read_at' => now()]);
        return [
            'messages' => OrderMessage::where('food_order_id', $o->id)->orderBy('created_at')->orderBy('id')->limit(300)->get()
                ->map(fn ($m) => ['id' => $m->id, 'kind' => $m->kind ?? 'text', 'body' => $m->body, 'mine' => $m->sender_id === $me, 'read' => (bool) $m->read_at, 'created_at' => $m->created_at->toIso8601String()]),
            'can_send' => $o->isOpen() && $o->hasCourier(),
        ];
    }

    public function store(Request $request, FoodOrder $order)
    {
        [$o, $other] = $this->participant($request, $order);
        if (! $o->isOpen() || ! $o->hasCourier()) throw new DomainException('Chat opens when a rider takes the order and closes when it ends.', 'chat_closed', 409);
        $body = trim(strip_tags($request->validate(['body' => 'required|string|max:500'])['body']));
        if ($body === '') throw new DomainException('Type a message.', 'empty_message');
        $m = OrderMessage::create(['food_order_id' => $o->id, 'sender_id' => $request->user()->id, 'body' => $body]);
        $from = strtok((string) $request->user()->name, ' ') ?: ($request->user()->id === $o->customer_id ? 'Customer' : 'Your rider');
        if ($other) $this->notifier->notify($other, 'order.message', $from, $body, ['food_order_id' => $o->id]);
        return response()->json(['message' => ['id' => $m->id, 'body' => $m->body, 'mine' => true, 'read' => false, 'created_at' => $m->created_at->toIso8601String()]], 201);
    }

    /** Pabakal receipt photo: the customer, the rider and the Business admin only. */
    public function receipt(Request $request, FoodOrder $order)
    {
        $u = $request->user();
        if (! ($u->isStaff() && $u->hasPermission('commerce.manage') && $u->canAccessCity($order->city_id))) $this->participant($request, $order);
        return \App\Support\SecureFile::response($order->receipt_path, 'private, max-age=300');
    }

    /** Padala pickup photo (what the rider collected): the sender, the rider and the Business admin. */
    public function pickupPhoto(Request $request, FoodOrder $order)
    {
        $u = $request->user();
        if (! ($u->isStaff() && $u->hasPermission('commerce.manage') && $u->canAccessCity($order->city_id))) $this->participant($request, $order);
        return \App\Support\SecureFile::response($order->pickup_photo_path, 'private, max-age=300');
    }

    /**
     * Prescription photo: the customer, the pharmacy that got the order, and the Business admin. Never the rider.
     * Kept for 30 days only (trike:prune deletes older ones).
     */
    public function prescription(Request $request, FoodOrder $order)
    {
        $u = $request->user();
        $order->loadMissing(['merchant', 'prescription']);
        $allowed = $u->id === $order->customer_id || ($order->merchant && $u->id === $order->merchant->owner_id)
            || ($u->isStaff() && $u->hasPermission('commerce.manage') && $u->canAccessCity($order->city_id));
        if (! $allowed || ! $order->prescription) abort(404);
        return \App\Support\SecureFile::response($order->prescription->path);
    }
}
