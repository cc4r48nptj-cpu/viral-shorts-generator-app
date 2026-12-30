"""Turns landscape footage into 9:16 by following faces."""

import subprocess

import cv2
import numpy as np
import onnxruntime as ort

import models

FPS = 30
W, H = 1080, 1920
NORMAL = "scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1"
_net = None


def frames(source, start, seconds, size, vf):
    w, h = size
    cmd = ["ffmpeg", "-v", "error", "-ss", f"{start:.3f}", "-t", f"{seconds:.3f}", "-i", str(source), "-map", "0:v:0",
           "-vf", f"{vf},fps={FPS}", "-pix_fmt", "bgr24", "-f", "rawvideo", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, bufsize=w * h * 3)
    try:
        while len(buf := p.stdout.read(w * h * 3)) == w * h * 3:
            yield np.frombuffer(buf, np.uint8).reshape(h, w, 3)
    finally:
        p.stdout.close()
        p.kill()
        p.wait()


def frame_size(source, at):
    """Real picture size after rotation and pixel aspect, capped at 1440 lines."""
    vf = f"{NORMAL},scale=-2:'min(1440,ih)'"
    r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{at:.3f}", "-i", str(source), "-map", "0:v:0", "-vf", vf,
                        "-frames:v", "1", "-f", "image2pipe", "-c:v", "bmp", "-"], capture_output=True)
    img = cv2.imdecode(np.frombuffer(r.stdout, np.uint8), cv2.IMREAD_COLOR) if r.stdout else None
    if img is None:
        raise SystemExit("I cannot read a picture from this video.")
    return img.shape[1], img.shape[0], vf


def find_faces(img):
    """Faces in a 640x480 frame as (centre x, centre y, width, height), all 0..1."""
    global _net
    if _net is None:
        opts = ort.SessionOptions()
        opts.log_severity_level = 3
        _net = ort.InferenceSession(str(models.face()), opts, providers=["CPUExecutionProvider"])
    x = (img[:, :, ::-1].astype(np.float32) - 127) / 128
    scores, boxes = _net.run(None, {"input": x.transpose(2, 0, 1)[None]})
    keep = scores[0, :, 1] > 0.75
    s, b = scores[0, keep, 1], boxes[0, keep]
    if not len(s):
        return []
    rects = [[float(x0 * 640), float(y0 * 480), float((x1 - x0) * 640), float((y1 - y0) * 480)] for x0, y0, x1, y1 in b]
    out = []
    for i in np.array(cv2.dnn.NMSBoxes(rects, s.astype(float).tolist(), 0.75, 0.35)).flatten():
        x0, y0, x1, y1 = b[i]
        if y1 - y0 > 0.05:
            out.append(((x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0))
    return out


def study(source, start, seconds, aspect):
    """Split into camera shots and choose a layout for each one."""
    prev, cuts, seen, n = None, [0], [], 0
    for img in frames(source, start, seconds, (640, 480), "scale=640:480"):
        tiny = cv2.cvtColor(cv2.resize(img, (64, 36), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY).astype(np.int16)
        if prev is not None and np.abs(tiny - prev).mean() > 24 and n - cuts[-1] > 6:
            cuts.append(n)
        prev = tiny
        if (n - cuts[-1]) % 5 == 0:
            seen.append((n, find_faces(img)))
        n += 1
    shots = []
    for a, b in zip(cuts, cuts[1:] + [max(n, 1)]):
        shots.append({"from": a, "to": b, **layout([(k, f) for k, f in seen if a <= k < b], a, b, aspect)})
    return shots


def layout(seen, a, b, aspect):
    if aspect <= 0.62:                       # already vertical
        return {"mode": "fill", "x": [0.5] * (b - a), "y": [0.5] * (b - a)}
    people = []                              # tracks of nearby detections
    for k, found in seen:
        for f in found:
            best = min(people, key=lambda p: abs(p[-1][1][0] - f[0]), default=None)
            if best is not None and abs(best[-1][1][0] - f[0]) < 0.13 and best[-1][0] != k:
                best.append((k, f))
            else:
                people.append([(k, f)])
    people = [p for p in people if len(p) >= max(1, 0.45 * len(seen))]
    size = lambda p: float(np.median([f[3] for _, f in p]))
    mid = lambda p: float(np.median([f[0] for _, f in p]))
    people = sorted(people, key=size, reverse=True)
    if not people:
        return {"mode": "fit"}
    window = (9 / 16) / aspect               # width of a 9:16 crop, 0..1
    main = people[0]
    other = next((p for p in people[1:] if size(p) > 0.5 * size(main) and abs(mid(p) - mid(main)) > window * 0.7), None)
    if other is not None and b - a > FPS * 1.2:
        pair = sorted([main, other], key=mid)
        gap = mid(pair[1]) - mid(pair[0])
        return {"mode": "split", "gap": gap, "faces": [
            [float(np.median([f[i] for _, f in p])) for i in range(4)] for p in pair]}
    at = np.arange(a, b)
    path = lambda i: smooth(np.interp(at, [k for k, _ in main], [f[i] for _, f in main]))
    return {"mode": "fill", "x": path(0).tolist(), "y": path(1).tolist()}


def smooth(v, sigma=22):
    """A steady camera operator: ignores small movements, glides on big ones."""
    r = 3 * sigma
    k = np.exp(-np.arange(-r, r + 1) ** 2 / (2 * sigma**2))
    return np.convolve(np.pad(v, r, mode="edge"), k / k.sum(), "valid")


def crop(img, cx, cy, cw, ch, w, h):
    ih, iw = img.shape[:2]
    cw, ch = min(cw, iw), min(ch, ih)
    x = min(max(cx - cw / 2, 0), iw - cw)
    y = min(max(cy - ch / 2, 0), ih - ch)
    m = np.float32([[w / cw, 0, -x * w / cw], [0, h / ch, -y * h / ch]])
    return cv2.warpAffine(img, m, (w, h), flags=cv2.INTER_CUBIC if w > cw else cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)


def rush(img, amount):
    """Motion blur towards the centre, for fast zooms."""
    if amount < 0.008:
        return img
    # Work small: the blur hides the difference and it stays quick.
    small = cv2.resize(img, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
    total = small.astype(np.float32)
    for i in range(1, 5):
        z = 1 + amount * i / 4
        total += cv2.warpAffine(small, np.float32([[z, 0, W / 4 * (1 - z)], [0, z, H / 4 * (1 - z)]]), (W // 2, H // 2))
    soft = cv2.resize((total / 5).astype(np.uint8), (W, H), interpolation=cv2.INTER_LINEAR)
    k = min(1.0, amount / 0.05)
    return cv2.addWeighted(soft, k, img, 1 - k, 0)


def compose(img, shot, k, zoom, shift=(0, 0)):
    """One finished 1080x1920 picture. `k` is the frame number inside the shot."""
    ih, iw = img.shape[:2]
    if shot["mode"] == "fill":
        k = min(max(k, 0), len(shot["x"]) - 1)
        cw = min(iw, ih * 9 / 16) / zoom
        ch = cw * 16 / 9
        s = cw / W
        return crop(img, shot["x"][k] * iw + shift[0] * s, shot["y"][k] * ih + 0.1 * ch + shift[1] * s, cw, ch, W, H)
    if shot["mode"] == "split":
        out = np.empty((H, W, 3), np.uint8)
        for i, (x, y, fw, _) in enumerate(shot["faces"]):
            # Wide enough to breathe, narrow enough to leave the other person out.
            cw = min(ih * 9 / 8, iw * max(fw * 1.9, 2 * (shot["gap"] - fw * 0.75))) / zoom
            ch = cw * 8 / 9
            out[i * H // 2:(i + 1) * H // 2] = crop(img, x * iw + shift[0] * cw / W, y * ih + 0.08 * ch + shift[1] * cw / W, cw, ch, W, H // 2)
        out[H // 2 - 3:H // 2 + 3] = 255
        return out
    # No face: show the whole picture over a blurred copy of itself.
    small = crop(img, iw / 2, ih / 2, ih * 9 / 16, ih, 135, 240)
    out = cv2.resize(cv2.GaussianBlur(small, (0, 0), 9), (W, H), interpolation=cv2.INTER_LINEAR)
    out = (out * 0.45).astype(np.uint8)
    h = min(H, int(round(W * ih / iw / 2)) * 2)
    z = 1 + (zoom - 1) * 0.35                # keep nearly all of a slide in view
    big = crop(img, iw / 2 + shift[0] * iw / W, ih / 2 + shift[1] * iw / W, iw / z, ih / z, W, h)
    top = (H - h) // 2 - 90 if h < 1500 else (H - h) // 2
    out[top:top + h] = big
    return out
