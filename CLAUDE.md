# Gold Shorts

Two tools share this repo: the app that cuts long videos into shorts (`npm start`, `src/pipeline.mjs`) and animated videos from a script (`gold.mjs make`). `player/captions.js` serves both, so check both after changing it.

## Making an animated short from a script

When asked for a short about a topic, write `shorts/<name>.json` (fields and visuals are in `README.md`; `shorts/black-hole.json` is the reference for quality), then:

1. Run `node gold.mjs still shorts/<name>.json 1 5 9 ...` with one time per scene and look at every frame. Fix overlaps, empty scenes and mistimed cues.
2. Run `node gold.mjs make shorts/<name>.json`.

Writing rules:
- Hook in the first sentence: put the viewer inside the situation. No greetings or "in this video".
- 8 to 10 scenes for 60 seconds, about 150 words. One idea per scene, short spoken sentences.
- Check every fact and number. Do not invent statistics.
- Mark one or two words per scene with `*stars*`. Callouts are rare and should not repeat the subtitle.
- Tie numbers and reveals to spoken words with `cues`. Vary visuals; never use the same one twice in a row.
- Vary `energy`: build it up, and drop it just before the biggest reveal.
- End on a question or a line that loops back to the opening.
- If no visual fits the topic, add one to `player/visuals.js`. Do not force a poor match.

Keep the subtitle area (y 1250–1500) and the top 180 px free of important detail.
