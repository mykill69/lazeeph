# Scene worker brief - LazeePH cartoon (flat 2D, vertical)

PROJECT_DIR = `C:/xampp/htdocs/tricycle-platform/promo/lazee-cartoon-wide`   SKILL = `C:/Users/Myk/.claude/skills/bo-spatial-film`
Canvas 1920x1080 LANDSCAPE, 60fps. This is the WIDESCREEN cut of a finished vertical cartoon. A narrated flat 2D cartoon ad for LazeePH (rides + delivery app, Kabankalan City, PH).

## Read, in this order
1. Your block(s) in `STORYBOARD.md` (grep `## Frame N`) and its `## Locked`.
2. `frame.md` - look, characters, layout, captions, SEAMS (iris), motion rules. Obey it to the letter.
3. `references/scene-starter.html` - start your file from it (replace SCENE and DUR).
4. `assets/kit.css` - kit classes (.ck-*). `references/characters.html` - copy the character SVGs from it.
5. `assets/captures/home.png` (the real app Home screen) if your block uses it.

## Start from the finished vertical scene
The vertical film is done and approved: `C:/xampp/htdocs/tricycle-platform/promo/lazee-cartoon/compositions/<scene_id>.html`
(and its generator script under `C:/xampp/htdocs/tricycle-platform/promo/lazee-cartoon/.hyperframes/work/`). Copy its
markup, characters, props and timeline beats into this project and RE-LAYOUT for 1920x1080 per frame.md "Layout":
root size, data-width/height, world positions, camera pans, text sizes, caption position. Keep copy, beats, timing and
seams. Never edit the vertical project.

## Rules
1. Output: `compositions/<scene_id>.html` (a bare `<template>` fragment). Nothing else in the project.
2. Paths root-relative: `assets/...`. Ids: every element the timeline touches gets an id prefixed `<scene_id>-`;
   every class you define is prefixed `<scene_id>-`. Kit classes (.ck-*) are used as-is. Ids never start with a digit.
   When you paste a character SVG twice in a scene, every id stays unique.
3. GSAP is loaded by the host (core only). No plugins, no script tags. One paused timeline, registered last on
   `window.__timelines['<scene_id>']`. Every tween inside 0..D, `fromTo` with explicit values. No random, no Date.
4. Never toggle CSS `visibility` (no autoAlpha); use opacity. Deliberately stacked text that overlaps (bubbles over
   characters, captions) may trip `content_overlap`: put `data-layout-allow-overlap` on the TEXT element itself.
5. Test only through the harness, from PROJECT_DIR:
   `. "C:/Users/Myk/AppData/Local/Temp/claude/s/937935843698/scratchpad/film-env.sh"` then
   `bash "C:/Users/Myk/.claude/skills/bo-spatial-film/scripts/test-scene.sh" <scene_id> "<t1,t2,...>"`
   Look at `.hyperframes/test/<scene_id>/snaps/contact-sheet.jpg` with the Read tool. Snapshot 0.02, the middle of
   every beat in your block, and D-0.03. Iterate until lint shows 0 errors and every frame reads as the block says
   (characters clearly visible, nothing cut off, text inside the frame, captions correct). Cap: 8 iterations.
6. Edits: rewrite the whole file with Write, or exact edits with the Edit tool. Scratch files go in
   `PROJECT_DIR/.hyperframes/work/<scene_id>/`, never in the session scratchpad.
7. Never touch index.html, film.json, STORYBOARD.md, frame.md, assets/, references/, other scenes. No render, no git.

## Quality bar
Charming, readable, funny cartoon at phone size: clear silhouettes, big expressions, nothing static (idle breathing),
squash and stretch, beats landing on the narration times. Simple shapes beat detailed ones.

## Report back (short)
File(s) written, lint result, snapshot times + what each shows, any deviation from the block, any kit change needed.
