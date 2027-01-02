---
workflow: general-video
flow: automation
storyboard: yes
message: "LazeePH: book a safe tricycle, get things bought, send anything, and keep your day in order - one app for Kabankalan."
destination: social (Facebook / YouTube) + event screens
aspect: 1920x1080
language: tl (Taglish on-screen copy)
length: 58.9s (must not exceed 60s)
audience: Kabankalan City residents - students, commuters, families, small shops
angle: spatial product ad (app walk-through)
---

## Intent

A sub-60-second spatial 3D app ad for KLIK. It walks through the real screens - Home, Sakay, SOS, Pabakal, Padala -
with punchy Tagalog headlines, so a viewer with the sound off knows what the app is for. Single virtual camera,
push-throughs, no hard cuts. Last frame loops into the first.

## Assets

- `assets/fonts/instrument-sans.woff2` - the app's real font (Instrument Sans, OFL).
- `assets/klik-mark.svg` - the real app icon (web/public/favicon.svg).
- `assets/captures/{home,pabakal,padala}.png` - real captures of the passenger app at 390x797 @3x (demo data).
- `assets/art/*.svg` - the app's own service illustrations, exported from the running app.
- `web/src` (tailwind tokens, Map.tsx markers, Sos.tsx, Padala.tsx, Pabakal.tsx) - source for every rebuilt UI piece.

## Customizations

- 2026-12-26: "create a video promotion for this application. make it not exceed 1 minute. this video will explain the
  app, small preview and the purpose of this app. use the BO Spatial Film skill ... If there is a tagalog female voice
  over, use it."
- Sakay: "help passengers book a tricycle, especially when they are in an area where tricycle is not going always and
  also this can be a safety measures for students and passengers if they are travelling at night because they know the
  driver's legit and they can send SOS to the traffic office".
- Pabakal / Padala: "an easy way to buy from different stores and restaurants if you dont want to go out ... if you
  want to deliver some goods or product or materials, you can easily book to make padala."
- "make it like an expert style of video like what they do to advertise an application."
- "make the mobile phone an iPhone" (in the video) -> `.kit-iphone`, iPhone-style, no Apple logo.

## Notes

- Voice-over: no TTS service is connected in this session (the skill's narration uses ElevenLabs with a key), so the
  film is unnarrated with on-screen Tagalog copy. A Tagalog female voice can be added later as a narrated cut.
- Accuracy corrections from the source: SOS goes to "the city emergency team"; the app's own safety line names CTRAMO
  ("Every driver and rider is CTRAMO-accredited ... SOS on every ride reaches the city emergency team"), so the film
  says CTRAMO for the traffic office. Kaon is "Soon" (KAON_SOON flag) - shown as "malapit na", never as live.
  No wallet: payment copy is cash only ("Cash on delivery").
- Mock data is fictional: driver Ramon Villanueva, plate KAB 4821, KAB-D00031; stores Inasal sa Plaza, Tita Mely's
  Bakeshop, Bautista Hardware; code 4827. No real brands (no Grab, Jollibee) and no Apple logo.

## v2 (2027-01-02)

- User: "change again the videos because there is also a changes in the system". Rebuilt on the new captures
  (assets/captures/*.png; old ones in old-2026-12/), new English narration + ducked bed (voice-promo.wav,
  bgm-promo.wav, voice-schedule.json), a new iLista scene (s07) and the close renamed s08. LazeePH orange throughout
  (no violet Padala, no blue UI), freelance riders ("the nearest free rider"), safety copy without CTRAMO / "city
  emergency team" (verified drivers, SOS watched by a safety monitor, share your ride with family).
