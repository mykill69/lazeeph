<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\InboxController;
use App\Http\Controllers\Controller;
use App\Models\Announcement;
use App\Support\Audit;
use Illuminate\Http\Request;

/**
 * News, safety notices and deals sent to every passenger's Inbox in a city.
 * A city or business admin posts to their own city; a super admin may post to one city or to all.
 * Links are limited to paths inside the passenger app, so a notice can never point people to an outside site.
 */
class AnnouncementController extends Controller
{
    public function index(Request $request)
    {
        $user = $request->user();
        $q = Announcement::with(['city', 'author'])->latest('id');
        if (! $user->isSuperAdmin()) $q->where('city_id', $user->city_id);
        return ['announcements' => $q->limit(100)->get()->map->view(true)->values()];
    }

    public function store(Request $request)
    {
        $user = $request->user();
        $d = $request->validate([
            'kind' => 'required|in:'.implode(',', Announcement::KINDS),
            'title' => 'required|string|min:3|max:120',
            'body' => 'required|string|min:3|max:1000',
            'link_url' => ['nullable', 'string', 'max:300', 'regex:#^/ride(/[A-Za-z0-9/_\-]*)?(\?[A-Za-z0-9=&_\-]*)?$#'],
            'starts_at' => 'nullable|date',
            'ends_at' => 'nullable|date|after:now|after:starts_at',
            'city_id' => 'nullable|integer|exists:cities,id',
        ], ['link_url.regex' => 'The link must be a page in the passenger app, such as /ride/food.']);
        // Only a super admin can choose the city (or leave it empty for every city).
        $cityId = $user->isSuperAdmin() ? ($d['city_id'] ?? null) : $user->city_id;
        $a = Announcement::create([
            'city_id' => $cityId, 'kind' => $d['kind'], 'title' => trim($d['title']), 'body' => trim($d['body']),
            'link_url' => $d['link_url'] ?? null, 'starts_at' => $d['starts_at'] ?? null, 'ends_at' => $d['ends_at'] ?? null,
            'created_by' => $user->id,
        ]);
        InboxController::forgetCity($cityId);
        Audit::log('announcement.created', $a, ['kind' => $a->kind, 'city_id' => $cityId]);
        return response()->json(['announcement' => $a->load(['city', 'author'])->view(true)], 201);
    }

    /** Take a notice down now (kept for the record). */
    public function end(Request $request, Announcement $announcement)
    {
        $user = $request->user();
        abort_unless($user->isSuperAdmin() || $announcement->city_id === $user->city_id, 404);
        $announcement->update(['ends_at' => now()]);
        InboxController::forgetCity($announcement->city_id);
        Audit::log('announcement.ended', $announcement);
        return ['announcement' => $announcement->load(['city', 'author'])->view(true)];
    }
}
