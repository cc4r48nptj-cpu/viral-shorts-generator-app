"""Long video -> shorts. Called by src/pipeline.mjs, one step at a time.

  clip.py find   <source> <workdir> <length> <count> <smart 0|1>
  clip.py plan   <source> <workdir> <clip number>
  clip.py render <source> <workdir> <clip number> <overlay dir> <music> <out.mp4>

Progress goes to stdout as JSON lines.
"""

import json
import os
import subprocess
import sys
import wave
from pathlib import Path

import cv2
import numpy as np

import moments
import reframe
from audio import subtitle_groups

RATE = 48000


def say(**message):
    print(json.dumps(message), flush=True)


def save(path, data):
    tmp = path.with_name(path.name + ".part")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


def find(source, work, length, count, smart):
    cache = work / "transcript.json"
    if cache.exists():
        script = json.loads(cache.read_text(encoding="utf-8"))
    else:
        from transcribe import transcribe

        script = transcribe(source, work, lambda p: say(stage="Listening to the video", progress=p))
        save(cache, script)
    words = script["words"]
    say(stage="Finding the best moments", progress=0.0)
    found, note = [], None
    if smart:
        try:
            found = moments.pick_with_claude(words, length, count)
            if not found:
                note = "Claude's picks did not fit this length, so I used the built-in picker."
        except Exception as e:  # missing key, no credit, offline: the app must still work
            why = "no API key found; see the README" if isinstance(e, TypeError) else type(e).__name__
            note = f"Claude was not available ({why}), so I used the built-in picker."
    found = found or moments.pick(words, length, count)
    if not found:
        raise SystemExit(f"There is not enough talking in this video for a {length:g} second short. Try a shorter length.")
    if len(found) < count and not note:
        note = f"Only {len(found)} separate moments of this length fit in the video."
    clips = []
    for c in found:
        parts = moments.pieces(words, c["first"], c["last"])
        speed = moments.length_of(parts) / length
        clips.append({**c, "length": length, "speed": speed, "pieces": parts,
                      "text": moments.text_of(words, c["first"], c["last"])})
    save(work / "clips.json", clips)
    say(clips=[{k: c[k] for k in ("title", "score", "why", "text")} | {"at": c["pieces"][0][0]} for c in clips], note=note)


def load(work, n):
    clip = json.loads((work / "clips.json").read_text(encoding="utf-8"))[n]
    words = json.loads((work / "transcript.json").read_text(encoding="utf-8"))["words"]
    return clip, [dict(w) for w in words[clip["first"]:clip["last"] + 1]]


def plan(source, work, n):
    """Camera plan and caption times on the finished clip's own clock."""
    clip, words = load(work, n)
    a, b = clip["pieces"][0][0], clip["pieces"][-1][1]
    w, h, _ = reframe.frame_size(source, a)
    shots = reframe.study(source, a, b - a, w / h)
    starts = np.cumsum([0] + [y - x for x, y in clip["pieces"]])
    part = 0
    for word in words:
        while part + 1 < len(clip["pieces"]) and word["start"] >= clip["pieces"][part + 1][0]:
            part += 1
        shift = starts[part] - clip["pieces"][part][0]
        word["start"] = float((word["start"] + shift) / clip["speed"])
        word["end"] = float((word["end"] + shift) / clip["speed"])
    groups = subtitle_groups(moments.emphasise(words))
    save(work / f"plan-{n}.json", {"length": clip["length"], "shots": shots, "groups": groups})
    say(planned=n)


def soundtrack(source, clip, music, path):
    a, b = clip["pieces"][0][0], clip["pieces"][-1][1]
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", str(source), "-map", "0:a:0",
                          "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    sound = np.frombuffer(raw, "<f4").reshape(-1, 2)
    fade = np.linspace(0, 1, int(0.008 * RATE))[:, None]
    parts = []
    for x, y in clip["pieces"]:
        want = int(round((y - x) * RATE))
        p = sound[int((x - a) * RATE):][:want].copy()
        p = np.pad(p, ((0, want - len(p)), (0, 0)))
        p[:len(fade)] *= fade
        p[-len(fade):] *= fade[::-1]
        parts.append(p)
    # atempo changes speed without changing the pitch of the voice.
    voice = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-",
                            "-af", f"atempo={clip['speed']:.6f},loudnorm=I=-15:TP=-2:LRA=11", "-ar", str(RATE), "-f", "f32le", "-"],
                           input=np.concatenate(parts).tobytes(), capture_output=True, check=True).stdout
    total = int(clip["length"] * RATE)
    voice = np.frombuffer(voice, "<f4").reshape(-1, 2)[:total]
    mix = np.pad(voice, ((0, total - len(voice)), (0, 0)))
    if music != "none":
        import score

        scene = [{"start": 0, "end": clip["length"], "energy": 0.55, "sfx": ["hit"], "hits": []}]
        tune, fx = score.compose(clip["length"], scene, music)
        tune = (tune + fx * 0.4)[:, :total].T
        tune *= 0.1 / (np.sqrt((tune**2).mean()) + 1e-9)
        win = int(0.2 * RATE)
        loud = np.convolve(np.abs(mix).mean(1), np.ones(win) / win, "same")
        mix[:len(tune)] += tune * (1 - 0.6 * np.clip(loud / 0.04, 0, 1))[:len(tune), None]
    with wave.open(str(path), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((np.clip(mix, -0.89, 0.89) * 32767).astype("<i2").tobytes())


def blend(img, layer, y):
    """Paint a transparent strip onto the picture at height y."""
    rows = np.flatnonzero(layer[:, :, 3].any(1))
    if not len(rows):
        return
    r0, r1 = rows[0], rows[-1] + 1
    strip = layer[r0:r1].astype(np.uint16)
    under = img[y + r0:y + r1]
    alpha = strip[:, :, 3:]
    under[:] = ((strip[:, :, :3] * alpha + under * (255 - alpha) + 127) // 255).astype(np.uint8)


def render(source, work, n, overlay, music, out):
    clip, _ = load(work, n)
    plan_ = json.loads((work / f"plan-{n}.json").read_text(encoding="utf-8"))
    a, b = clip["pieces"][0][0], clip["pieces"][-1][1]
    w, h, vf = reframe.frame_size(source, a)
    sound = work / f"sound-{n}.wav"
    soundtrack(source, clip, music, sound)
    total = int(round(clip["length"] * reframe.FPS))
    tmp = out.with_name(out.stem + ".part.mp4")
    enc = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", "1080x1920", "-r", str(reframe.FPS),
                            "-i", "-", "-i", str(sound), "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-colorspace", "bt709", "-color_primaries", "bt709",
                            "-color_trc", "bt709", "-c:a", "aac", "-b:a", "192k", "-t", f"{clip['length']}", "-movflags", "+faststart", str(tmp)],
                           stdin=subprocess.PIPE)
    starts = np.cumsum([0] + [y - x for x, y in clip["pieces"]])
    beats = [g[0]["start"] for i, g in enumerate(plan_["groups"]) if i == 0 or plan_["groups"][i - 1][-1]["text"][-1] in ".!?"]
    stream, index, img = reframe.frames(source, a, b - a + 0.5, (w, h), vf), -1, None
    shot = 0
    # Keep the title off faces: under the chin, or above the picture.
    title_at = {"fill": 985, "split": 560, "fit": 170}[plan_["shots"][0]["mode"]]
    for k in range(total):
        t = k / reframe.FPS
        inside = t * clip["speed"]
        part = min(int(np.searchsorted(starts, inside, "right")) - 1, len(clip["pieces"]) - 1)
        x, y = clip["pieces"][part]
        want = int(round((min(x + inside - starts[part], y) - a) * reframe.FPS))
        while index < want:
            nxt = next(stream, None)
            if nxt is None:
                break
            img, index = nxt, index + 1
        if img is None:
            raise SystemExit("I cannot read this part of the video.")
        while shot + 1 < len(plan_["shots"]) and index >= plan_["shots"][shot + 1]["from"]:
            shot += 1
        # Punch in on every second sentence, and creep forward in between.
        beat = max(0, int(np.searchsorted(beats, t + 0.03, "right")) - 1)
        zoom = (1.13 if beat % 2 else 1.0) + min(0.05, 0.012 * (t - beats[beat] if beat < len(beats) else 0))
        s = plan_["shots"][shot]
        pic = reframe.compose(img, s, index - s["from"], max(1.0, zoom)).copy()
        layer = cv2.imread(str(overlay / f"{k:05}.png"), cv2.IMREAD_UNCHANGED)
        blend(pic, layer[:360], title_at)
        blend(pic, layer[360:], 690 if s["mode"] == "split" else 1105)
        enc.stdin.write(pic.tobytes())
        if k % 15 == 0:
            say(progress=k / total)
    stream.close()
    enc.stdin.close()
    if enc.wait():
        raise SystemExit("ffmpeg could not write the video.")
    sound.unlink()
    os.replace(tmp, out)
    say(done=str(out))


if __name__ == "__main__":
    step, source, work, *rest = sys.argv[1:]
    source, work = Path(source), Path(work)
    if step == "find":
        find(source, work, float(rest[0]), int(rest[1]), rest[2] == "1")
    elif step == "plan":
        plan(source, work, int(rest[0]))
    elif step == "render":
        render(source, work, int(rest[0]), Path(rest[1]), rest[2], Path(rest[3]))
