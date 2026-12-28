# frame.md - LazeePH cartoon WIDESCREEN (design truth)

1920x1080 LANDSCAPE (16:9, for social media feeds), 60fps, 56.9s, 6 scenes. A **flat 2D cartoon** (no 3D camera, no perspective) narrated by an
upbeat male voice. Characters act the story out; short speech bubbles carry their lines; a caption band shows the
narration. Brand: LazeePH, a rides + delivery app for Kabankalan City, Philippines. Mascot: Lazee the sloth.

## Look
- Flat vector shapes, thick brown outlines (`#4A2511`, 6-8px), rounded corners, no gradients except skies.
  Soft drop "shadow" = a flat offset ellipse/rect in `rgba(74,37,17,.18)`. No blur, no glow, no 3D.
- Palette (kit.css vars): orange `#EE6A12`, deep orange `#C24B06`, brown `#4A2511`, ink `#2B170C`, cream `#FFF4E2`,
  cream-2 `#FBE3C4`, yellow `#FFB627`, sky `#BFE3F2`, grass `#9BCB6B`, road `#8A7F78`, night `#1F1630`, SOS red `#D92D20`
  (s05 only), padala violet `#6D28D9` (c04 accents only). No green UI except grass/trees. No purple-blue gradients.
- Font: Nunito only (`assets/kit.css` declares it). Weights 800-1000 for film text.
- Bans: emoji, real brands/logos (Grab, Jollibee...), real people, "John Doe", the word CTRAMO, "city emergency team".
  All names are fictional: Totoy, Lazee, Kuya Ramon, Nanay, Tita Mely, stores "Inasal sa Plaza", "Tita Mely's Bakeshop".

## Characters - `references/characters.html`
Copy the SVG markup of LAZEE (sloth, `.lazee`), TOTOY (`.nonoy`) and the TRICYCLE with KUYA RAMON (`.trike`) into
your scene. Rename every class you animate with your scene prefix as an id (e.g. `id="c01-rain-lz-head"`), keep the
drawing itself unchanged (shapes, colours). Size them with the svg `width`/`height` attributes (vectors stay crisp);
never `transform: scale(>1.2)`. Parts and pivots are marked in comments.
- Lazee: eyes are normally the happy closed arcs (`lz-eyes-shut`); switch to `lz-eyes-open` for surprise. Talking =
  alternate `lz-mouth-open`/`lz-mouth-smile` opacity every ~0.12s while his bubble is up. He is SLOW: his moves are
  lazy (sine.inOut, 0.8s+), a slow blink every ~3s (eyes-shut is already closed, so "blink" = a tiny head nod).
- Totoy: energetic (back.out, quick). Talking = `nn-mouth-open` flicker. Walking = legs alternate rotate +-18deg.
- Idle life: every visible character breathes (body scaleY 1 -> 1.02, 1.6s sine yoyo) so nothing is ever frozen.
- Draw other people/props yourself in the same style (Nanay = Totoy's construction, older, hair in a bun, pink
  `#E58FA6` blouse; a delivery rider = brown helmet, orange jacket, on a small motorbike; stores, sofa, house,
  town map, keys, parcel box `#C89B62` with orange tape). Keep it simple and readable at phone size.

## Layout (LANDSCAPE 1920x1080)
- This is the widescreen cut of a finished vertical cartoon. Same story, beats, copy, characters and timing; the
  frames are re-composed for 16:9: use the width (characters side by side, phone cards beside the action instead of
  above it, titles top-left or top-centre).
- Action area: y 140-880. Titles 110-130px at y 60-220. Speech bubbles near the speaker, 60px+ from edges.
  Caption band: centred at y ~960 (see below). Nothing important below y 1030.
- Characters a bit smaller than vertical: Lazee ~300-360px tall, Totoy ~420px tall, trike ~520px wide.
- Text sizes: bubbles 48-54px/900, titles 110-130px, chips 36-40px, cards 36-40px.

## Captions (every scene) - define in scene with your prefix
One caption at a time, centred at y ~960: brown pill (`#4A2511`, radius 999px, padding 14px 32px), cream text
`#FFF4E2`, Nunito 900, 44px, max width 1500px (one line). Phrases and times are in the STORYBOARD `cap:` lines.
Pop in with back.out(2) over 0.18s (y +20 -> 0, opacity 0 -> 1), swap instantly to the next, fade out at the end.

## Seams (identical for every scene)
Every scene sits on a solid orange ground (`.ck-seam`, track 0). All scene content lives in ONE wrapper
`#<id>-iris` (position absolute, inset 0) whose `clip-path` is an iris:
- start: `circle(0px at 50% 50%)` at t=0, open to `circle(1200px at 50% 50%)` over 0.10 -> 0.65s, ease `power3.out`.
- end: from D-0.62 close back to `circle(0px at 50% 50%)` by D-0.08, ease `power3.in`; hold solid orange to D.
- EXCEPTIONS: c06-end does NOT close (it ends on the held logo lockup). c01-rain opens the same as the others.
So frame 0 and the last 0.08s of every scene are pure `#EE6A12`. Nothing may sit outside the iris wrapper except the
orange ground. Use `gsap.fromTo` with explicit values for the clip-path tweens (strings `circle(Npx at 50% 50%)`).

## Motion rules
- GSAP core only (host loads it). One paused timeline, `window.__timelines['<id>'] = tl` registered last.
- Transform/opacity (+ the iris clip-path) only. Pops: `back.out(1.7)`; moves: `power3.out`/`power2.inOut`;
  no linear except rain/wheels spinning. Everything starts with `fromTo` and explicit start times inside 0..D.
- Hit the narration: each block lists scene-local times; the visual beat lands on (or 0.1s before) the word.
- Cartoon energy: squash and stretch on landings (scaleY .9 -> 1), little anticipation before big moves.
- Never toggle CSS `visibility`; hide/show with opacity only.
