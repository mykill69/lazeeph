# frame.md - LazeePH spatial film, VERTICAL 9:16 cut (design truth)

**1080x1920** (TikTok, Reels, Stories, Shorts), rendered at **60fps**, 63.273s, 8 scenes, narrated (v2, 2027-01-02).
Light, crisp LazeePH UI floating in a warm cream 3D space; one night scene (SOS). The phone is an **iPhone-style
device** (`.kit-iphone`, no logo). An app ad that walks through the real screens: Home -> Sakay -> SOS -> Pabakal ->
Padala -> iLista -> lockup. Content per scene lives in each STORYBOARD.md block; this file is the LOOK and the shared
rules.

## Tokens (from the app's own stylesheet, web/tailwind.config + src/index.css - never invent colors)

| Role | Value |
|---|---|
| canvas / paper (ground) | `.kit-ground` = radial `#FFFAF3` -> `#FFF4E2` -> `#FBE2C2` |
| night ground (s04 only) | `.kit-ground-night` = radial `#3B2415` -> `#1A0F09` |
| card / surface, well | `#FFFFFF`, `#F3F4F6` |
| ink / ink-soft / ink-faint | `#2B170C` / `#5A3A26` / `#7D6250` |
| accent (ONE accent) | LazeePH orange `#EE6A12` (deep `#C24B06`, 50 `#FFF1DF`); hero gradient = the app's `.hero-brand` |
| sun | `#F7931E` / `#FFB627` - the "SOON" tag and illustration highlights only |
| sos | `#D92D20` (s04 only) |
| routes | rider/driver leg `#4A2511`, customer/trip leg `#EE6A12` (dashed, like the app) |
| store pins | `#4A2511` (no blue UI in the film) |
| padala | same orange `#EE6A12` - there is NO violet Padala accent any more |
| success | `#067647` |
| spring ease (CSS) | `cubic-bezier(0.34, 1.56, 0.64, 1)` |

Bans: emoji, neon glow, purple/violet anything, blue UI, colored left-border cards (except the app's own priority
bars in iLista rows), circular spinners (use a shimmer sweep), stock people, "John Doe", hard cuts, empty frames, any
Apple logo or real brand logo (Grab, Jollibee, Gaisano, etc.). Never the words CTRAMO or "city emergency team".
Data is fictional: passenger "Liza", driver "Ramon Villanueva" (plate `KAB 4821`, Body #212), stores "Inasal sa
Plaza", "Tita Mely's Bakeshop", "Bautista Hardware", hand-over code `4827`, contact "Nanay".

## Type

Nunito only (the app's font), variable 200-1000, shipped at `assets/fonts/nunito.woff2`. Every scene declares, inside
its template:

```css
@font-face { font-family: 'Nunito'; font-weight: 200 1000; src: url('assets/fonts/nunito.woff2') format('woff2'); }
```

Film text classes (kit): `.kit-eyebrow` 28px/700 caps brand-deep orange, `.kit-h1` 92px/700 (may go 76-110px), `.kit-h2` 40px/500,
`.kit-chip` 28px/700. Lockup wordmark `.kit-word` 150px/700. Never below 26px for film-level text. Text inside product
UI uses the UI's real sizes, scaled with `.kit-zoom`. **All film copy is exactly as written in the storyboard blocks
(Taglish).** The voiceover is English; headlines land on the spoken words. Headlines sit in the left or right third, 120px+ from the frame edge, never over the phone.

## Shared kit - `assets/kit.css` + `references/snippets.html`

Every scene links it inside its template: `<link rel="stylesheet" href="assets/kit.css">`. Copy markup from the
snippets file; never restyle a kit class inside a scene. Base: `.kit-ground`, `.kit-ground-night`, `.kit-grain`,
`.kit-zoom`, `.kit-chip`, `.kit-ring`, `.kit-ck`, `.kit-shimmer`, `.kit-h1/.kit-h2/.kit-eyebrow`.
LazeePH: `.kit-mark` (+ `assets/lazee-mark.png`), `.kit-word`, `.kit-iphone` (+ `-bezel -screen -sb -island -view -hi`),
`.kit-card`, `.kit-avatar`, `.kit-plate`, `.kit-btn-brand`, `.kit-btn-sos` (+ `.kit-sos-fill`), `.kit-field`,
`.kit-store-n`, markers `.kit-trike .kit-store-pin .kit-customer .kit-pickup .kit-dest .kit-sos-pin`, `.kit-map`
(`assets/map-town.svg`), `.kit-route`.

- **Scaling UI:** wrap a component in `<div class="kit-zoom" style="--z:2.6">`. CSS zoom re-lays out at the bigger
  size, so text stays sharp. **Never** scale UI up with `transform: scale(>1)` or by pushing it toward the camera
  past its authored size. Author each piece at the size it has in its closest shot; the camera only ever shrinks it.
- **The phone:** author it at the zoom of its closest shot (usually `--z:1.15`, ~495x1017px). The screen is a leaf
  (overflow:hidden): screen changes are opacity/x tweens on leaves inside `.kit-iphone-view`.

## Assets (reference them ROOT-RELATIVE as `assets/...` from a scene - never `../assets/`)

| File | What | Native px |
|---|---|---|
| `lazee-mark.png` / `lazee-word.svg` | the LazeePH app icon (sloth) / wordmark | 200+ / vector |
| `captures/home.png` | Home: Sakay, Pabakal, Padala / Kaon SOON, iLista, Deals tiles (real capture, 2027-01) | 1170x2289 (3x of 390x763) |
| `captures/sakay.png` | Sakay: map + "Maayong aga, Liza", Ride now / Book for later, Tricycles near you · 4 online | 1170x2289 |
| `captures/sakay-plan.png` | route to Kabankalan Public Market + fare plan | 1170x2289 |
| `captures/pabakal.png` | Pabakal: orange hero, Buy from / Deliver to, Shopping list (2 items) | 1170x2289 |
| `captures/padala.png` | Padala: orange hero, pickup / deliver, item-type chips, Package info | 1170x2289 |
| `captures/ilista.png` | iLista Today: Today at a glance, Important now: Electric bill | 1170x2289 |
| `captures/ilista-tasks.png` | iLista Tasks: 4 to do (plumber 10:00, Ana 4:30, Electric bill ₱1,850 High, group project Urgent) | 1170x2289 |
| `captures/assistant.png`, `prioritize.png`, `deals.png` | Assistant, suggested order, deals (not used in v2) | 1170x2289 |
| `captures/old-2026-12/` | the v1 captures - never use | - |
| `art/art-{sakay,pabakal,padala,ilista,kaon,deals,hotlines}.svg` | the app's service illustrations (components/illustrations.tsx) | vector |
| `map-town.svg` | stylized fictional town map | 2400x1600 vector |
| `audio/voice-promo.wav`, `audio/bgm-promo.wav` | the narration + the ducked music bed, 63.273s each | - |

Home tile centres in home.png (1x view coords): Sakay (70,200), Pabakal (195,200), Padala (320,200), Kaon (70,302),
iLista (195,302), Deals (320,302); circles 58px. Display a capture at or below 3x of 390 wide.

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
- Move the camera by tweening `#<id>-cam` (inverse transform). Set `transformOrigin` on the cam to the orbit point.
- **Flattening traps:** `opacity < 1`, `filter`, `overflow:hidden`, `clip-path` or `mix-blend-mode` on any ancestor
  that holds 3D children flattens the 3D. Put those only on leaf elements.
- Depth of field: far layers get a static `filter: blur(4-10px)` on the leaf.
- Constant life: `#<id>-drift` carries a slow drift for the whole scene (2-3% scale breathing, 1-2deg orbit, `sine.inOut`).
- Layered shadow on every floating panel: `box-shadow: var(--float)`.

## Smoothness law (60fps)

1. Animate only `x, y, z, rotationX/Y/Z, scale, opacity` (+ a rare `filter` blur, `clipPath` reveal,
   `strokeDashoffset` draw, one `color` swap). Never `width/height/top/left/margin/box-shadow/font-size`.
2. Eases: `back.out(1.4-1.8)` for landings; `expo.out` / `power3.out` for arrivals; `power2.inOut` / `expo.inOut` /
   `sine.inOut` for camera legs. **No linear**, no `steps()`, no snap/roundProps/Math.round. Text that must clear
   leaves with `power2.in` and is gone BEFORE the next arrival starts.
3. Camera legs overlap 0.15-0.3s; never shorter than 0.6s.
4. Seekable and deterministic: one paused timeline, `fromTo` with explicit starts, `immediateRender: false` on every
   later `fromTo` of the same property, no `Math.random`, no clocks, no CSS transitions/animations.
5. `will-change: transform` on moving layers; `force3D: true` in 3D tweens.
6. Beat grid: **110 BPM, beat = 0.5455s, bar = 2.1818s.** Beat `n` of a scene is at `n * 0.5455` scene-time. Taps,
   pops, stamps and screen swaps land on beats.

## Seams - the exact frames both neighbours render

Each seam is one shared picture, held ~0.1s by both sides, locked with a 2D plate OUTSIDE the rig. While a plate
shows, ONLY the plate shows (hide the rig under an end plate; keep the in-rig copy hidden until a start plate hands off).

| Seam | Time (film) | Shared frame |
|---|---|---|
| s08-close -> s01-hook (loop) | 63.273 / 0.000 | **Mark pose:** `.kit-ground` + `assets/lazee-mark.png` 200x200 at left 440, top 860, radius 48px, `box-shadow: var(--float)`, flat. Nothing else. |
| s01-hook -> s02-home | 5.455 | **Phone plate:** `.kit-ground` + the iPhone (`--z:1`, 430x884) showing `captures/home.png`, status bar `--sb:linear-gradient(90deg,#D8590A,#C65008 50%,#B44707); --sb-ink:#fff`, flat, outer box left 325, top 760. Nothing else. |
| s02-home -> s03-sakay | 12.000 | **Solid** `#EE6A12` (an orange disc grows from the Sakay tile). |
| s03-sakay -> s04-sos | 22.909 | **Solid** `#1A0F09` (the camera dives into the phone's Dynamic Island). |
| s04-sos -> s05-pabakal | 31.636 | **Solid** `#FFFFFF` (the camera pushes into the white safety-monitor card). |
| s05-pabakal -> s06-padala | 39.273 | **Whip pan:** `.kit-ground` only for the last 2 frames of s05 and the first 2 of s06; content streaks out LEFT, new content streaks in FROM THE RIGHT (`expo.out`). |
| s06-padala -> s07-ilista | 45.818 | **Solid** `#EE6A12` (an orange disc grows from the Padala drop pin; s07 shrinks it onto the iLista header). |
| s07-ilista -> s08-close | 53.455 | **Solid** `#EE6A12` (an orange disc grows from the reminder banner; s08 shrinks it into the mark tile). |

`.kit-grain` sits on top of every scene for its whole duration (static).


## VERTICAL CUT - these rules override anything above that assumes 1920x1080

- Canvas 1080x1920. The scene starter's `#root` must be `width:1080px; height:1920px`, and its `data-width="1080" data-height="1920"`.
- **Safe zones (social apps put their buttons and captions here):** keep ALL text and key UI out of the bottom 380px
  (y > 1540) and the right 140px (x > 940). The top 120px is for the platform's header: nothing important there either.
- **Bands:** TOP BAND y 150-640 = eyebrow + headline (+ h2). MIDDLE/LOWER BAND y 640-1540 = phone, cards, map, chips.
  The phone usually sits centered or slightly left, bottom edge may run past y 1540 (it is not text).
- **Vertical size law:** eyebrow 32px, h1 84px/1.04 (2-3 lines OK, left-aligned at x 90, max width 860), h2 44px,
  chips 34px. Override the kit sizes inside your scene's own prefixed class (e.g. `.s03-sakay-copy .kit-h1 { font-size:84px }`),
  never by editing kit.css. Nothing film-level below 32px.
- **Phone size:** author at `--z:1.25` (~537x1105) for its closest shot; the camera only shrinks it.
- **Map floors** cover the middle/lower band edge to edge (the floor can be wider than the frame).
- Everything else (camera, smoothness law, beat grid, solids, whip-pan direction, tokens, copy) is unchanged.

## The spine

The **dashed route line** (app-style, round dots) travels through every scene: the Sakay trip route, the SOS
signal line from phone to the safety-monitor card, the Pabakal store -> rider -> home legs, the Padala pickup -> drop
leg, and in s08 it draws the underline under "Sakay · Pabakal · Padala · iLista". iLista (s07) carries the iPhone thread. Second thread: the iPhone.
