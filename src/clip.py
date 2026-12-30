"""Long video -> shorts. Called by src/pipeline.mjs, one step at a time.

  clip.py find   <source> <workdir> <length> <count> <smart 0|1>
  clip.py plan   <source> <workdir> <clip number>
  clip.py render <source> <workdir> <clip number> <overlay dir> <music> <motion> <style colour> <out.mp4>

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


def soundtrack(source, clip, music, path, cues=()):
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
    import score

    if cues:
        fx = np.zeros((2, total))
        for name, at in cues:
            if name == "whoosh":
                score.add(fx, at - 0.2, score.whoosh(0.4), 0.07)
            else:
                score.add(fx, at, score.hit(), 0.16)
        mix += fx.T.astype(mix.dtype)
    if music != "none":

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


def snap(x):
    """0 to 1 with a small overshoot, like a fast camera operator."""
    x = min(1.0, max(0.0, x))
    return 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2


class Camera:
    """Zoom, shake and blur for every moment, from the rhythm of the speech."""

    PUNCH = {"calm": (0.05, 0, 0), "punchy": (0.14, 0.035, 5), "wild": (0.22, 0.07, 14)}

    def __init__(self, groups, motion):
        self.punch, self.kick, self.shake = self.PUNCH[motion]
        self.ease = 0.9 if motion == "calm" else 0.22
        # Move on new sentences, and inside long ones; never so often that it twitches.
        self.beats = [groups[0][0]["start"]]
        for before, g in zip(groups, groups[1:]):
            since = g[0]["start"] - self.beats[-1]
            if since > (1.2 if before[-1]["text"][-1] in ".!?" else 3.2):
                self.beats.append(g[0]["start"])
        self.hits = [w["start"] for g in groups for w in g if w.get("strong")]

    def at(self, t):
        i = max(0, int(np.searchsorted(self.beats, t, "right")) - 1)
        since = max(0.0, t - self.beats[i])
        level = lambda k: self.punch * (k % 2)
        moving = snap(since / self.ease) if i else 1.0
        zoom = 1 + level(i - 1) + (level(i) - level(i - 1)) * moving if i else 1.0
        zoom += min(0.06, 0.013 * since)
        blur = abs(level(i) - level(i - 1)) * max(0.0, 1 - since / self.ease) if i else 0.0
        last = [t - h for h in self.hits if 0 <= t - h < 0.5]
        jolt = float(np.exp(-last[-1] * 9)) if last else 0.0
        shift = (self.shake * jolt * np.sin(t * 95), self.shake * jolt * np.cos(t * 78))
        return max(1.0, zoom + self.kick * jolt), blur, shift


def finish_look():
    """Gentle contrast curve plus darker corners, as lookup tables."""
    x = np.linspace(0, 1, 256)
    curve = (255 * (x + 0.10 * np.sin(2 * np.pi * (x - 0.5)) / 2)).clip(0, 255).astype(np.uint8)
    yy, xx = np.mgrid[-1:1:240j, -1:1:135j]
    shade = 1 - 0.34 * np.clip(np.hypot(xx * 0.8, yy) - 0.62, 0, 1) ** 1.4
    shade = cv2.resize((shade * 255).astype(np.uint8), (1080, 1920), interpolation=cv2.INTER_CUBIC)
    return curve, cv2.merge([shade] * 3)


def render(source, work, n, overlay, music, motion, colour, out):
    clip, _ = load(work, n)
    plan_ = json.loads((work / f"plan-{n}.json").read_text(encoding="utf-8"))
    a, b = clip["pieces"][0][0], clip["pieces"][-1][1]
    w, h, vf = reframe.frame_size(source, a)
    sound = work / f"sound-{n}.wav"
    camera = Camera(plan_["groups"], motion)
    cues = [] if motion == "calm" else ([("whoosh", b) for b in camera.beats[1:]] + [("hit", h) for h in camera.hits])
    soundtrack(source, clip, music, sound, cues)
    curve, shade = finish_look()
    paint = tuple(int(colour[i:i + 2], 16) for i in (5, 3, 1))
    total = int(round(clip["length"] * reframe.FPS))
    tmp = out.with_name(out.stem + ".part.mp4")
    enc = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", "1080x1920", "-r", str(reframe.FPS),
                            "-i", "-", "-i", str(sound), "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-colorspace", "bt709", "-color_primaries", "bt709",
                            "-color_trc", "bt709", "-c:a", "aac", "-b:a", "192k", "-t", f"{clip['length']}", "-movflags", "+faststart", str(tmp)],
                           stdin=subprocess.PIPE)
    starts = np.cumsum([0] + [y - x for x, y in clip["pieces"]])
    stream, index, img = reframe.frames(source, a, b - a + 0.5, (w, h), vf), -1, None
    shot, shown, cut_at = 0, 0, -9.0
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
        zoom, blur, shift = camera.at(t)
        s = plan_["shots"][shot]
        if shot != shown:
            shown, cut_at = shot, t
        # A new camera shot lands with a quick push and a soft flash.
        fresh = 0.0 if motion == "calm" else float(np.exp(-(t - cut_at) * 13))
        pic = reframe.compose(img, s, index - s["from"], zoom + 0.16 * fresh, shift)
        pic = reframe.rush(pic, blur * 0.7 + 0.12 * fresh)
        pic = cv2.multiply(cv2.LUT(pic, curve), shade, scale=1 / 255)
        if fresh > 0.05:
            pic = cv2.addWeighted(pic, 1, np.full_like(pic, 255), 0.35 * fresh, 0)
        layer = cv2.imread(str(overlay / f"{k:05}.png"), cv2.IMREAD_UNCHANGED)
        blend(pic, layer[:360], title_at)
        blend(pic, layer[360:], 690 if s["mode"] == "split" else 1105)
        if motion != "calm":
            pic[-12:, :max(1, int(1080 * (k + 1) / total))] = paint   # how much is left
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
        render(source, work, int(rest[0]), Path(rest[1]), rest[2], rest[3], rest[4], Path(rest[5]))
