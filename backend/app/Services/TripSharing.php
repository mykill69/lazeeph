<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Models\Booking;
use App\Models\SosIncident;
use App\Models\TripShare;
use App\Models\TrustedContact;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Support\Facades\DB;

/**
 * Share my ride. A passenger adds registered LazeePH users as trusted contacts; each must accept first. The passenger then
 * picks which accepted contacts may follow a trip (or turns on auto-share for night rides). Contacts see the trip
 * only while it is active, and every view is logged. An SOS shares the trip with every accepted contact at once.
 */
class TripSharing
{
    public const MAX_CONTACTS = 5;

    public function __construct(private Notifier $notifier) {}

    /**
     * Ask a registered user to be a trusted contact. The answer is the same whether or not the number has an account,
     * so this cannot be used to look up who uses LazeePH (the route is also rate limited).
     */
    public function invite(User $owner, string $phone): void
    {
        $phone = OtpService::normalizePhone($phone);
        if (! $phone) throw new DomainException('Enter a valid mobile number (09XXXXXXXXX).', 'invalid_phone');
        if ($phone === $owner->phone) throw new DomainException('You cannot add your own number.', 'self_contact');
        if (TrustedContact::where('user_id', $owner->id)->count() >= self::MAX_CONTACTS) {
            throw new DomainException('You can have up to '.self::MAX_CONTACTS.' trusted contacts. Remove one first.', 'too_many_contacts', 409);
        }
        // The invite is kept by number either way, so the inviter's list looks the same whether or not the number
        // has an account. Only a real passenger is linked and told now; anyone else is linked if they join later.
        $contact = User::where('phone', $phone)->where('role', 'passenger')->where('status', 'active')->where('is_guest', false)->first();
        $row = TrustedContact::firstOrCreate(['user_id' => $owner->id, 'phone' => $phone], ['contact_id' => $contact?->id]);
        if ($row->wasRecentlyCreated && $contact) {
            Audit::log('trusted_contact.invited', $row);
            $this->notifier->notify($contact, 'trusted.invite', 'Trusted contact request',
                ($owner->name ?? 'A LazeePH passenger').' wants to share their rides with you. Open Account → Trusted contacts to accept.',
                ['trusted_contact_id' => $row->id]);
        }
    }

    /** Invites sent to this number before the person had an account are linked to them now. */
    public function claimInvites(User $u): void
    {
        if ($u->role !== 'passenger' || $u->is_guest || $u->status !== 'active' || ! $u->phone) return;
        // Invites older than 30 days are dropped (the number may have changed hands). An owner who already has this
        // person linked (e.g. under their old number) keeps that row.
        TrustedContact::whereNull('contact_id')->where('phone', $u->phone)->where('created_at', '<', now()->subDays(30))->delete();
        TrustedContact::whereNull('contact_id')->where('phone', $u->phone)->where('user_id', '!=', $u->id)
            ->whereNotIn('user_id', TrustedContact::where('contact_id', $u->id)->pluck('user_id')->all()) // MySQL can't update a table it selects from
            ->update(['contact_id' => $u->id]);
    }

    public function respond(TrustedContact $row, User $contact, bool $accept): void
    {
        if ($row->contact_id !== $contact->id) abort(404);
        if (! $accept) {
            $row->delete();
            return;
        }
        $row->update(['status' => 'accepted', 'accepted_at' => now()]);
        Audit::log('trusted_contact.accepted', $row);
        $this->notifier->notify($row->user_id, 'trusted.accepted', 'Trusted contact added', ($contact->name ?? 'Your contact').' can now follow the rides you share.');
    }

    /** Either side may end the link. Any live share between them ends too. */
    public function remove(TrustedContact $row, User $actor): void
    {
        if (! in_array($actor->id, [$row->user_id, $row->contact_id], true)) abort(404);
        if ($row->contact_id) TripShare::where('owner_id', $row->user_id)->where('contact_id', $row->contact_id)->delete();
        $row->delete();
        Audit::log('trusted_contact.removed', $row);
    }

    /** The set of accepted contacts allowed to follow this trip (replaces the earlier set). */
    public function share(Booking $b, User $owner, array $contactIds): array
    {
        if ($b->passenger_id !== $owner->id) abort(404);
        if (! $b->isActive()) throw new DomainException('Only an active ride can be shared.', 'booking_not_active', 409);
        $allowed = TrustedContact::where('user_id', $owner->id)->where('status', 'accepted')->whereIn('contact_id', $contactIds)->pluck('contact_id')->all();
        if (count($allowed) !== count(array_unique($contactIds))) {
            throw new DomainException('You can only share with trusted contacts who accepted.', 'not_a_trusted_contact');
        }
        $before = TripShare::where('booking_id', $b->id)->pluck('contact_id')->all();
        DB::transaction(function () use ($b, $owner, $allowed) {
            TripShare::where('booking_id', $b->id)->whereNotIn('contact_id', $allowed ?: [0])->delete();
            foreach ($allowed as $cid) TripShare::firstOrCreate(['booking_id' => $b->id, 'contact_id' => $cid], ['owner_id' => $owner->id]);
        });
        foreach (array_diff($allowed, $before) as $cid) {
            $this->notifier->notify($cid, 'trip.shared', ($owner->name ?? 'Your contact').' is sharing a ride with you',
                'Follow their tricycle live until they arrive.', ['booking_id' => $b->id]);
        }
        if ($allowed !== $before) Audit::log('trip.shared', $b, ['contacts' => count($allowed)]);
        return $allowed;
    }

    /** Auto-share for night rides (6 PM to 5 AM), if the passenger turned it on. */
    public function autoShare(Booking $b): void
    {
        $owner = User::find($b->passenger_id);
        $h = (int) now()->format('G');
        if (! $owner?->auto_share_night || ($h >= 5 && $h < 18)) return;
        $ids = TrustedContact::where('user_id', $owner->id)->where('status', 'accepted')->pluck('contact_id')->all();
        if ($ids && $b->isActive()) $this->share($b, $owner, $ids);
    }

    /** SOS: every accepted contact can follow the trip now, and is told. */
    public function onSos(Booking $b): void
    {
        $owner = User::find($b->passenger_id);
        $ids = TrustedContact::where('user_id', $b->passenger_id)->where('status', 'accepted')->pluck('contact_id')->all();
        foreach ($ids as $cid) TripShare::firstOrCreate(['booking_id' => $b->id, 'contact_id' => $cid], ['owner_id' => $b->passenger_id]);
        foreach ($ids as $cid) {
            $this->notifier->notify($cid, 'trip.sos', 'SOS from '.($owner?->name ?? 'your contact'),
                'They pressed SOS during a ride. The LazeePH safety monitor on duty was alerted. Open LazeePH to see where they are.', ['booking_id' => $b->id]);
        }
    }

    /** When a shared trip ends, tell the contacts how it ended. */
    public function onTripEnd(Booking $b, string $role = ''): void
    {
        $shares = TripShare::where('booking_id', $b->id)->pluck('contact_id');
        if ($shares->isEmpty()) return;
        $name = User::whereKey($b->passenger_id)->value('name') ?? 'Your contact';
        [$title, $body] = $b->status === 'completed' && $role === 'system'
            ? ["Check on {$name}", 'We lost contact with their driver and closed the ride. It may not have ended at '.($b->dest_address ?? 'the drop-off point').'. Call them to be sure.']
            : ($b->status === 'completed'
            ? ["{$name} arrived", 'Their ride ended at '.($b->dest_address ?? 'the drop-off point').'.']
            : ["{$name}'s ride ended", 'The ride was '.$b->status.' before arriving.']);
        foreach ($shares as $cid) $this->notifier->notify($cid, 'trip.share_ended', $title, $body, ['booking_id' => $b->id]);
    }

    /** Minutes a contact can still open a trip after it ended (to see how it ended, or follow up on an SOS). */
    public const AFTER_END_MINUTES = 15;

    /** What a contact sees: while the trip is active, and for a short time after it ends. */
    public function view(Booking $b, User $viewer): array
    {
        $share = TripShare::where('booking_id', $b->id)->where('contact_id', $viewer->id)->first();
        if (! $share || ! TrustedContact::where('user_id', $share->owner_id)->where('contact_id', $viewer->id)->where('status', 'accepted')->exists()) abort(404);
        $endedAt = $b->completed_at ?? $b->cancelled_at ?? $b->updated_at;
        $sosOpen = SosIncident::where('booking_id', $b->id)->whereIn('status', SosIncident::OPEN)->exists();
        if (! $b->isActive() && ! $sosOpen && $endedAt && $endedAt->lt(now()->subMinutes(self::AFTER_END_MINUTES))) abort(404); // open SOS: stays visible
        $b->loadMissing(['driver.user', 'driver.vehicle', 'city']);
        $owner = User::find($share->owner_id);
        if (! $share->last_viewed_at || $share->last_viewed_at->lt(now()->subMinutes(5))) {
            Audit::log('trip.share_viewed', $b, ['contact_id' => $viewer->id]);
            $share->update(['last_viewed_at' => now()]);
        }
        $live = $b->isActive();
        $d = $b->driver;
        return [
            'booking_id' => $b->id, 'reference' => $b->reference, 'status' => $b->status, 'live' => $live,
            'passenger' => ['name' => $owner?->name],
            'pickup' => ['lat' => $b->pickup_lat, 'lng' => $b->pickup_lng, 'address' => $b->pickup_address],
            'destination' => ['lat' => $b->dest_lat, 'lng' => $b->dest_lng, 'address' => $b->dest_address],
            'started_at' => $b->started_at?->toIso8601String(), 'completed_at' => $b->completed_at?->toIso8601String(),
            'driver' => $d ? $d->publicProfile() + ['verify_path' => '/verify/'.$d->verify_token,
                'location' => $live && $d->lat ? ['lat' => $d->lat, 'lng' => $d->lng, 'heading' => $d->heading,
                    'at' => $d->location_at?->toIso8601String(), 'stale' => ! $d->hasFreshLocation()] : null] : null,
            'sos_open' => SosIncident::where('booking_id', $b->id)->whereIn('status', SosIncident::OPEN)->exists(),
        ];
    }

    /** Trips shared with this user that are still going on. */
    public function sharedWith(User $viewer): array
    {
        $ownerIds = TrustedContact::where('contact_id', $viewer->id)->where('status', 'accepted')->pluck('user_id');
        return TripShare::with('booking')->where('contact_id', $viewer->id)->whereIn('owner_id', $ownerIds)->latest('id')->limit(10)->get()
            ->filter(fn ($s) => $s->booking && $s->booking->isActive())
            ->map(fn ($s) => ['booking_id' => $s->booking_id, 'name' => User::whereKey($s->owner_id)->value('name'), 'status' => $s->booking->status])
            ->values()->all();
    }

    private static function mask(string $phone): string
    {
        return strlen($phone) >= 8 ? substr($phone, 0, 4).'***'.substr($phone, -4) : '***'; // same as User::maskedPhone
    }

    public function overview(User $u): array
    {
        $row = fn (TrustedContact $c, User $who) => ['id' => $c->id, 'user_id' => $who->id, 'name' => $who->name, 'phone' => $who->maskedPhone(), 'status' => $c->status];
        // Someone you invited stays anonymous (masked number only) until they accept: typing a number must not reveal whose it is.
        $mine = fn (TrustedContact $c) => $c->status === 'accepted' ? $row($c, $c->contact)
            : ['id' => $c->id, 'user_id' => null, 'name' => null, 'phone' => self::mask((string) ($c->phone ?? $c->contact?->phone)), 'status' => $c->status];
        $this->claimInvites($u);
        return [
            'auto_share_night' => (bool) $u->auto_share_night,
            'contacts' => TrustedContact::with('contact')->where('user_id', $u->id)->get()->map($mine)->values(),
            'requests' => TrustedContact::with('user')->where('contact_id', $u->id)->where('status', 'pending')->get()->map(fn ($c) => $row($c, $c->user))->values(),
            'following' => TrustedContact::with('user')->where('contact_id', $u->id)->where('status', 'accepted')->get()->map(fn ($c) => $row($c, $c->user))->values(),
            'shared_with_me' => $this->sharedWith($u),
            'max' => self::MAX_CONTACTS,
        ];
    }
}
