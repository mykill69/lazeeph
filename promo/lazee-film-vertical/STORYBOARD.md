---
format: 1080x1920 (vertical cut), 60fps
duration: 63.273s (29 bars at 110 BPM)
message: "LazeePH: ride, get things bought, send anything and keep your day in order in Kabankalan, from one app."
arc: Hook -> Home (one app, four services) -> Sakay -> Night safety + SOS + share ride -> Pabakal -> Padala -> iLista -> Lockup -> loop
audience: Kabankalan City residents - students, commuters, families, small shops (TikTok, Reels, Shorts, Facebook)
mode: autonomous
---

# LazeePH - spatial product film (v2, narrated, VERTICAL 9:16 cut)

## Decisions

- **Message / audience / arc:** an app ad that walks through the real LazeePH screens. Taglish on-screen headlines,
  English voiceover.
- **Format:** 1080x1920, 60fps, 63.273s. Narrated: `assets/audio/voice-promo.wav` (whole film, one track) over
  `assets/audio/bgm-promo.wav` (music already ducked under the voice, volume 1) + light UI SFX (film.json cues).
  Every voice line starts 0.45s into its scene (`voice-schedule.json`); visual beats land on the spoken words.
- **Beat grid (fixed):** 110 BPM, beat 0.5455s, bar 2.1818s. Every seam sits on a bar or half-bar line.
- **The spine:** the app's dashed route line (frame.md). Second thread: the iPhone.
- **Camera:** one CSS-3D world per scene, perspective 1866px, constant 2-3% drift. Seams per frame.md.
- **Brand (from source):** LazeePH orange `#EE6A12` (deep `#C24B06`), ink `#2B170C`, Nunito, sloth mark
  `assets/lazee-mark.png`, wordmark `assets/lazee-word.svg`. Everything is orange: no violet Padala, no blue UI.
- **Truthfulness:** only real features. Sakay (tricycles near you, verified drivers, plate card), SOS on every trip
  watched by a safety monitor on duty, share the ride with family (trusted contacts), Pabakal (rider shops, one list
  per store, cash on delivery with the receipt), Padala (S/M/L size, the nearest free rider takes it, 4-digit
  hand-over code), iLista (tasks, bills, shopping lists, reminders sent by the server). Riders are freelance: no groups.
- **Never on screen:** CTRAMO, "city emergency team", real brands (Gaisano, Grab, Jollibee, Apple logo...).
  Fictional data only: Liza, Ramon Villanueva, plate KAB 4821, Inasal sa Plaza, Tita Mely's Bakeshop, Bautista
  Hardware, code 4827.
- **Held frame:** the lockup holds briefly (3.6-4.0s of s08).
- **Loop:** frame 0 = last frame = the Mark pose (frame.md).

## Locked

- 2026-12-26: v1 (unnarrated, KLIK) approved for content; vertical cut of the 16:9 film.
- 2026-12-28: rebrand to LazeePH (orange, sloth).
- 2027-01-02: v2 - the app changed (new captures, iLista, freelance riders, orange Padala). New narration and timing
  (voice-schedule.json), new scene s07-ilista, the close renamed s07-close -> s08-close. Times below are SCENE-LOCAL
  seconds; quoted words are the voice line with its measured time.

## Frame 1 - Hook (s01-hook, 5.4545s, 2.5 bars)

Voice 0.45-2.64: "In Kabankalan, it all starts with one tap."
**Seam in:** Mark pose (loop with s08). **Seam out:** Phone plate (home.png).
1. 0.10 the mark lifts to the top band and turns; eyebrow "KABANKALAN CITY", h1 "Isang tap lang." word by word
   (0.55, 1.09, 1.64), dashed route draws under it; h2 "Sakay. Pabakal. Padala. iLista." at 2.18.
2. 0.6 the iPhone (home.png) peeks up from below; 2.8 text leaves, the mark flips away; 3.27 the phone rises into
   the Phone plate; plate on at 5.33.

## Frame 2 - Home: one app, four services (s02-home, 6.5455s, 3 bars)

Voice 0.45-5.40: "One app for your every day: Sakay (~2.24), Pabakal (~3.38), Padala (~4.17), and iLista (~4.85)."
**Seam in:** Phone plate. **Seam out:** Solid `#EE6A12`.
1. 0.10 hand-off to the in-rig phone; camera dollies in and orbits, phone slides lower-right.
2. h1 "Isang app." (0.5) / "Araw-araw mo." (orange, 1.2).
3. The four live tiles lift out of the home screen in a row above the phone as each is named: Sakay 2.2, Pabakal
   3.35, Padala 4.15, iLista 4.8 (art-ilista.svg); dashed empty sockets stay in the screen. Kaon stays greyed
   SOON on the screen (no tile).
4. 5.15 headline leaves, other tiles recede, camera pushes to Sakay; 5.35 an orange disc grows from Sakay, solid by
   6.35, plate 6.38.

## Frame 3 - Sakay (s03-sakay, 10.9091s, 5 bars)

Voice 0.45-7.89: "No tricycle passing your street? (0.45-2.03) Book one from the tricycles near you, (2.5-4.15) even
far from the main road. (4.43-5.73) Every driver is verified. (6.25-7.89)"
**Seam in:** Solid `#EE6A12`. **Seam out:** Solid `#1A0F09`.
1. The orange disc shrinks onto the lone passenger pin on the far road; camera cranes back over the map.
2. eyebrow "SAKAY" 0.45, h1 "Walang dumadaang tricycle?" 0.75.
3. 2.1 h1 swaps to "I-book sa LazeePH." (2.5); the phone slides in on the real Sakay screen (sakay.png: "Maayong
   aga, Liza", Tricycles near you · 4 online); three more trikes pop on the map (3.1-3.7).
4. 4.45 h2 "Kahit malayo sa kalsada."; booked: the other trikes fade, the screen turns to the trip (shimmer, then the
   rebuilt ActiveTrip: orange hero "Arriving at your pickup · 3 min", plate card KAB 4821 mono, driver row with
   round call/chat), route draws, the trike drives to the passenger (4.9-7.5).
5. 5.75 the plate/driver card flies out of the phone; chip "Verified na driver" 6.3; chip "Verify bago sumakay" 7.0.
6. 8.73 text + card leave, camera dives into the Dynamic Island, night plate by 10.75.

## Frame 4 - Night safety (s04-sos, 8.7273s, 4 bars)

Voice 0.45-6.93: "Going home late? (0.45-1.18) Every trip has an SOS button, (1.67-3.32) watched by a safety monitor,
(3.72-5.02) and you can share your ride with family. (5.33-6.93)"
**Seam in:** Solid `#1A0F09`. **Seam out:** Solid `#FFFFFF`.
1. Night map, phone lower-left with the trip sheet + SOS button. eyebrow "LIGTAS SA GABI" 0.4, h1 "Pauwi nang
   gabi?" 0.5, h2 "Para sa estudyante at pasahero." 0.9.
2. 1.42 swap to h1 "May SOS sa bawat biyahe." (1.7); SOS fill 1.85-3.25; ring 3.3.
3. 3.3 red dashed signal line + dot to the card "Safety monitor · on duty / Help has been alerted" (lands 3.75);
   chips Live location / Driver ID / Plate number 4.1, 4.4, 4.7.
4. 5.35 h2 "I-share ang biyahe sa pamilya."; 5.4 share card "Ride shared with Nanay / She can follow your tricycle
   live" (the app's Share this ride row, shared state).
5. 6.95 text leaves, 7.2 camera pushes into the white card, white plate by 8.6.

## Frame 5 - Pabakal (s05-pabakal, 7.6364s, 3.5 bars)

Voice 0.45-6.57: "With Pabakal, (0.45-1.22) a rider shops for you, (1.59-2.74) even from different stores. (3.12-4.32)
Pay cash on delivery, (4.75-5.85) with the receipt. (5.97-6.57)"
**Seam in:** Solid `#FFFFFF`. **Seam out:** Whip pan left.
1. White fades to the phone on pabakal.png (orange hero "What should we buy for you, Liza?", Shopping list).
   eyebrow "PABAKAL" 0.45, h1 "Ipabili, kahit sa / iba't ibang tindahan." 0.6 / 1.15.
2. 1.6 ring on the Shopping list; three store lists deal out of the phone 2.6, 3.1, 3.6 (Inasal sa Plaza, Tita
   Mely's Bakeshop, Bautista Hardware).
3. 4.2 h1/cards/phone leave, camera cranes down to the map; h2 "Di mo na kailangang lumabas." 4.55; rider legs
   store 1 -> 2 -> 3 -> home 4.8-6.65; chip "Cash on delivery" 4.85; chip "Bayad pagdating · may resibo" 5.95.
4. 6.75 text leaves; 7.12 whip out left; last 2 frames ground only.

## Frame 6 - Padala (s06-padala, 6.5455s, 3 bars)

Voice 0.45-5.01: "With Padala, (0.45-1.28) send anything across town. (1.66-3.15) The nearest free rider picks it
up. (3.53-5.01)"
**Seam in:** Whip pan (from the right). **Seam out:** Solid `#EE6A12`.
1. Content streaks in; phone on padala.png (orange hero "Ready to send something, Liza?", item-type chips).
   eyebrow "PADALA" 0.45, h1 "Ipadala ang / kahit ano." 0.6 / 1.0, h2 "Kahit saan sa bayan." 2.3.
2. 1.65 the app's size picker card: "Size · Shoebox, a few kilos", S / M / L circles pop; M turns hero-orange 2.5.
3. 2.75 the parcel drops on the pickup pin; 3.1 size card clears; chip "Pinakamalapit na rider" 3.55; the parcel
   rides the route 3.6-5.4; "Hand-over code 4 8 2 7" card 4.25; drop ring 5.1.
4. 5.15 text leaves; 5.35 orange disc from the drop pin, solid by 6.35.

## Frame 7 - iLista (s07-ilista, 7.6364s, 3.5 bars) - NEW

Voice 0.45-6.42: "And iLista keeps your day in order: (0.45-1.98) tasks, (2.41) bills, (3.11) shopping lists, (3.6)
and reminders (4.4) that come right on time. (5.36-6.42)"
**Seam in:** Solid `#EE6A12`. **Seam out:** Solid `#EE6A12`.
1. The orange plate shrinks onto the phone's orange iLista header and fades; the phone (ilista.png: "Good morning,
   Liza!", Today at a glance 0/4 tasks, 3 items to buy, Important now: Electric bill) rises right of centre.
2. eyebrow "iLISTA" 0.45, h1 "Ayos ang" 0.65 / "araw mo." (orange) 1.15.
3. Cards fly out of the phone (rebuilt crisp from ilista-tasks.png): Tasks (4 to do: Call the plumber 10:00 AM,
   Pick up Ana from school 4:30 PM, Submit group project 8:00 PM Urgent) 2.4; Electric bill · ₱1,850 · 5:00 PM
   High 3.1; "Palengke list" 3 to buy 3.62.
4. 4.3 the tasks card steps back; 4.55 a notification drops onto the phone top: "LAZEEPH · iLISTA · now /
   Reminder: Electric bill / Due today, 5:00 PM · ₱1,850"; the bill card pulses; h2 "May paalala, sakto sa
   oras." 5.35.
5. 6.45 text leaves; 6.5 orange disc grows from the reminder, plate 7.52.

## Frame 8 - Lockup (s08-close, 9.8182s, 4.5 bars)

End card (2027-01-02): at 3.4s the camera lifts and "COMING SOON" / "on the App Store & Google Play" + two pill chips (App Store, Google Play; generic phone/download icons, no store logos) spring in under the h2, bob gently and hold to ~8.2s; the outro (words + card fly out, mark home) runs 8.16-9.66, Mark-pose plate at the end.
Voice 0.45-3.82: "Laze P H. (0.45-1.24) Easy, (1.65) safe, (2.34) and always local. (2.84-3.82)"
**Seam in:** Solid `#EE6A12`. **Seam out:** Mark pose (= s01 frame 0).
1. 0.1-0.9 the orange frame shrinks into the mark tile (clip-path inset round), hand-off 0.9; wordmark lands 0.9.
2. "Sakay · Pabakal · Padala · iLista" 1.25, dashed underline 1.45; h2 "Madali." 1.65 "Ligtas." 2.3 "Lokal."
   (orange) 3.1.
3. Hold to 4.0; everything but the mark leaves; the mark returns to the Mark pose by 5.32; plate 5.35.
