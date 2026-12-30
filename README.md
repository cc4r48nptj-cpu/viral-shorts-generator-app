# Gold Shorts

Drop in a long video, set the length, and get vertical shorts with animated subtitles.

- **Exact length.** Choose 10 to 180 seconds. A 23 second short is 23.0 seconds long. Cuts land on sentence ends whenever possible, and speech speed shifts by up to 9% to fit.
- **Finds the moments.** Every stretch is scored for its opening line, emotion, pace and whether it stands alone.
- **Follows faces.** One person is tracked, two people get a split screen, and slides are shown whole over a blurred background.
- **Cuts dead air**, with camera moves, flashes and sound effects in time with the speech. Choose calm, punchy or wild.
- **Word-by-word subtitles** in six styles (gold, pop, box, neon, karaoke, clean), plus an editable hook title and optional original music.

## Use it on the web

[Open in GitHub Codespaces](https://codespaces.new/cc4r48nptj-cpu/viral-shorts-generator-app). Sign in to GitHub, press **Create codespace**, and wait for setup the first time. The app then opens in a new tab. If it does not, open the **Ports** tab and click the address next to *Gold Shorts app*.

- Next time, open it from [github.com/codespaces](https://github.com/codespaces) instead of creating a new one.
- Codespaces has a free monthly allowance, then costs money. Stop the codespace when you finish. See [GitHub's billing page](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces).
- Leave the port set to *Private*, so only you can open the app.
- Your videos are stored in your codespace, so download the shorts you want to keep.

## Use it on your computer

Here your video never leaves your computer.

You need [Node 20+](https://nodejs.org), [Python 3.12+](https://python.org) and [ffmpeg](https://ffmpeg.org/download.html), on macOS, Linux or Windows with WSL. Setup downloads about 2 GB, once.

```bash
./setup.sh
npm start
```

Your browser opens the app at http://127.0.0.1:4600. Without the app:

```bash
node gold.mjs clip podcast.mp4 --length 45 --count 5 --style gold --motion punchy --music none
```

## Good to know

- **Languages:** speech recognition covers English and 24 other European languages. The built-in moment picker looks for English phrases, so use Claude mode for the others.
- **Hook score** is an estimate from the words spoken. It cannot promise views.
- **Speed:** on a 4-core machine, transcribing took about 10 seconds for a 2 minute video, and a 20 second short took about 35 seconds in total. Changing the length later reuses the transcript.
- **Space:** videos you add are copied to `.cache/jobs`. Delete that folder to free space; it also holds the finished shorts, so download those first.
- Only use videos you own or have permission to edit.

## Better picks with Claude (optional)

Tick *Let Claude choose the moments*, or add `--smart`. Claude reads the whole transcript, picks the passages and writes the titles. The transcript, not the video, is sent to Anthropic and billed to your own account. Sign in once before starting the app:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

## Where things are

| File | Job |
|---|---|
| `app/` | The app's page and local server |
| `src/pipeline.mjs` | Runs the steps below in order |
| `src/transcribe.py` | Speech to timed words ([Parakeet](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), through sherpa-onnx) |
| `src/moments.py` | Chooses the moments. Tune the scoring here |
| `src/reframe.py` | Face tracking and 9:16 layouts |
| `src/clip.py` | Sound, timing and final render |
| `player/captions.js` | Subtitle styles and title card |

# Extra: animated shorts from a script

No footage? Write a script and get a fully animated video with voiceover.

```bash
node gold.mjs make shorts/black-hole.json      # the included 60 second example
```

## Write one

```bash
node gold.mjs new deep-ocean                   # copy the template
node gold.mjs preview shorts/deep-ocean.json   # watch it in the browser
node gold.mjs make shorts/deep-ocean.json --draft   # quick low-res check
node gold.mjs make shorts/deep-ocean.json      # final render
```

Or open this folder in Claude Code and ask: *"make a short about the deep ocean"*. `CLAUDE.md` tells it how.

## The script file

```json
{
  "title": "Your final minute inside a black hole",
  "duration": 60,
  "voice": "am_michael",
  "music": "dark",
  "hud": "countdown",
  "palette": { "gold": "#ffb52e", "hot": "#ff5a1f", "cool": "#5aa9ff" },
  "scenes": [
    {
      "visual": "counter",
      "say": "You get about *sixty-six* seconds.",
      "params": { "from": 999, "to": 66, "label": "SECONDS" },
      "cues": { "count": "sixtysix" },
      "callouts": [{ "text": "RUN", "at": "seconds" }],
      "sfx": ["boom"], "energy": 0.8, "pause": 0.3
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `duration` | Optional. Speech speed is adjusted to hit this length. 60 s needs about 150 words |
| `voice` | `am_michael`, `af_heart`, `bm_george`, `bf_emma`, `am_adam`, `af_bella`, and more |
| `lang` | `en-us` (default), `en-gb`, `es`, `fr-fr`, `it`, `pt-br`. Use a matching voice, such as `ef_dora` for Spanish |
| `music` | `dark`, `epic` or `bright` |
| `hud` | `countdown` shows a timer. Leave it out for none |
| `say` | The narration. `*word*` makes that subtitle word big and gold |
| `cues` | Ties a moment in the animation to a spoken word. `"word#2"` means the second time it is said. A number means seconds |
| `palette` | Colors for the whole video. Put one inside a scene to change that scene's mood |
| `callouts` | Big slam-in text. `at` and `until` work like cues |
| `sfx` | `hit`, `boom`, `riser`, `ticks` |
| `energy` | 0 to 1: how busy the music is in this scene |

## Visuals

| Visual | Shows | Params | Cues |
|---|---|---|---|
| `blackhole` | Ray-traced black hole | `from` `to` (distance) `tilt` `roll` `disk` `sky` `source` `astronaut` | `ring` |
| `planet` | Spinning world | `ocean` `clouds` (0–1) `size` `grow` | |
| `tunnel` | Flying through a vortex | `speed` `twist` `core` `astronaut` `arrows` | |
| `well` | Suns falling into bent space | `count` `label` | `count` |
| `counter` | Giant animated number | `from` `to` `label` `suffix` `background` (`tunnel`/`planet`) | `count` |
| `bars` | Racing comparison bars | `items: [{label, value, show}]` `unit` | |
| `clocks` | Two clocks, one slowing down | `a` `b` (labels) | `slow` `red` `freeze` |
| `particles` | Particles collapse, then burst into text | `text` | `form` |
| `stretch` | Astronaut stretched to atoms | | `stretch` `dissolve` |
| `image` | Your own picture with a camera move | `src` (path in this repo) `zoom` `pan` | |

To add one, write a function in `player/visuals.js` and list it in `VISUALS`. It must depend only on the time it is given, never on `Math.random()` or the clock, because frames are drawn in parallel and out of order.

## How script videos work

1. `src/voice.py` speaks each scene with [Kokoro](https://github.com/thewh1teagle/kokoro-onnx) and reads each word's timing from inside the model.
2. `src/score.py` synthesises the music and effects to fit the scene cuts. There are no samples.
3. `player/` draws any moment of the video from the timeline.
4. `gold.mjs` draws the frames in parallel browsers, encodes them with ffmpeg and sets loudness to about −14 LUFS.

The fonts (Anton and Montserrat) are under the SIL Open Font License; copies are in `player/fonts`.
