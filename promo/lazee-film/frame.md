# frame.md - LazeePH spatial film (design truth)

1920x1080, rendered at **60fps**, 63.273s, 8 scenes, narrated (voice-promo.wav + bgm-promo.wav, pre-mixed).
Light, crisp LazeePH UI floating in a warm cream 3D space; one night scene (SOS). The phone is an **iPhone-style
device** (`.kit-iphone`, no logo). An app ad that walks through the real screens:
Home -> Sakay -> SOS + share ride -> Pabakal -> Padala -> iLista -> lockup.
Content per scene lives in each STORYBOARD.md block; this file is the LOOK and the shared rules.

## Tokens (from the app's own stylesheet, web/tailwind.config.ts + src/index.css - never invent colors)

| Role | Value |
|---|---|
| canvas / paper (ground) | `#FFF4E2` (`.kit-ground` = radial `#FFFAF3` -> `#FFF4E2` -> `#FBE2C2`) |
| night ground (s04 only) | `.kit-ground-night` = radial `#3B2415` -> `#1A0F09` |
| card / surface, well | `#FFFFFF`, `#F3F4F6`; app hairline `#F0E6DA` |
| ink / ink-2 / ink-3 | `#2B170C` / `#4A2511` / `#7A6252` |
| accent (ONE accent) | LazeePH orange `#EE6A12` (deep `#C24B06`, light `#F58A3D`, wash `#FFF1DF`) |
| hero fill (`.hero-brand`) | radial sun `rgba(255,182,39,.55)` + `linear-gradient(160deg, #F58A3D, #EE6A12 45%, #C24B06)` |
| sunshine | `#FFB627` (SOON tag, bill bar, art) ; `#8C5E00` text on its wash `#FFF4D6` |
| orange dot | `#F7931E` - the mark's spark and the "SOON" tag only |
| sos | `#D92D20` (s04 only) |
| routes | rider/driver leg `#4A2511`, customer/trip leg `#EE6A12` (dashed, like the app) |
| success | `#067647` |
| spring ease (CSS) | `cubic-bezier(0.34, 1.56, 0.64, 1)` |

**No violet, no blue UI.** Padala, Pabakal and iLista are orange like the rest of the app; store markers and store
numbers are `--brand-deep` `#C24B06`.

Bans: emoji, neon glow, purple-to-blue gradient, colored left-border film cards (the iLista bill row's yellow bar is
real app UI), circular spinners (use a shimmer sweep), stock people, "John Doe", hard cuts, empty frames, any Apple
logo or real brand (Grab, Jollibee, Gaisano, Coke...). **Never the words CTRAMO or "city emergency team"** (marketing
rule): safety copy is "every driver is verified", "SOS watched by a safety monitor on duty", "share your ride with
family". Riders are freelance: "the nearest free rider takes it" - no rider groups.
Data is fictional: passenger "Liza", driver "Ramon Villanueva" (plate `KAB 4821`, `KAB-D00031`, Body #212),
stores "Inasal sa Plaza", "Tita Mely's Bakeshop", "Bautista Hardware", contact "Nanay", code `4827`.

## Type

Nunito only (the app's font), variable, shipped at `assets/fonts/nunito.woff2`. Every scene declares, inside its
template:

```css
@font-face { font-family: 'Nunito'; font-weight: 200 1000; src: url('assets/fonts/nunito.woff2') format('woff2'); }
```

Film text classes (kit): `.kit-eyebrow` 28px/700 caps `#C24B06`, `.kit-h1` 92px/700 (may go 76-110px), `.kit-h2`
40px/500, `.kit-chip` 28px/700. Never below 26px for film-level text. Text inside product UI uses the UI's real sizes,
scaled with `.kit-zoom`. Plates use the mono stack (`ui-monospace, Consolas`). **All film copy is exactly as written
in the storyboard blocks (Taglish).** Headlines sit in the left or right third, 120px+ from the frame edge, never over
the phone.

## Shared kit - `assets/kit.css` + `references/snippets.html`

Every scene links it inside its template: `<link rel="stylesheet" href="assets/kit.css">`. Base: `.kit-ground`,
`.kit-ground-night`, `.kit-grain`, `.kit-zoom`, `.kit-chip`, `.kit-ring`, `.kit-ck`, `.kit-shimmer`,
`.kit-h1/.kit-h2/.kit-eyebrow`. LazeePH: `.kit-mark` (+ `assets/lazee-mark.png`), `.kit-word` (+ `assets/lazee-word.svg`),
`.kit-iphone` (+ `-bezel -screen -sb -island -view -safe -hi`), `.kit-card`, `.kit-avatar`, `.kit-btn-brand`,
`.kit-btn-sos` (+ `.kit-sos-fill`), `.kit-field`, `.kit-store-n`, markers `.kit-trike .kit-store-pin .kit-customer
.kit-pickup .kit-dest .kit-sos-pin`, `.kit-map` (`assets/map-town.svg`), `.kit-route`.

- **Status bars** (`--sb` / `--sb-ink`): Home `#C24B06`/white; Pabakal, Padala, iLista
  `linear-gradient(90deg,#F58A3D,#F37F2A 50%,#F89520)`/white; Sakay (map top) `#fff`/ink; night `#1E130B`/white.
- **Rebuilt app UI** (ported from web/src): the ActiveTrip plate card (caption "Plate number", 26px mono plate,
  "Tricycle · Body #212", art-sakay) + driver row (avatar, name, rating, round call `#FFF1DF`/`#C24B06` and chat
  buttons); the share-ride row (14px-radius `#FFF1DF` users icon); SizePicker (56px circles, chosen = hero fill);
  iLista task rows (ring tick, title, "Today · time · tag", High/Urgent pills); InAppBanner (ink `#2B170C`, 16px
  radius, `#F58A3D` dot, "Open" `#FFB27A`).
- **Scaling UI:** wrap a component in `<div class="kit-zoom" style="--z:1.6">`. Never scale UI up with
  `transform: scale(>1)` or push it toward the camera past its authored size.
- **The phone:** author it at `--z:1.15` (~495x1017px). The screen is a leaf (overflow:hidden): screen changes are
  opacity/x tweens on leaves inside `.kit-iphone-view`.

## Assets (reference them ROOT-RELATIVE as `assets/...` from a scene - never `../assets/`)

| File | What | Native px |
|---|---|---|
| `lazee-mark.png` / `lazee-word.svg` | the real app icon (sloth) and wordmark | 160 / vector |
| `captures/home.png` | Home: Sakay, Pabakal, Padala / Kaon SOON, iLista, Deals. 1x tile centres: row 1 cy 200 (cx 70/195/320), iLista cx 195 cy 302; header `#C24B06` | 1170x2289 (3x of 390x763) |
| `captures/sakay.png` | Sakay map + sheet ("Maayong aga, Liza", Ride now / Book for later, "Tricycles near you · 4 online" from 1x y 604) | 1170x2289 |
| `captures/sakay-plan.png` | route to Kabankalan Public Market + fare plan | 1170x2289 |
| `captures/pabakal.png` | Pabakal: hero, Buy from / Deliver to, Shopping list (box 1x x28-362, y352-514), fare card | 1170x2289 |
| `captures/padala.png` | Padala: hero, pickup / deliver, item-type chips, Package info, "The nearest free rider takes it" | 1170x2289 |
| `captures/ilista.png` | iLista Today: hero, Today at a glance, Important now: Electric bill | 1170x2289 |
| `captures/ilista-tasks.png` | iLista Tasks: 4 To do; Call the plumber / Pick up Ana / Electric bill High / Submit group project Urgent | 1170x2289 |
| `captures/{assistant,prioritize,deals}.png` | assistant chat, suggested order, deals | 1170x2289 |
| `captures/old-2026-12/` | superseded captures - do not use | - |
| `art/art-{sakay,pabakal,padala,ilista,kaon,deals,hotlines}.svg` | the app's service illustrations (illustrations.tsx) | vector |
| `map-town.svg` | stylized fictional town map | 2400x1600 vector |
| `audio/voice-promo.wav`, `audio/bgm-promo.wav` | narration (whole film) and the ducked bed, both 63.273s | - |

## The camera (one rig per scene, same lens everywhere)

```html
<div id="<id>-stage" class="clip" data-start="0" data-duration="<dur>" data-track-index="1"
     style="position:absolute; inset:0; perspective:1866px; perspective-origin:50% 50%;">
  <div id="<id>-drift" class="<id>-layer">          <!-- constant breath only -->
    <div id="<id>-cam" class="<id>-layer">          <!-- authored camera legs -->
      <!-- world objects: position:absolute; left:50%; top:50%; then gsap.set(x,y,z,rotationX/Y) -->
    </div>
  </div>
</div>
```

- 1866px perspective = 35mm lens on a 1920 frame. Never change it.
- Move the camera by tweening `#<id>-cam`. Set `transformOrigin` on the cam to the orbit point.
- **Flattening traps:** `opacity < 1`, `filter`, `overflow:hidden`, `clip-path` or `mix-blend-mode` on any ancestor
  that holds 3D children flattens the 3D. Put those only on leaf elements.
- Constant life: `#<id>-drift` carries a slow drift for the whole scene (2-3% scale breathing, 1-2deg orbit).
- Layered shadow on every floating panel: `box-shadow: var(--float)`.

## Smoothness law (60fps)

1. Animate only `x, y, z, rotationX/Y/Z, scale, opacity` (+ a rare `clipPath` reveal, `strokeDashoffset` draw).
2. Eases: `back.out(1.4-1.8)` for landings; `expo.out` / `power3.out` for arrivals; `power2.inOut` / `expo.inOut` /
   `sine.inOut` for camera legs. **No linear**, no `steps()`, no snap/rounding. Text that must clear leaves with
   `power2.in` and is gone BEFORE the next arrival starts.
3. Camera legs overlap 0.15-0.3s; never shorter than 0.6s.
4. Seekable and deterministic: one paused timeline, `fromTo` with explicit starts, `immediateRender: false` on every
   later `fromTo` of the same property, no `Math.random`, no clocks, no CSS transitions/animations.
5. **Narration is the clock.** Each line starts 0.45s into its scene (voice-schedule.json); visual beats land on
   the spoken words (times in each STORYBOARD block), on the 110 BPM grid where a word allows it.

## Seams - the exact frames both neighbours render

Each seam is one shared picture, held ~0.1s by both sides, locked with a 2D plate OUTSIDE the rig. While a plate
shows, ONLY the plate shows.

| Seam | Time (film) | Shared frame |
|---|---|---|
| s08-close -> s01-hook (loop) | 63.273 / 0.000 | **Mark pose:** `.kit-ground` + `assets/lazee-mark.png` 160x160 at left 880, top 460, radius 38px, `box-shadow: var(--float)`, flat. Nothing else. |
| s01-hook -> s02-home | 5.455 | **Phone plate:** `.kit-ground` + the iPhone (`--z:1`, 430x884) showing `captures/home.png` with `--sb:#C24B06; --sb-ink:#fff`, flat, outer box left 745, top 98. Nothing else. |
| s02-home -> s03-sakay | 12.000 | **Solid** full-frame `#EE6A12` (an orange disc grows from the Sakay tile). |
| s03-sakay -> s04-sos | 22.909 | **Solid** full-frame `#1A0F09` (the camera dives into the Dynamic Island). |
| s04-sos -> s05-pabakal | 31.636 | **Solid** full-frame `#FFFFFF` (the camera pushes into the white share-ride card). |
| s05-pabakal -> s06-padala | 39.273 | **Whip pan:** `.kit-ground` only for the last 2 frames of s05 and the first 2 of s06; content streaks out LEFT, new content streaks in FROM THE RIGHT. |
| s06-padala -> s07-ilista | 45.818 | **Solid** full-frame `#EE6A12` (an orange disc grows from the drop pin; s07 collapses it into the iLista header). |
| s07-ilista -> s08-close | 53.455 | **Solid** full-frame `#EE6A12` (an orange disc grows from the iLista header; s08 shrinks it into the mark tile). |

`.kit-grain` sits on top of every scene for its whole duration (static).

## The spine

The **dashed route line** (app-style, round dots) travels through every scene: the hook underline, the Sakay trip
route, the SOS signal line from phone to the safety-monitor card, the Pabakal store -> rider -> home legs, the Padala
pickup -> drop leg, and in s08 the underline under "Sakay · Pabakal · Padala · iLista". Second thread: the iPhone.
