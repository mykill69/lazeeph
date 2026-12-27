<?php

namespace App\Http\Controllers\Api;

use App\Models\Booking;
use App\Models\TrustedContact;
use App\Services\TripSharing;
use Illuminate\Http\Request;

/** Share my ride: trusted contacts, choosing who follows a trip, and the live view a contact opens. */
class TrustedContactController extends Controller
{
    public function __construct(private TripSharing $sharing) {}

    public function index(Request $request)
    {
        return $this->sharing->overview($request->user());
    }

    public function store(Request $request)
    {
        $d = $request->validate(['phone' => 'required|string|max:20']);
        $this->sharing->invite($request->user(), $d['phone']);
        return response()->json(['message' => 'If that number has a LazeePH account, they will get your request. They show up here once they accept.']
            + $this->sharing->overview($request->user()), 202);
    }

    public function respond(Request $request, TrustedContact $contact)
    {
        $d = $request->validate(['accept' => 'required|boolean']);
        $this->sharing->respond($contact, $request->user(), $d['accept']);
        return $this->sharing->overview($request->user());
    }

    public function destroy(Request $request, TrustedContact $contact)
    {
        $this->sharing->remove($contact, $request->user());
        return $this->sharing->overview($request->user());
    }

    public function settings(Request $request)
    {
        $d = $request->validate(['auto_share_night' => 'required|boolean']);
        $request->user()->forceFill($d)->save();
        return $this->sharing->overview($request->user());
    }

    public function share(Request $request, Booking $booking)
    {
        $d = $request->validate(['contact_ids' => 'present|array|max:'.TripSharing::MAX_CONTACTS, 'contact_ids.*' => 'integer']);
        return ['shared_with' => $this->sharing->share($booking, $request->user(), $d['contact_ids'])];
    }

    public function shared(Request $request)
    {
        return ['trips' => $this->sharing->sharedWith($request->user())];
    }

    public function follow(Request $request, Booking $booking)
    {
        return ['trip' => $this->sharing->view($booking, $request->user())];
    }
}
