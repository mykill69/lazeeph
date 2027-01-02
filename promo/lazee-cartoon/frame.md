# frame.md - LazeePH cartoon (design truth, v3 narrated story)

1080x1920 VERTICAL, 60fps, 88.09s, 7 scenes. A **flat 2D cartoon** (no 3D camera, no perspective): one day in Totoy's
life, told by ONE storyteller (assets/audio/voice.wav; bgm assets/audio/bgm-cartoon.wav, already ducked) and ACTED by the
characters. Brand: LazeePH, a rides + delivery + organizer app for Kabankalan City, Philippines. Mascot: Lazee the sloth.
Narration, scene starts and word times: `voice-schedule.json`. Generator: `.hyperframes/work/v3/` (node cNN.cjs).

## Look
- Flat vector shapes, thick brown outlines (`#4A2511`, 6-8px), rounded corners, no gradients except skies.
  Soft drop "shadow" = a flat offset ellipse/rect in `rgba(74,37,17,.18)`. No blur, no glow, no 3D.
- Palette (kit.css vars): orange `#EE6A12`, deep orange `#C24B06`, brown `#4A2511`, ink `#2B170C`, cream `#FFF4E2`,
  cream-2 `#FBE3C4`, yellow `#FFB627`, sky `#BFE3F2`, grass `#9BCB6B`, road `#8A7F78`, night `#1F1630`, SOS red `#D92D20`
  (c06 SOS + the c05 calendar circle only). Brand orange everywhere; no purple accents (night sky only).
- Font: Nunito only. Weights 800-1000 for film text.
- Bans: emoji, real brands/logos, real people, any city/government responder name (safety = "safety monitor"). Fictional names only: Totoy,
  Lazee, Kuya Ramon, Nanay, Tita Mely, stores "Inasal sa Plaza", "Tita Mely's Bakeshop". Riders are freelance.
- Phone screens: the captures in assets/captures/ (home, sakay, pabakal, ilista, ilista-tasks ...), never old-2026-12/.

## Characters - `references/characters.html`, animation helpers - `references/anim.js`
Rigs: LAZEE (`.lazee`), TOTOY (`.nonoy`, grouped `.nn-eyes`), NANAY (`.nanay`: head, arms, eyes, two mouths, phone),
TRICYCLE with KUYA RAMON (`.trike`: 3 wheels, `.tc-head`, `.tc-eyes`, `.tc-mouth-open/-smile`, `.tc-arm`).
The generator (`lib.cjs` `rig()`) renames every part to `#<scene>-<inst>-<part>` and strips the CSS transform-origins;
pivots are GSAP `svgOrigin` values in the rig's viewBox (see the characters.html comments).
anim.js is pasted into every scene: A.talk (mouth flap), A.blink, A.breathe, A.walk, A.wheels, A.bounce, A.loopY.

## Animation rules (non-negotiable)
- Nothing is ever still for more than ~0.5s. Every visible character breathes (A.breathe) for their whole visible time.
- Blinks every 2.5-4s (never during a big move). Lazee's eyes are shut by default: he gets slow head tilts / nods
  instead, and eyes-open only for surprise beats.
- No character voices. Mouths show expressions only (`mouth(inst, a, b)`: gasp, yawn, grin). EXCEPTION: when the
  narrator voices Lazee's quoted words (c01 "Why walk? It's just one tap!", c03 "Same!", c07 "Nope!") `talkW` flaps his
  mouth on exactly those word times + his bubble pops. Every gesture lands ON its narration word (~0.1s early).
- Anticipation + squash on jumps and landings; walking = A.walk (legs + bob) while x travels.
- Vehicles: A.wheels + A.bounce whenever moving (idle bounce when stopped), speed lines.
- Environment loops: rain, window rain, scrolling night street, twinkling stars, drifting clouds, hammock sway, rays.
- 2D camera: translate / scale (<= 1.08) a `-cam` / `-world` wrapper between beats.
- GSAP core only. Transform/opacity (+ the iris clip-path). Never two tweens on the same property of one element at
  the same time. Rest poses are `tl.set(..., 0)`; every other tween is `fromTo` with immediateRender false and its
  from-values held in the to-vars. Do not use A.wave on an arm that other tweens also rotate (its construction-time
  render shifted the pivot) - use a yoyo `osc` instead.
- Calm tone in c06 (sine eases, no gags on safety).

## Layout (vertical)
- Action area y 250-1560. Titles y 190-320. Speech bubbles (kit `.ck-bubble`, 54px/900) near the speaker, inside frame.
- Captions: one at a time, bottom-anchored 140px from the bottom (grows upward), brown pill `#4A2511`, cream Nunito
  900 46px, max 980px, wraps to 2 lines. Text = the narration in short phrases (split at punctuation), each from its
  first word to 0.16s before the next phrase; Lazee's voiced lines have no caption (his bubble carries them).
  "Laze P H" is shown as "LazeePH". Speech bubbles = short silent reactions, never the caption's words.
- Time-of-day chip (kit `.ck-chip` + ticking clock) top-left (c04: on the top panel's floor), all scene long.

## Seams (every scene)
Solid orange ground (`.ck-seam`, track 0). All content lives in `#<id>-iris` whose clip-path irises open
`circle(0 -> 1300px at 50% 50%)` over 0.10-0.65s and close from D-0.62 to D-0.08. EXCEPTION: c07-end does not close
(held logo lockup + "coming soon" end card). Frame 0 and the last 0.08s of scenes 1-6 are pure `#EE6A12`.
