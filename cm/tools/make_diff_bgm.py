"""「前回からどれだけ動いた？」動画の BGM・効果音（make_bgm.py と同じ作り方、一から合成）。

    python tools/make_diff_bgm.py   → public/audio/bgm-diff.wav

src/diff-timeline.json の場面に合わせて:
  - 曲は make_bgm.py と同じ和の音階・140BPM。ナレーションが主役なので音量は控えめ
  - chart（順位の入れ替わり）: 線が伸びるあいだ、上がっていく三味線の連打
  - up: 太鼓の一打＋高い鈴（値上がり）
  - down: 低い太鼓だけ（値下がり）
  - top: 「ドドン」＋シンバル
"""
import json
import os
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
SR = 44100

tl = json.load(open(os.path.join(ROOT, "src", "diff-timeline.json"), encoding="utf-8"))
DUR = tl["total"]
N = int(SR * DUR)
rng = np.random.default_rng(11)
buf = np.zeros((2, N))
scene = {s["key"]: s for s in tl["scenes"]}


def note(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def add(start, sig, gain=1.0, pan=0.0):
    i = int(start * SR)
    if i >= N or i < 0:
        return
    j = min(N, i + len(sig))
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    buf[0, i:j] += sig[: j - i] * gain * l
    buf[1, i:j] += sig[: j - i] * gain * r


def taiko(size=1.0):
    n = int(0.6 * size * SR)
    t = np.arange(n) / SR
    f = (95 * np.exp(-t * 9) + 55) / size
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * (6 / size))
    return body * 0.9 + rng.uniform(-1, 1, n) * np.exp(-t * 60) * 0.25


def click():
    n = int(0.05 * SR)
    t = np.arange(n) / SR
    return (np.sin(2 * np.pi * 1800 * t) * 0.6 + rng.uniform(-1, 1, n) * 0.4) * np.exp(-t * 90)


def shamisen(freq, length=0.3):
    n = int(length * SR)
    t = np.arange(n) / SR
    f = freq * (1 + 0.02 * np.exp(-t * 40))
    ph = np.cumsum(f) / SR
    return ((2 * (ph % 1) - 1) * 0.7 + np.sin(2 * np.pi * ph * 2) * 0.3) * np.exp(-t * 9)


def bell(freq, length=1.2):
    n = int(length * SR)
    t = np.arange(n) / SR
    return (np.sin(2 * np.pi * freq * t) + 0.5 * np.sin(2 * np.pi * freq * 2.76 * t)) * np.exp(-t * 3.5)


def drone(freq, length):
    n = int(length * SR)
    t = np.arange(n) / SR
    w = np.sin(2 * np.pi * freq * t) + 0.4 * np.sin(2 * np.pi * freq * 2.003 * t)
    return w * np.minimum(1, t / 0.3) * np.minimum(1, (length - t) / 0.3)


def whoosh(length=0.35):
    n = int(length * SR)
    t = np.arange(n) / SR
    x = rng.uniform(-1, 1, n)
    hi = np.diff(np.concatenate([[0], x]))
    mix = np.linspace(0.2, 1.0, n)
    return (x * (1 - mix) + hi * mix) * np.sin(np.pi * t / length) ** 2


def crash(length=1.6):
    n = int(length * SR)
    t = np.arange(n) / SR
    return np.diff(np.concatenate([[0], rng.uniform(-1, 1, n)])) * np.exp(-t * 2.2)


BPM = 140
beat = 60 / BPM
scale = [62, 63, 67, 69, 70, 74, 75, 79]  # 都節（D）
phrase = [0, 2, 3, 4, 3, 2, 1, 0, 2, 3, 5, 4, 3, 2, 3, None]
k, t = 0, 0.0
while t < DUR:
    pos = k % 8
    if pos in (0, 4):
        add(t, taiko(1.0), 0.45)
    if pos in (2, 6):
        add(t, click(), 0.2, 0.3)
    if pos % 2 == 1:
        add(t, click(), 0.06, -0.3)
    m = phrase[k % len(phrase)]
    if m is not None:
        add(t, shamisen(note(scale[m])), 0.1, -0.15)
    if k % 16 == 0:
        add(t, drone(note(38), min(beat * 8, DUR - t)), 0.08)
    k += 1
    t += beat / 2

for s in tl["scenes"]:
    st = s["start"]
    if s["key"] != "hook":
        add(st - 0.25, whoosh(0.35), 0.15)
    if s["key"] == "hook":
        add(0.02, taiko(1.4), 0.7)
    elif s["key"] == "chart":
        # 線が伸びる 1.0〜2.6 秒に、上がっていく音
        for i in range(10):
            add(st + 1.0 + i * 0.16, shamisen(note(scale[i % 8] + 12 * (i // 8))), 0.16, 0.2)
    elif s["key"] == "up":
        add(st + 0.05, taiko(1.2), 0.6)
        add(st + 1.0, bell(note(86)), 0.18, 0.2)
        add(st + 1.12, bell(note(91)), 0.14, -0.2)
    elif s["key"] == "down":
        add(st + 0.05, taiko(1.6), 0.55)
    elif s["key"] == "top":
        add(st + 0.05, taiko(1.6), 0.85)
        add(st + 0.22, taiko(1.6), 0.65)
        add(st + 0.05, crash(2.0), 0.2, 0.2)

fade = int(1.0 * SR)
buf[:, -fade:] *= np.linspace(1, 0, fade)
buf = buf / np.max(np.abs(buf)) * 0.85
out = os.path.join(ROOT, "public", "audio", "bgm-diff.wav")
with wave.open(out, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((buf.T * 32767).astype(np.int16).tobytes())
print(f"{out} {DUR:.2f}s")
