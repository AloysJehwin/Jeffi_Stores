# Social videos

Short product videos (15 to 20 seconds) for Instagram, Facebook, LinkedIn, YouTube and X. Each one is drawn in HTML and CSS, animated with GSAP, captured frame by frame in headless Chromium and encoded with ffmpeg. Text is burned in, because feeds autoplay muted. Every video ends on the `ecom.jeffistores.in` card.

Nothing here records the real app. The phones, invoices, chats and dashboards are drawn mock-ups with made-up names and numbers, so no customer data, phone number or real name can reach a video.

## Layout

| Path | What it is |
| --- | --- |
| `content/facts.mjs` | Every claim a video may make, each tied to the repo file it comes from |
| `content/series/*.mjs` | The library: one entry per video (hook, beats, CTA, template, theme, formats, caption, hashtags, Hindi caption, facts) |
| `content/SCHEMA.md` | The entry fields and the data each template takes |
| `content/feature-facts.md`, `content/library.md` | Generated review copies of the two above (`npm run docs`) |
| `check-content.mjs` | Checks the library: sources resolve, claims cite facts, no number without a fact, no competitor named, text fits |
| `stage/` | The page that draws a video: `stage.js` (setup and seek), `kit.js` (hook, captions, outro), `ui.js` (phone, browser, QR, taps), `templates/*.js` (15 motion templates) |
| `audio/synth.mjs` | Original music and effects, synthesized per video |
| `render.mjs` | The renderer |
| `manifest.mjs` | `out/manifest.json` and `out/manifest.csv` for the posting step |
| `verify-out.mjs` | Checks every rendered file (streams, length, full decode, loudness, cover); `--fix` deletes bad ones so `--skip-existing` renders them again |
| `run-batch.sh` | The render-box entry point |

## Running it

Rendering runs only on the render box, never on the laptop. From the repo copy there:

```bash
infra/scripts/social-videos/run-batch.sh --batch 1 --smoke
infra/scripts/social-videos/run-batch.sh --batch 1
infra/scripts/social-videos/run-batch.sh --all --skip-existing --jobs 4
```

After a run that was stopped or failed, `node infra/scripts/social-videos/verify-out.mjs --fix` (on the box, with no render writing to the same `out/`) removes broken files and repairs `meta.json` before the next `--skip-existing` run.

`--smoke` writes five stills per video and format to `out/<id>/stills/` without encoding, for a quick look. Other options: `--ids a,b`, `--series tip`, `--formats 9x16,1x1`, `--audio none`, `--png` (lossless frames), `--fps`, `--out`.

Per video the renderer writes to `out/<id>/`:

- `<id>-<format>.mp4`: H.264 High, yuv420p, BT.709, 30 fps, CRF 18, AAC 48 kHz, faststart
- `<id>-<format>-cover.jpg`: the cover frame, taken once the hook is on screen
- `<id>-sheet.jpg`: 12 frames of the 9:16 master, for review
- `meta.json`: file sizes, frame counts and the music licence

Formats: 9:16 1080×1920 is the master for every video. 4:5 1080×1350 and 1:1 1080×1080 cover the feeds, and 16:9 1920×1080 is rendered for the series where it is useful (YouTube, LinkedIn).

To scrub a video in a browser on the box: `node render.mjs --serve 8123`, then open `http://127.0.0.1:8123/stage/stage.html?preview=<id>&f=9x16` through an SSH tunnel.

Text-only checks are safe anywhere: `node check-content.mjs`, `node build-icons.mjs`, `node build-docs.mjs`.

## Decisions

**GSAP, not Remotion.** GSAP 3 is free for commercial use, including the former Club plugins, under Webflow's standard licence since 2025. The one thing that licence forbids is using GSAP inside a visual, no-code website builder that competes with Webflow. Rendering our own marketing videos is fine. Jeffi's own site builder must not rely on this to ship GSAP to stores. Remotion is free only for individuals and companies of up to 3 people, and Jeffi has more, so it would need a paid company licence. HTML with a paused GSAP timeline gives the same frame-exact output: the renderer seeks the timeline to each frame's time before taking the screenshot, so a render is deterministic and does not depend on machine speed.

**Audio.** No third-party music. `audio/synth.mjs` writes each video's soundtrack from the video's id: a pad, a plucked arpeggio, soft drums and a sub bass in a key and tempo picked by the seed, plus an effect for each cue the stage reports (whoosh, pop, tick, ding, stamp, typing). It uses no samples, so the soundtrack is ours and free for commercial use on every platform. `audio/loudness.mjs` then masters each soundtrack to -14 LUFS integrated (ITU-R BS.1770-4) with true peaks limited to -2.5 dBTP, so the AAC encoder's overshoot still leaves the file under -1 dBTP. Each encoded file is measured again with ffmpeg's EBU R128 meter, and those values go in `meta.json` and the manifest. The manifest records this per video. `--audio none` renders silent videos. No paid AI voice, music or video generation is used.

**Fonts and icons.** Fraunces, Inter and Noto Sans (Devanagari, Bengali, Gujarati, Tamil, Telugu, Kannada and Malayalam) are under the SIL Open Font License, installed from Fontsource. Icons are Lucide (ISC), copied from the repo's `lucide-react` by `build-icons.mjs` into `stage/icons.js`. The app icons and names on the app wall come from `controller-service/src/app/(ecom)/ecom/apps.ts`, and the language lines from `infra/shared/i18n`.

**Brand.** The colours, the band gradient and Fraunces with `"SOFT" 100` follow the ecom site's own stylesheet, so the videos match the page they link to.

## Writing a new video

Add an entry to the right `content/series/*.mjs` file (see `content/SCHEMA.md`), cite the facts it relies on, and run `node check-content.mjs`. A claim that is not in `facts.mjs` needs a new fact with its source first. Then `node build-docs.mjs` to refresh the review copies.
