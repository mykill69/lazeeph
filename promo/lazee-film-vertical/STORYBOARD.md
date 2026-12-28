---
format: 1080x1920 (vertical cut)
duration: 57.818s
message: "KLIK: book a safe tricycle, get things bought, or send anything in Kabankalan, from one app."
arc: Hook -> Home (one app, three services) -> Sakay -> Night safety + SOS -> Pabakal -> Padala -> Lockup -> loop
audience: Kabankalan City residents - students, commuters, families, small shops (Facebook / YouTube / event screens)
mode: autonomous
---

# KLIK - spatial product film (v1, VERTICAL 9:16 cut)

## Decisions

- **Message / audience / arc:** an app ad that walks through the real KLIK screens. Tagalog/Taglish on-screen copy.
- **Format:** 1920x1080, 60fps, 57.818s. No voiceover (no TTS key in this session); the words are on screen.
  Music bed 110 BPM + light UI SFX.
- **Beat grid (fixed):** 110 BPM, beat 0.5455s, bar 2.1818s. Every seam sits on a bar or half-bar line.
- **The spine:** the app's dashed route line (see frame.md). Second thread: the iPhone.
- **Camera:** one CSS-3D world per scene, perspective 1866px. Constant 2-3% drift. Seams per frame.md.
- **Brand (from source):** KLIK blue #1F4FD8, orange dot #F7931E, ink #111418, Instrument Sans. Mark `assets/klik-mark.svg`.
- **Truthfulness:** only real features: Sakay booking, accredited drivers with Verify, SOS to the city emergency team
  (CTRAMO), Pabakal multi-store lists (one box per store, cash on delivery, rider pays and sends the receipt),
  Padala (sizes, 4-digit hand-over code), Kaon "Soon".
- **Held frame:** the lockup holds still ~1.4s.
- **Loop:** frame 0 = last frame = the Mark pose (frame.md).

## Vertical cut (2026-12-26)

User: "this video wil be posted in social media too" / "yes. all social media to gain popularity for the app". Same
scenes, copy, beats, seams and music as the 16:9 film; only the LAYOUT changes. World x/y numbers in the blocks below
are for 16:9 - re-place every object for 1080x1920 using frame.md "VERTICAL CUT": headline in the top band, phone and
action in the middle/lower band, nothing important in the bottom 380px or right 140px. Per scene:
- s01: mark centered (Mark pose) -> rises to y -560 (top band) while the headline lands under it; the phone rises from
  the bottom into the Phone plate (left 325, top 760).
- s02: phone centered low; the three tiles pop out ABOVE the phone in a row across the middle band (y ~ 640-900);
  Kaon + chip under the row at the left, never over the phone; headline in the top band.
- s03: map floor across the middle/lower band; passenger pin upper-right of the floor; phone lower-right (partly off the
  right edge is fine, it is not text) ; the driver card flies out to the middle-left; chips under the h2 in the top band.
- s04: phone lower-left; responder card middle-right, slightly over the phone's right edge in front of it; headline top.
- s05: headline top; phone lower-right; the three store cards cascade down the left/middle; map phase fills the lower 2/3.
- s06: headline top; phone lower-left; size chips middle-right; map + parcel lower band; code card middle.
- s07: lockup STACKED: mark (200px) centered, "KLIK" under it, then "Sakay · Pabakal · Padala" + dashed underline,
  then the Kaon chip, then "Para sa Kabankalan." - all centered, within y 560-1400.

## Locked

- 2026-12-26, user: "...make it like an expert style of video like what they do to advertise an application. go" -
  build authorized without a review round; later asks: "make the mobile phone an iPhone" (in the video), "this is a
  system walk-through right? but like an advertisement". Times below are SCENE-LOCAL seconds. Beat n = n x 0.5455s.

## Frame 1 - Hook

- scene: the K mark wakes up, the headline lands, the mark flips away and the iPhone rises into the centered phone plate.
- duration: 5.4545s (2.5 bars)
- status: planned
- src: compositions/s01-hook.html

World: `.kit-ground`; K mark (`assets/klik-mark.svg`, 160px, `.kit-mark`) at world center; headline group at
world x -420 (left of center), z 0; iPhone (`--z:1`, home.png) starting at y +900, z -300, rotationX 35.
**Seam in (t=0):** Mark pose (frame.md) - owns the loop with s07.
**Seam out (t=5.4545):** Phone plate (frame.md).

1. 0.00-0.10 hold the Mark pose (plate).
2. 0.10-1.64: the mark lifts (z +120, rotationY 0 -> -18, `power3.out`) and slides to world x +420 while the eyebrow
   "KABANKALAN CITY" and h1 "Isang KLIK lang." arrive word by word on beats 1-3 (0.55, 1.09, 1.64) at x -620 -> left,
   `expo.out` 0.7s each. A dashed blue route draws under the headline (strokeDashoffset, 0.9s) on beat 2.
3. 1.64-2.73: h2 "Sakay. Pabakal. Padala." lands on beat 4 (2.18) under the h1.
4. 2.73-3.82: text leaves (`power2.in` 0.4s, gone by 3.2); the mark flips (rotationY -> -90) and shrinks away
   (z -400) while the iPhone rises from below on beat 6 (3.27): y 900 -> 0, rotationX 35 -> 0, z -300 -> 0,
   `expo.out` 1.3s; camera dolly z 0 -> 60 -> 0 `power2.inOut`.
5. 4.6-5.35: settle exactly into the Phone plate pose; plate on at 5.33, hold to 5.4545.

## Frame 2 - Home: one app, three services

- scene: on the Home screen, the three live service tiles lift out of the phone in 3D and get labels; Kaon stays greyed
  with SOON; then a blue disc grows from Sakay and fills the frame.
- duration: 7.6364s (3.5 bars)
- status: planned
- src: compositions/s02-home.html

World: iPhone (`--z:1.15`, home.png, `--sb:#1F4FD8; --sb-ink:#fff`) at world 0,0; three film tiles (200px #EEF3FF
circles with `art-sakay/pabakal/padala.svg` at 150px, label 34px/700 under) that start EXACTLY over the screen's
tiles (Sakay cx70 cy194 etc., scaled to the phone's zoom) and fly out to z +260 in an arc row above-left of the phone;
a 4th smaller tile Kaon (`art-kaon.svg`, 60% opacity, grayscale via a leaf `filter`) with an orange "SOON" tag.
Headline right third: h1 "Isang app." / h1 "Tatlong serbisyo." (two lines).
**Seam in:** Phone plate. **Seam out (t=7.6364):** Solid #1F4FD8.

1. 0.00-0.10 hold the plate; hand off to the in-rig phone (zoom 1 -> 1.15 equivalent via camera dolly, NOT scale).
2. 0.10-2.18: camera orbits rotationY 0 -> -14 and slides the phone to world x -260 (`power2.inOut` 1.8s).
   h1 lines arrive on beats 2 and 3 (1.09, 1.64), right third.
3. 2.18-4.36: tiles pop out on beats 4, 5, 6 (2.18 Sakay, 2.73 Pabakal, 3.27 Padala): z 0 -> 260, `back.out(1.6)`
   0.7s; each gets its label. Kaon lifts on beat 7 (3.82) only to z 120, with the "SOON" tag pop and chip
   "Kaon - malapit na" (kit-chip) beside it.
4. 4.36-6.0: the other tiles and Kaon recede (z -200, opacity 0.0 by 6.0, `power2.in`), headline leaves by 5.6;
   camera pushes toward the Sakay tile (`expo.inOut` 1.4s).
5. 6.0-7.5: a #1F4FD8 disc grows from the Sakay tile center (scale 0.1 -> 30 on a 2D plate disc outside the rig,
   `expo.in` 1.2s) to cover the frame by 7.25; hold solid to the end.

## Frame 3 - Sakay

- scene: a far barangay road with a lone passenger pin; "Walang dumadaang tricycle?"; the booking on the phone finds a
  driver; a KLIK trike drives the dashed route to the passenger; the driver card + accreditation proof pops out.
- duration: 10.9091s (5 bars)
- status: planned
- src: compositions/s03-sakay.html

World: map floor `.kit-map` (2400x1600) rotationX 60, z -300, centered under the cam; route SVG on it (same transform);
passenger pin (`.kit-customer`, kit-zoom 2.6) at map (2300, 300) on the far barangay road (top right of the map);
trike marker (`.kit-trike`, kit-zoom 2.2) starting at map (300, 720) on the highway; dashed route #16181B along the
highway then up the barangay road to the passenger. iPhone (`--z:1.15`) standing at world x +560, z +120, rotationY
-12, its screen a rebuilt Sakay screen: white status bar, top half a crop of map-town.svg with the trike and pickup pin,
bottom sheet `.kit-card` "Driver on the way / Arriving at your pickup / 3 min" + driver row (from the snippet). The
driver card snippet (`--z:1.6`) also exists as a separate 3D card that flies out of the phone.
Headline left third. **Seam in:** Solid #1F4FD8. **Seam out (t=10.9091):** Solid #0B1020.

1. 0.00-0.10 hold blue; 0.10-0.60 the blue plate shrinks to a disc and fades (`power2.inOut`) revealing the map from a
   high, close angle on the lone passenger pin (pulse ring).
2. 0.55-2.73: eyebrow "SAKAY", h1 "Walang dumadaang tricycle?" (beats 1-2); camera cranes back over the map
   (`power2.inOut` 2.4s).
3. 2.73-5.45: h1 swaps (old out `power2.in` by 3.0) to "I-book sa KLIK." on beat 6 (3.27); the phone slides in
   (x +1400 -> +560, `expo.out` 1.0s) on beat 6; the route draws from trike to passenger (strokeDashoffset 1.6s) and
   the trike drives it (keyframe array along the route points, `power2.inOut` 2.6s, from beat 7).
4. 5.45-8.73: the driver card flies out of the phone toward camera (z +260, `back.out(1.5)`) on beat 10 (5.45);
   chip ok "CTRAMO-accredited na driver" (check icon) lands on beat 12 (6.55); chip brand "Verify bago sumakay"
   on beat 13 (7.09). h2 under the h1: "Kahit malayo sa kalsada." on beat 11 (6.0).
5. 8.73-10.9: text and card leave by 9.4; camera dives into the phone's Dynamic Island (z push `expo.in` 1.3s);
   a #0B1020 plate covers the frame by 10.75; hold to end.

## Frame 4 - Night safety + SOS

- scene: night. The trip continues on a dark map; "Pauwi nang gabi?"; the SOS button is held, a pulse travels the
  dashed line to the CTRAMO responder card: "Help has been alerted".
- duration: 8.7273s (4 bars)
- status: planned
- src: compositions/s04-sos.html

World: `.kit-ground-night`; the map floor again but dimmed (a leaf `filter: brightness(.35) saturate(.6)` on the map
image), route #2563EB glowing-free (no glow - just the solid dashed line), trike marker mid-route; iPhone (`--z:1.15`)
at world x -380, z +80, rotationY 10, screen: dark-mode-free real layout = white card on top of the dimmed map with the
SOS snippet (`.kit-btn-sos`, help text) at the bottom; responder card (`.kit-card`, `--z:1.6`) at world x +520, y -60,
z 0: header row `.kit-sos-pin` + "City emergency team · CTRAMO", line "Help has been alerted", then 3 chips:
"Live location", "Driver ID", "Plate number". Dashed #D92D20 line phone -> card (the spine).
Headline: top-left/right third, white (`.kit-night-text`). **Seam in:** Solid #0B1020. **Seam out:** Solid #FFFFFF.

1. 0.00-0.10 hold #0B1020; 0.10-0.70 plate fades revealing the night map (camera already moving, `power2.out`).
2. 0.55-2.18: eyebrow "LIGTAS SA GABI", h1 "Pauwi nang gabi?" beats 1-2; h2 "Para sa estudyante at pasahero."
   beat 3 (1.64).
3. 2.18-4.36: h1 swaps to "Legit ang driver." (beat 4); the SOS fill sweeps (`.kit-sos-fill` scaleX 0 -> 1, 1.5s
   `power1.inOut`, from beat 5 = 2.73); a ring pulses from the button on beat 8 (4.36).
4. 4.36-6.55: the red dashed line draws phone -> card (0.8s) and a dot travels it; the card lands `back.out(1.6)` on
   beat 9 (4.91); h1 swaps to "May SOS sa bawat biyahe." on beat 9; chips pop on beats 10, 11, 12.
5. 6.55-8.73: text leaves by 7.2; camera pushes into the white card (`expo.in` 1.2s); #FFFFFF plate full by 8.6.

## Frame 5 - Pabakal

- scene: the Pabakal screen; three store cards with their own "What to buy" lists fan out around the phone; dashed
  routes connect store pins -> a rider -> home; "Ipabili, kahit sa iba't ibang tindahan."
- duration: 9.8182s (4.5 bars)
- status: planned
- src: compositions/s05-pabakal.html

World: iPhone (`--z:1.15`, pabakal.png, `--sb:#fff; --sb-ink:#111418`) at world x +420, rotationY -10; three store-list
cards (snippet "PABAKAL" block, `--z:1.6`): 1 Inasal sa Plaza (2 pcs chicken inasal / 2 extra rice), 2 Tita Mely's
Bakeshop (10 pcs pan de sal / 1 ensaymada), 3 Bautista Hardware (1 kilo pako / 1 martilyo), staggered in depth on the
left side (x -560..-180, z -200..+160). Below them on a small map floor (map-town.svg crop, rotationX 62) three
`.kit-store-pin`s, a `.kit-trike`, and a `.kit-customer`; dashed #16181B store -> store legs, #2563EB last leg to the customer.
Headline top-left. **Seam in:** Solid #FFFFFF. **Seam out:** Whip pan left (frame.md).

1. 0.00-0.10 hold white; 0.10-0.75 white plate fades to reveal the phone already turning (`power2.out`).
2. 0.55-2.18: eyebrow "PABAKAL", h1 "Ipabili, kahit sa" / "iba't ibang tindahan." beats 1-3.
3. 2.18-4.91: store cards deal out of the phone on beats 4, 5, 6 (`back.out(1.5)` 0.7s), each with its number badge.
4. 4.91-7.64: camera cranes down to the map floor; routes draw store1 -> store2 -> store3 (#16181B) then -> customer
   (#2563EB) on beats 9-13; the trike follows. h2 "Di mo na kailangang lumabas." beat 10; chip "Cash on delivery"
   beat 12; chip "Bayad pagdating · may resibo" beat 13.
5. 7.64-9.82: text leaves by 8.6; everything whips out left (x -2400, `power2.in` 0.45s, from 9.30); last 2 frames
   ground only.

## Frame 6 - Padala

- scene: a parcel (CSS cube with an orange tape stripe and a small K mark) is picked up and carried along the dashed
  route to the receiver; size choices and the 4-digit hand-over code prove the flow.
- duration: 8.7273s (4 bars)
- status: planned
- src: compositions/s06-padala.html

World: iPhone (`--z:1.15`, padala.png, `--sb:#fff; --sb-ink:#111418`) at world x -460, rotationY 12; map floor
(rotationX 62) with `.kit-pickup` at left and `.kit-dest` at right, dashed #2563EB route between them; the parcel cube
(160px, frame snippet) rides the route; three size chips (Small / Medium / Large with the app's descriptions, the
selected one with a 3px violet-700 border) stacked at world x +520; a code card `.kit-card` "Hand-over code" with
"4 8 2 7" in 64px/700 tabular digits.
Headline top-right. **Seam in:** Whip pan (enter from the right). **Seam out:** Solid #1F4FD8.

1. 0.00-0.04 ground only; 0.04-0.60 content streaks in from the right (`expo.out`).
2. 0.55-2.18: eyebrow "PADALA" (violet-700 text on this scene only), h1 "Ipadala ang kahit ano." beats 1-2;
   h2 "Gamit, produkto o materyales." beat 3.
3. 2.18-4.91: size chips pop on beats 4, 5, 6; the Medium chip gets selected (border + check) on beat 7 (3.82); the
   parcel drops onto the pickup pin `back.out(1.8)` on beat 8 (4.36).
4. 4.91-7.09: the parcel rides the route to the drop (`power2.inOut` 2.0s), route drawing ahead of it; the code card
   lands on beat 12 (6.55) (`back.out(1.6)`), and chip ok "Sigurado ang abot" (check icon) pops beside it on beat 13 (7.09).
5. 7.09-8.73: text leaves by 7.6; a #1F4FD8 plate grows from the drop pin (disc scale, `expo.in` 1.1s), full by 8.6.

## Frame 7 - Lockup

- scene: the blue frame shrinks into the K mark tile; wordmark "KLIK" and the service line land; the dashed route
  draws an underline; Kaon "malapit na"; hold; then everything clears to the Mark pose (loop).
- duration: 6.5455s (3 bars)
- status: planned
- src: compositions/s07-close.html

World: `.kit-ground`; K mark at center; wordmark `.kit-word` "KLIK" right of the mark; line `.kit-h2` (ink, 44px/700)
"Sakay · Pabakal · Padala" under it with a dashed #1F4FD8 underline; chip "Kaon · malapit na" with the orange SOON
tag style; h2 "Para sa Kabankalan." under all.
**Seam in:** Solid #1F4FD8. **Seam out (t=6.5455):** Mark pose (frame.md) = s01 frame 0.

1. 0.00-0.10 hold blue; 0.10-1.09: the blue plate becomes the mark: a 2D blue rounded rect shrinks from full frame
   to 160x160 radius 38 at the mark position (scale + borderRadius via a leaf clipPath inset round, `expo.inOut`),
   handing off to the real mark image at 1.09 (beat 2), which moves left to world x -260 (`power3.out`).
2. 1.09-2.73: "KLIK" lands beat 2 (1.09) `back.out(1.5)`; "Sakay · Pabakal · Padala" beat 3 (1.64); underline draws
   beat 4 (2.18); chip "Kaon · malapit na" beat 5 (2.73); h2 "Para sa Kabankalan." beat 6 (3.27).
3. 3.27-4.7: HOLD still (drift only).
4. 4.7-6.44: everything except the mark leaves (`power2.in` 0.5s, gone by 5.3); the mark returns to center and
   flattens into the exact Mark pose by 6.35 (`power2.inOut`); plate on at 6.43, hold to 6.5455.
