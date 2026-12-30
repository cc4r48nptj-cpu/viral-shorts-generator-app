"""Original soundtrack and sound effects, synthesised from scratch (no samples)."""

import numpy as np

SR = 48000
rng = np.random.default_rng(7)

# Four chords per mood, as MIDI notes. One chord lasts two bars.
MOODS = {
    "dark": dict(bpm=96, chords=[[45, 52, 57, 60], [41, 48, 57, 60], [38, 50, 57, 65], [40, 52, 56, 59]]),
    "epic": dict(bpm=112, chords=[[38, 50, 57, 65], [46, 53, 58, 62], [41, 53, 57, 60], [48, 52, 55, 64]]),
    "bright": dict(bpm=118, chords=[[48, 55, 60, 64], [43, 50, 59, 62], [45, 52, 57, 60], [41, 48, 57, 60]]),
}


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def band(x, lo, hi):
    f = np.fft.rfftfreq(len(x), 1 / SR)
    gain = 1 / np.sqrt(1 + (lo / np.maximum(f, 1e-3)) ** 6) / np.sqrt(1 + (f / hi) ** 6)
    return np.fft.irfft(np.fft.rfft(x) * gain, len(x))


def add(bus, at, sound, gain=1.0, pan=0.0):
    i = int(at * SR)
    if i < 0:
        sound, i = sound[-i:], 0
    n = min(len(sound), bus.shape[1] - i)
    if n > 0:
        bus[0, i:i + n] += sound[:n] * gain * min(1, 1 - pan)
        bus[1, i:i + n] += sound[:n] * gain * min(1, 1 + pan)


def secs(d):
    return np.arange(int(d * SR)) / SR


def boom():
    t = secs(2.2)
    body = np.sin(2 * np.pi * (34 * t + 60 / 9 * (1 - np.exp(-9 * t)))) * np.exp(-2.4 * t)
    crack = band(rng.standard_normal(len(t)), 80, 1800) * np.exp(-16 * t) * 0.6
    return np.tanh(1.8 * (body + crack))


def whoosh(d=0.75):
    t = secs(d)
    out = np.zeros(len(t))
    noise = rng.standard_normal(len(t))
    for k, (lo, hi) in enumerate([(150, 400), (400, 1000), (1000, 2500), (2500, 6000)]):
        centre = d * (0.45 + 0.13 * k)
        out += band(noise, lo, hi) * np.exp(-((t - centre) / (0.13 * d)) ** 2)
    return out * np.minimum(1, (d - t) / 0.04)


def riser(d=2.0):
    t = secs(d)
    x = t / d
    tone = sum(np.sin(2 * np.pi * r * (110 * t + 165 * t**2 / d)) for r in (1, 1.007, 1.5))
    return (tone * 0.16 + band(rng.standard_normal(len(t)), 1500, 9000) * 0.5) * x**2.5


def hit():
    t = secs(0.5)
    return (np.sin(2 * np.pi * (70 * t + 5 * (1 - np.exp(-30 * t)))) * np.exp(-11 * t)
            + 0.35 * band(rng.standard_normal(len(t)), 900, 5000) * np.exp(-45 * t))


def tick():
    t = secs(0.05)
    return np.sin(2 * np.pi * 2300 * t) * np.exp(-130 * t)


SFX = {"boom": boom, "riser": riser, "hit": hit}


def reverb(bus, d=2.4, mix=0.3):
    n = int(d * SR)
    size = bus.shape[1] + n
    env = np.exp(-np.arange(n) / SR * 3.2)
    wet = np.zeros_like(bus)
    for c in range(2):
        ir = band(rng.standard_normal(n) * env, 250, 6000)
        ir /= np.sqrt((ir**2).sum())
        wet[c] = np.fft.irfft(np.fft.rfft(bus[c], size) * np.fft.rfft(ir, size), size)[:bus.shape[1]]
    return bus + mix * wet


def compose(total, scenes, mood):
    """`scenes` need start, energy, sfx, hits. Returns (music, effects), stereo."""
    spec = MOODS[mood]
    beat = 60 / spec["bpm"]
    n = int(total * SR)
    t = np.arange(n) / SR
    pads, drums, arps, fx = (np.zeros((2, n)) for _ in range(4))

    # Energy glides between scenes and steers how busy the music is.
    xs, ys = [], []
    for s in scenes:
        xs += [s["start"] + 0.05, max(s["start"] + 0.06, s["end"] - 0.05)]
        ys += [s["energy"]] * 2
    energy = np.interp(t, xs, ys)
    level = lambda at: float(np.interp(at, xs, ys))

    span = 8 * beat
    for b in range(int(total / span) + 1):
        chord = spec["chords"][b % 4]
        d = span + 1.2
        tt = secs(d)
        env = np.minimum(1, tt / 0.9) * np.minimum(1, (d - tt) / 1.2)
        for note in chord:
            for side, cents in ((-0.6, -6), (0.6, 6)):
                f = hz(note) * 2 ** (cents / 1200)
                wave = sum(np.sin(2 * np.pi * f * h * tt + h) / h**1.7 for h in range(1, 7))
                add(pads, b * span, wave * env, 0.05, side)
        sub = np.sin(2 * np.pi * hz(chord[0] - 12) * tt) * env
        add(pads, b * span, sub, 0.16)

    kick_t = secs(0.32)
    kick = np.sin(2 * np.pi * (46 * kick_t + 4 * (1 - np.exp(-32 * kick_t)))) * np.exp(-9 * kick_t)
    hat_t = secs(0.05)
    hat = band(rng.standard_normal(len(hat_t)), 6000, 14000) * np.exp(-85 * hat_t)
    duck = np.ones(n)
    for k in range(int(total / beat) + 1):
        e = level(k * beat)
        if e > 0.35:
            add(drums, k * beat, kick, 0.55 * e)
            i = int(k * beat * SR)
            m = min(n - i, int(0.3 * SR))
            if m > 0:
                duck[i:i + m] = np.minimum(duck[i:i + m], 1 - 0.55 * e * np.exp(-np.arange(m) / SR * 11))
        for q in range(4):
            at = (k + q / 4) * beat
            if e > 0.5:
                add(drums, at, hat, 0.1 * e * (1 if q == 2 else 0.45), 0.25)

    pluck_t = secs(0.45)
    for k in range(int(total / (beat / 2)) + 1):
        at = k * beat / 2
        e = level(at)
        if e < 0.25:
            continue
        chord = spec["chords"][int(at / span) % 4]
        f = hz(chord[[1, 2, 3, 2, 1, 3, 2, 3][k % 8]] + 12)
        wave = (np.sin(2 * np.pi * f * pluck_t) + 0.35 * np.sin(4 * np.pi * f * pluck_t)) * np.exp(-9 * pluck_t)
        for echo in range(3):
            add(arps, at + echo * beat * 0.75, wave, 0.09 * e * 0.45**echo, [-0.4, 0.5, -0.6][echo])

    for i, s in enumerate(scenes):
        if i:
            add(fx, s["start"] - 0.5, whoosh(), 0.42, 0.3 * (-1) ** i)
        for name in s["sfx"]:
            if name == "riser":
                add(fx, s["end"] - 2.0, riser(), 0.3)
            elif name == "ticks":
                for k in range(int((s["end"] - s["start"]) * 2)):
                    add(fx, s["start"] + k / 2, tick(), 0.22, 0.3 * (-1) ** k)
            else:
                add(fx, s["start"], SFX[name](), 0.6)
        for at in s["hits"]:
            add(fx, at, hit(), 0.45)

    music = reverb((pads * (0.55 + 0.45 * energy) + arps) * duck, mix=0.35) + drums
    fade = np.minimum(1, t / 0.4) * np.minimum(1, (total - t) / 0.5)
    return music * fade, reverb(fx, 1.8, 0.25) * np.minimum(1, (total - t) / 0.15)
