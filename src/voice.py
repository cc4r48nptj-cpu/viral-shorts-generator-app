"""Text -> narration with an exact start/end time for every word."""

import difflib
import hashlib
import os
import re
import sys
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"
MODELS = CACHE / "models"
BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
FILES = {
    "kokoro-v1.0.int8.onnx": "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}
# The node that holds how many frames each phoneme lasts. The published model
# keeps it internal; we expose it so subtitles follow the real speech.
DURATION_NODE = "/encoder/Clip_output_0"


def ensure_models():
    MODELS.mkdir(parents=True, exist_ok=True)
    for name, digest in FILES.items():
        path = MODELS / name
        if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == digest:
            continue
        print(f"  downloading {name} ...", file=sys.stderr)
        tmp = path.with_suffix(".part")
        urllib.request.urlretrieve(BASE + name, tmp)
        if hashlib.sha256(tmp.read_bytes()).hexdigest() != digest:
            tmp.unlink()
            raise SystemExit(f"{name}: checksum mismatch, please run again")
        tmp.replace(path)

    timed = MODELS / "kokoro-timed.onnx"
    if not timed.exists():
        import onnx

        model = onnx.load(MODELS / "kokoro-v1.0.int8.onnx")
        model.graph.node.append(
            onnx.helper.make_node("Identity", [DURATION_NODE], ["duration"])
        )
        model.graph.output.append(
            onnx.helper.make_empty_tensor_value_info("duration")
        )
        tmp = timed.with_suffix(".part")
        onnx.save(model, tmp)
        tmp.replace(timed)
    return timed, MODELS / "voices-v1.0.bin"


_engine = None


def engine():
    global _engine
    if _engine is None:
        from kokoro_onnx import Kokoro

        model, voices = ensure_models()
        _engine = Kokoro(str(model), str(voices))
        if not _engine.has_timings:
            raise SystemExit("voice model has no timings; delete .cache/models and retry")
    return _engine


def parse(text):
    """Split '*big* word' markup into display words."""
    words = []
    for raw in text.split():
        strong = bool(re.match(r"^\W*\*.+\*\W*$", raw))
        words.append({"text": raw.replace("*", ""), "strong": strong})
    return words


def align(words, spoken, lang):
    """Find each written word in the phoneme stream.

    The phonemizer sometimes glues words together ("of the"), so counting
    spaces is unreliable. Matching against each word phonemized alone is not.
    """
    tok = engine().tokenizer
    skip = set(" .,!?;:—…\"“”'")
    stream = [p for p in spoken if p.phoneme not in skip]
    heard = "".join(p.phoneme for p in stream)
    solo, starts = "", []
    for w in words:
        starts.append(len(solo))
        solo += "".join(c for c in tok.phonemize(w["text"], lang) if c not in skip)

    a, b = [0], [0]
    for m in difflib.SequenceMatcher(None, solo, heard, autojunk=False).get_matching_blocks():
        if m.size:
            a += [m.a, m.a + m.size]
            b += [m.b, m.b + m.size]
    a.append(len(solo))
    b.append(len(heard))
    at = [int(round(x)) for x in np.interp(starts, a, b)]
    out = []
    for i, w in enumerate(words):
        first = min(at[i], len(stream) - 1)
        last = (at[i + 1] if i + 1 < len(words) else len(stream)) - 1
        last = max(first, last)
        out.append({**w, "start": stream[first].start, "end": stream[last].end})
    return out


def speak(text, voice, speed, lang):
    """Return (24 kHz mono audio, words). Results are cached on disk."""
    key = hashlib.sha256(repr(("v1", text, voice, round(speed, 3), lang)).encode())
    path = CACHE / "voice" / f"{key.hexdigest()[:24]}.npz"
    if path.exists():
        z = np.load(path)
        audio = z["audio"]
        words = [
            {**w, "start": float(s), "end": float(e)}
            for w, (s, e) in zip(parse(text), z["times"])
        ]
        return audio, words
    words = parse(text)
    audio, rate, spoken = engine().create_timed(
        " ".join(w["text"] for w in words), voice=voice, speed=speed, lang=lang,
        sentence_pause=0.28, clause_pause=0.1,
    )
    assert rate == 24000
    words = align(words, spoken, lang)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.stem}.{os.getpid()}.npz")
    np.savez(tmp, audio=audio, times=np.array([[w["start"], w["end"]] for w in words]))
    tmp.replace(path)
    return audio, words
