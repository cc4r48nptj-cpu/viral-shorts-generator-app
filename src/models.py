"""Downloads the speech-to-text and face models once, with checksums."""

import hashlib
import sys
import tarfile
import urllib.request
from pathlib import Path

MODELS = Path(__file__).resolve().parent.parent / ".cache" / "models"
ASR = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"
HUB = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/"
FACE = ("https://raw.githubusercontent.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB/"
        "master/models/onnx/version-RFB-640.onnx")


def fetch(url, path, digest):
    if path.exists():
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    print(f"  downloading {path.name} ...", file=sys.stderr)
    tmp = path.with_name(path.name + ".part")
    urllib.request.urlretrieve(url, tmp)
    with open(tmp, "rb") as f:
        found = hashlib.file_digest(f, "sha256").hexdigest()
    if found != digest:
        tmp.unlink()
        raise SystemExit(f"{path.name}: checksum mismatch, please run again")
    return tmp.replace(path)


def speech():
    folder = MODELS / ASR
    if not (folder / "tokens.txt").exists() or not (folder / "encoder.int8.weights").exists():
        archive = fetch(HUB + ASR + ".tar.bz2", MODELS / "asr.tar.bz2", "45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d")
        with tarfile.open(archive) as tar:
            tar.extractall(MODELS, filter="data")
        archive.unlink()
    return folder


def vad():
    return fetch(HUB + "silero_vad.onnx", MODELS / "silero_vad.onnx", "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6")


def face():
    return fetch(FACE, MODELS / "face-rfb-640.onnx", "8f4c659275977e7a3bfbfa339a9c769ad793df50f9c0baa8c14b11baa1646430")


if __name__ == "__main__":
    speech(), vad(), face()
