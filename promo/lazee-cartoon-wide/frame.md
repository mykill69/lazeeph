# frame.md - LazeePH cartoon WIDESCREEN (design truth)

1920x1080 LANDSCAPE (16:9, for social media feeds), 60fps, 88.09s, 7 scenes. A **flat 2D, fully animated cartoon**
(no 3D camera, no perspective) told as a little STORY - one day in Totoy's life - by ONE storyteller voice
(`assets/audio/voice.wav`, word times in `voice-schedule.json`). The characters act the narration out; short silent
speech bubbles carry their reactions; the caption band shows the narration in short phrases. A time chip (top right)
says when each moment happens (7:40 AM, 7:45 AM, 12:10 PM, 3:00 PM, 6:00 PM, 9:30 PM, Sunday).
Brand: LazeePH, a rides + delivery + organizer app for Kabankalan City, Philippines. Mascot: Lazee the sloth.

## Look
- Flat vector shapes, thick brown outlines (`#4A2511`, 6-8px), rounded corners, no gradients except skies.
  Soft drop "shadow" = a flat offset ellipse/rect in `rgba(74,37,17,.18)`. No blur, no glow, no 3D.
- Palette (kit.css vars): orange `#EE6A12`, deep orange `#C24B06`, brown `#4A2511`, ink `#2B170C`, cream `#FFF4E2`,
  cream-2 `#FBE3C4`, yellow `#FFB627`, sky `#BFE3F2`, grass `#9BCB6B`, road `#8A7F78`, night `#1F1630`, SOS red `#D92D20`
  (c06 only). No violet anywhere (the old Padala violet accent is gone: routes are orange). No purple-blue gradients.
- Font: Nunito only (`assets/kit.css` declares it). Weights 800-1000 for film text.
- Bans: emoji, real brands/logos (Grab, Jollibee...), real people, "John Doe", the word CTRAMO, "city emergency team".
  All names are fictional: Totoy, Lazee, Kuya Ramon, Nanay, Tita Mely, stores "Inasal sa Plaza", "Tita Mely's Bakeshop".
  Riders are freelance: "the nearest rider takes it".
- Phone screens: only the current captures in `assets/captures/` (home, sakay, pabakal, padala, ilista, ilista-tasks,
  prioritize, deals; 1170x2289; `sakay-kab.png` = the Sakay capture with the plates as KAB numbers and the greeting
  "Totoy"). Never the old ones in `old-2026-12/`. Kuya Ramon's trike plate is KAB 4821 everywhere (rig + app card).

## Characters - `references/characters.html` (built by `.hyperframes/work/v3/lib.cjs`)
Rigs: LAZEE (`.lazee`), TOTOY (`.nonoy`, grouped `.nn-eyes` for blinking), NANAY (`.nanay`: bun, pink blouse, brown
skirt, optional keys), TRICYCLE with KUYA RAMON (`.trike`: `.tc-head`, `.tc-eyes`, `.tc-mouth-open/-smile`, `.tc-arm`,
3 wheels). Extra rigs drawn in the same style: delivery rider on a motorbike (`riderBike`), standing rider (Totoy's
construction in an orange jacket + helmet), head-only copies for avatars / sidecar passengers.
`lib.cjs` prefixes every part id with the scene id and adds wrapper groups so no two tweens fight over one property:
`*-sq` (squash) > `*-all` (breathing + walk bob) ... `*-tilt` (nods/turns) > `*-head` (talking bob).
Pivots (GSAP `svgOrigin`, viewBox units): Lazee head `200 250`, body `200 450`, armL `112 300`, armR `288 300`, phone
`313 248`; Totoy/Nanay head `130 200`, eyes `130 124`, body `130 540`, armL `84 222`, armR `176 222` (phone to ear ~ -150),
legs `110 360` / `150 360`; Ramon head `404 150`, eyes `418 124`, arm `430 196`, body `400 250`; trike wheels `110 310`,
`330 310`, `480 310`; motorbike wheels `70 210`, `250 210`.
- Lazee is SLOW: sine.inOut, 0.3-1s moves. Eyes are shut by default; open them only for surprise beats.
- Totoy is energetic: back.out, quick moves, hops. Nanay is animated but older (smaller hops, head shakes).

## Animation rules (non-negotiable) - use the `A` helpers from `references/anim.js`
- Every visible character breathes for their whole visible time (A.breathe). Blinks every 2.5-4s (A.blink); Lazee gets
  slow head tilts/nods instead.
- No per-character voices: mouths keep natural expressions (smile, worried, a gasp/laugh = `gasp()`). The ONLY lip
  flaps are Lazee's quoted words voiced by the narrator (c01 "Why walk? It's just one tap!", c03 "Same!", c07 "Nope!"):
  `say()` runs A.talk on those words' times + a head bob, with Lazee's bubble up at the same time.
- Beats land ON the narrator's words (arrive ~0.1s early), read from the `words` list in `voice-schedule.json`.
- Gestures land on key words (arm waves, pointing, facepalm, phone up, thumbs up). Jumps: anticipation squash, hop,
  landing squash (A.squash). Walking: A.walk (legs + bob) while x moves.
- Vehicles: A.wheels + A.bounce whenever moving, speed lines, brake tilt + dust; a small engine-idle bounce when stopped.
- Environment loops: rain (A.loopY), window rain, puddle ripples, drifting clouds, twinkling stars, scrolling night
  street, hammock sway, plants/leaves, birds.
- 2D camera: translate/scale the scene's `#<id>-world` group (scale <= 1.17) between beats. No frame longer than
  ~0.5s where nothing moves.

## Layout (LANDSCAPE 1920x1080)
- Use the width: characters side by side, wide establishing shots, phone cards BESIDE the characters (not over them),
  titles top-left or top-centre (ck-title 132px).
- Action area: y 140-880. Speech bubbles near the speaker, 60px+ from edges. Caption band centred at y ~934.
  Nothing important below y 1030.
- Character sizes: Lazee ~300-460px tall, Totoy 504px tall (260x560 rig at 0.9), trike 560-820px wide.
- Text sizes: bubbles 54px/900, titles 132px, chips 36-40px, cards 36-40px.

## Captions (every scene)
One caption at a time, centred at y ~934: brown pill (`#4A2511`, radius 999px, padding 14px 34px), cream text
`#FFF4E2`, Nunito 900, 44px, one line. The text is the narration in short phrases (4-10 words, cut at punctuation;
brand written "LazeePH" where the voice says "Laze P H"), each shown from its first word to just before the next phrase
(`.hyperframes/work/v3/phrases.cjs`). Pop in with back.out(2) over 0.18s (y +20 -> 0), swap instantly to the next.
Speech bubbles never repeat the caption text at the same moment (short reactions: "I'm late!", "Legit!", "Saved!").

## Seams (identical for every scene)
Every scene sits on a solid orange ground (`.ck-seam`, track 0). All scene content lives in ONE wrapper
`#<id>-iris` whose `clip-path` is an iris: opens `circle(0px)` -> `circle(1200px at 50% 50%)` over 0.10 -> 0.65s
(power3.out); closes from D-0.62 to D-0.08 (power3.in) and holds solid orange to D.
EXCEPTION: c07-end does NOT close (it ends on the held logo lockup + "coming soon" end card).

## Motion rules
- GSAP core only (host loads it). One paused timeline, `window.__timelines['<id>'] = tl` registered last.
- Transform/opacity (+ the iris clip-path) only. Pops `back.out`; moves `power2/3`; linear only for rain, wheels and
  the scrolling night street. Everything is `fromTo` with explicit values inside 0..D.
- Scenes queue their tweens and add them in one pass: only a tween starting at t<=0.05 renders immediately; anything
  later waits for its start, so a render worker that seeks into the middle of a scene sees the right state. A start
  state that differs from the markup is set with `init()` at t=0.
- Never toggle CSS `visibility`; hide/show with opacity only.
