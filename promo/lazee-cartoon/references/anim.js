// Character animation helpers for the LazeePH cartoon. PASTE this block into your scene's <script>, above the
// timeline. Everything is deterministic (no random, no clock): it only adds tweens/sets to YOUR paused timeline.
// SVG parts: GSAP needs the pivot as svgOrigin "x y" in the SVG's own viewBox units (see characters.html comments).
const A = {
  // Lip flap. `windows` = the line's `mouth` list from voice-schedule.json (scene-local seconds): the mouth only
  // moves while there is sound. open/shut = the two mouth groups. Optional `head` gets a small talking bob.
  talk(tl, open, shut, windows, head, headOrigin) {
    for (const [a, b] of windows) {
      let t = a, on = true, k = 0
      while (t < b - 0.04) {
        tl.set(open, { opacity: on ? 1 : 0 }, t); tl.set(shut, { opacity: on ? 0 : 1 }, t)
        t += on ? 0.10 + (k % 3) * 0.02 : 0.07 + (k % 2) * 0.02; on = !on; k++
      }
      tl.set(open, { opacity: 0 }, b); tl.set(shut, { opacity: 1 }, b)
      if (head) tl.fromTo(head, { rotation: 0 }, { rotation: 3, svgOrigin: headOrigin, duration: Math.max(0.2, (b - a) / 2), ease: 'sine.inOut', yoyo: true, repeat: 1 }, a)
    }
  },
  // Blink: squash the eye group flat and back. times = scene-local seconds (every 2.5-4s, not while a big move).
  blink(tl, eyes, origin, times) {
    for (const t of times) {
      tl.fromTo(eyes, { scaleY: 1 }, { scaleY: 0.1, svgOrigin: origin, duration: 0.06, ease: 'power1.in' }, t)
      tl.fromTo(eyes, { scaleY: 0.1 }, { scaleY: 1, svgOrigin: origin, duration: 0.09, ease: 'power1.out', immediateRender: false }, t + 0.06)
    }
  },
  // Idle breathing for the whole visible time (so nobody is ever frozen). el = the character's body/all group.
  breathe(tl, el, origin, t0, t1, amt = 0.025, period = 1.6) {
    const half = period / 2, n = Math.max(1, Math.floor((t1 - t0) / half))
    tl.fromTo(el, { scaleY: 1 }, { scaleY: 1 + amt, svgOrigin: origin, duration: half, ease: 'sine.inOut', yoyo: true, repeat: n - 1 }, t0)
  },
  // Walk / run cycle: legs swing opposite, body bobs. Move the character itself (x) separately with one tween.
  walk(tl, legL, legR, oL, oR, body, t0, t1, step = 0.26, ang = 20) {
    const n = Math.max(1, Math.floor((t1 - t0) / step))
    tl.fromTo(legL, { rotation: -ang }, { rotation: ang, svgOrigin: oL, duration: step, ease: 'sine.inOut', yoyo: true, repeat: n - 1 }, t0)
    tl.fromTo(legR, { rotation: ang }, { rotation: -ang, svgOrigin: oR, duration: step, ease: 'sine.inOut', yoyo: true, repeat: n - 1 }, t0)
    if (body) tl.fromTo(body, { y: 0 }, { y: -8, duration: step / 2, ease: 'sine.inOut', yoyo: true, repeat: n * 2 - 1 }, t0)
    tl.set([legL, legR], { rotation: 0, svgOrigin: oL }, t1)
  },
  // Wave / gesture: an arm swings between two angles `times` times.
  wave(tl, arm, origin, t0, from, to, times = 3, each = 0.18) {
    tl.fromTo(arm, { rotation: from }, { rotation: to, svgOrigin: origin, duration: each, ease: 'sine.inOut', yoyo: true, repeat: times * 2 - 1 }, t0)
  },
  // Wheels: full turns over a time span (linear is fine for wheels). origins = one "x y" per wheel.
  wheels(tl, wheels, origins, t0, t1, turns) {
    wheels.forEach((w, i) => tl.fromTo(w, { rotation: 0 }, { rotation: 360 * turns, svgOrigin: origins[i], duration: t1 - t0, ease: 'none' }, t0))
  },
  // Engine idle / vehicle bounce while driving.
  bounce(tl, el, t0, t1, amp = 4, period = 0.16) {
    const n = Math.max(1, Math.floor((t1 - t0) / period))
    tl.fromTo(el, { y: 0 }, { y: -amp, duration: period, ease: 'sine.inOut', yoyo: true, repeat: n - 1 }, t0)
  },
  // Landing squash (after a jump / pop-in): quick squash then settle.
  squash(tl, el, origin, t) {
    tl.fromTo(el, { scaleX: 1, scaleY: 1 }, { scaleX: 1.08, scaleY: 0.9, svgOrigin: origin, duration: 0.08, ease: 'power2.out' }, t)
    tl.fromTo(el, { scaleX: 1.08, scaleY: 0.9 }, { scaleX: 1, scaleY: 1, svgOrigin: origin, duration: 0.35, ease: 'back.out(3)', immediateRender: false }, t + 0.08)
  },
  // Rain / falling loop: a layer of streaks moved down by its own height, repeated (linear OK for rain).
  loopY(tl, el, dist, t0, t1, period) {
    const n = Math.max(1, Math.floor((t1 - t0) / period))
    tl.fromTo(el, { y: 0 }, { y: dist, duration: period, ease: 'none', repeat: n - 1 }, t0)
  },
}
