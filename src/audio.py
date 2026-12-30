"""Script JSON -> timeline.json + mix.wav + subtitles.srt."""

import json
import re
import sys
import wave
from pathlib import Path

import numpy as np

import score
from voice import speak

LEAD = 0.12  # silence between a cut and the first word
GAP = 0.22   # silence after the last word


def upsample2(x):
    """24 kHz -> 48 kHz, band-limited."""
    spec = np.fft.rfft(x)
    out = np.zeros(len(x) + 1, complex)
    out[:len(spec)] = spec
    return np.fft.irfft(out, 2 * len(x)) * 2


def norm(w):
    return re.sub(r"[^\w]", "", w.lower())


def cue(at, words, where):
    """Seconds from scene start: a number, 'word', or 'word#2' (2nd time said)."""
    if isinstance(at, (int, float)):
        return float(at)
    name, _, nth = at.partition("#")
    found = [w for w in words if norm(w["text"]) == norm(name)]
    if len(found) < int(nth or 1):
        raise SystemExit(f"{where}: cue '{at}' is not a word spoken in this scene")
    return found[int(nth or 1) - 1]["start"]


# Words that belong with the next one: a line should not end on them.
LEANING = set("a an the of to in on at by for from with and or but so if as than that this these those my your his her its our "
              "their is are was were be i you he she it we they i'm you're it's not no very just because about into after before".replace("'", "").split())


def subtitle_groups(words, limit=18, most=4):
    """Break narration into short on-screen phrases that read naturally."""
    groups, clause = [], []
    for i, w in enumerate(words):
        clause.append(w)
        pause = words[i + 1]["start"] - w["end"] if i + 1 < len(words) else 9
        if pause > 0.45 or re.search(r"[.,!?;:…]$", w["text"]):
            groups += phrases(clause, limit, most)
            clause = []
    return groups


def phrases(clause, limit, most):
    """Cheapest way to split a clause; best[j] covers the first j words."""
    best = [(0.0, 0)]
    for j in range(1, len(clause) + 1):
        options = []
        for i in range(max(0, j - most), j):
            size = len(" ".join(w["text"] for w in clause[i:j]))
            if size > limit and j - i > 1:
                continue
            cost = 1 + (max(0, limit - size) / limit) ** 2
            if j < len(clause) and norm(clause[j - 1]["text"]) in LEANING:
                cost += 1.2
            if clause[j - 1]["end"] - clause[i]["start"] < 0.35:   # too quick to read
                cost += 0.8
            options.append((best[i][0] + cost, i))
        best.append(min(options))
    out, j = [], len(clause)
    while j:
        i = best[j][1]
        out.insert(0, clause[i:j])
        j = i
    return out


def stamp(s):
    ms = round(s * 1000)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


def build(script_path, out):
    script = json.loads(Path(script_path).read_text(encoding="utf-8"))
    scenes = script["scenes"]
    voice, lang = script.get("voice", "am_michael"), script.get("lang", "en-us")
    target, speed = script.get("duration"), script.get("speed", 1.0)
    pauses = [LEAD + GAP + s.get("pause", 0) for s in scenes]

    def record(speed):
        clips = [speak(s["say"], voice, speed, lang) for s in scenes]
        return clips, sum(len(a) for a, _ in clips) / 24000

    clips, talk = record(speed)
    slack = 0.0
    if target:
        room = target - sum(pauses)
        for _ in range(3):
            if room * 0.97 <= talk <= room:
                break
            speed = float(np.clip(speed * talk / (room * 0.99), 0.85, 1.25))
            clips, talk = record(speed)
        slack = (room - talk) / len(scenes)
        if slack < 0:
            print(f"  ! script is {-slack * len(scenes):.1f}s too long for {target}s; "
                  "cut some words", file=sys.stderr)
            slack = 0.0
        elif slack > 0.6:
            print(f"  ! script is short for {target}s; add words", file=sys.stderr)
    print(f"  voice {voice} at {speed:.2f}x", file=sys.stderr)

    total = sum(pauses) + talk + slack * len(scenes)
    narration = np.zeros(int(total * score.SR) + score.SR)
    clock, timeline = 0.0, []
    for i, (s, (audio, words), pause) in enumerate(zip(scenes, clips, pauses)):
        where = f"scene {i + 1}"
        length = len(audio) / 24000 + pause + slack
        at = int((clock + LEAD) * score.SR)
        narration[at:at + 2 * len(audio)] += upsample2(audio)
        words = [{**w, "start": w["start"] + LEAD, "end": w["end"] + LEAD} for w in words]
        callouts = [{**c, "at": cue(c.get("at", 0.1), words, where),
                     "until": cue(c["until"], words, where) if "until" in c else length}
                    for c in s.get("callouts", [])]
        cues = {k: cue(v, words, where) for k, v in s.get("cues", {}).items()}
        timeline.append({
            "visual": s["visual"], "params": s.get("params", {}), "start": clock,
            "end": clock + length, "groups": subtitle_groups(words),
            "callouts": callouts, "cues": cues, "palette": s.get("palette", {}),
            "energy": s.get("energy", 0.7), "sfx": s.get("sfx", ["hit"]),
            "hits": [clock + c["at"] for c in callouts],
        })
        clock += length
    narration = narration[:int(total * score.SR)]

    music, fx = score.compose(total, timeline, script.get("music", "dark"))
    narration /= np.abs(narration).max() + 1e-9
    # Music dips while the narrator is talking.
    win = int(0.18 * score.SR)
    loud = np.convolve(np.abs(narration), np.ones(win) / win, "same")
    duck = 1 - 0.5 * np.clip(loud / 0.05, 0, 1)
    n = min(len(narration), music.shape[1])
    mix = 0.75 * narration[:n] + music[:, :n] * 0.55 * duck[:n] + fx[:, :n] * 0.5
    mix = np.tanh(mix * 0.9)
    with wave.open(str(out / "mix.wav"), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(score.SR)
        f.writeframes((mix.T * 32000).astype("<i2").tobytes())

    srt, k = [], 1
    for s in timeline:
        for g in s["groups"]:
            a, b = s["start"] + g[0]["start"], s["start"] + g[-1]["end"]
            srt.append(f"{k}\n{stamp(a)} --> {stamp(b)}\n{' '.join(w['text'] for w in g)}\n")
            k += 1
    (out / "subtitles.srt").write_text("\n".join(srt), encoding="utf-8")
    (out / "timeline.json").write_text(json.dumps({
        "title": script["title"], "duration": total, "palette": script.get("palette", {}),
        "hud": script.get("hud"), "scenes": timeline}, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"  {total:.2f}s, {len(scenes)} scenes", file=sys.stderr)


if __name__ == "__main__":
    folder = Path(sys.argv[2])
    folder.mkdir(parents=True, exist_ok=True)
    build(sys.argv[1], folder)
