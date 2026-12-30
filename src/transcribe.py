"""Speech to words with start and end times. Runs offline."""

import subprocess

import numpy as np

import models

RATE = 16000


def transcribe(source, workdir, progress):
    import sherpa_onnx

    raw = workdir / "speech.pcm"
    r = subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(source), "-map", "0:a:0", "-ac", "1",
                        "-ar", str(RATE), "-f", "s16le", str(raw)], capture_output=True, text=True)
    if r.returncode or raw.stat().st_size < RATE:
        raise SystemExit("This video has no sound I can read, so there is no speech to clip.")
    audio = np.memmap(raw, "<i2", "r")

    folder = models.speech()
    part = lambda name: str(folder / f"{name}.int8.onnx")
    engine = sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=part("encoder"), decoder=part("decoder"), joiner=part("joiner"),
        tokens=str(folder / "tokens.txt"), num_threads=4, model_type="nemo_transducer")
    config = sherpa_onnx.VadModelConfig()
    config.silero_vad.model = str(models.vad())
    config.silero_vad.min_silence_duration = 0.35
    config.silero_vad.max_speech_duration = 24
    config.sample_rate = RATE
    vad = sherpa_onnx.VoiceActivityDetector(config, buffer_size_in_seconds=60)
    words = []

    def drain():
        while not vad.empty():
            seg = vad.front
            # A little air on both sides keeps first and last sounds intact.
            a = max(0, seg.start - RATE // 7)
            b = min(len(audio), seg.start + len(seg.samples) + RATE // 7)
            vad.pop()
            stream = engine.create_stream()
            stream.accept_waveform(RATE, np.asarray(audio[a:b], np.float32) / 32768)
            engine.decode_stream(stream)
            words.extend(join_tokens(stream.result.tokens, stream.result.timestamps, a / RATE, b / RATE))

    step = 512
    for i in range(0, len(audio) - step, step):
        vad.accept_waveform(np.asarray(audio[i:i + step], np.float32) / 32768)
        drain()
        if i % (step * 300) == 0:
            progress(i / len(audio))
    vad.flush()
    drain()
    seconds = len(audio) / RATE
    del audio
    raw.unlink()
    if not words:
        raise SystemExit("I could not hear any speech in this video.")
    return {"duration": seconds, "words": words}


def join_tokens(tokens, times, offset, limit):
    out = []
    for i, (tok, t) in enumerate(zip(tokens, times)):
        begin = offset + t
        after = offset + times[i + 1] if i + 1 < len(times) else limit
        end = min(begin + 0.32, max(after, begin + 0.04))
        if tok.startswith((" ", "▁")) or not out:
            out.append({"text": tok.strip(" ▁"), "start": begin, "end": end})
        else:
            out[-1]["text"] += tok
            if any(ch.isalnum() for ch in tok):   # punctuation makes no sound
                out[-1]["end"] = end
    return [{"text": w["text"], "start": round(w["start"], 3), "end": round(w["end"], 3)} for w in out if w["text"]]
