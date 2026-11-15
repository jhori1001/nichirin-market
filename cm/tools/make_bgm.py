"""ランキング動画のBGM・効果音を一から作る（サンプル音源を使わないので権利の心配がない）。

    python tools/make_bgm.py   → public/audio/bgm.wav（動画と同じ長さ、44.1kHz ステレオ）

src/timeline.json（make_narration.py が作る）の場面の切れ目に合わせて、
  - 曲: 140BPM、和の音階（都節: レ・ミ♭・ソ・ラ・シ♭）。太鼓・拍子木風のクリック・三味線風のはじく音・低い持続音
  - 順位が出るたび: 「ドン」（太鼓の一打）＋ さっと流れる音
  - 第1位の前（tease）: 曲を止めて太鼓の連打でためる → 出た瞬間に大きく「ドドン」
  - 最後の1秒はフェードアウト
を入れる。ナレーションが聞こえるよう、音量は控えめ。
"""
import json
import os
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
SR = 44100

tl = json.load(open(os.path.join(ROOT, "src", "timeline.json"), encoding="utf-8"))
DUR = tl["total"]
N = int(SR * DUR)
rng = np.random.default_rng(7)
buf = np.zeros((2, N))


def note(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def add(start, sig, gain=1.0, pan=0.0):
    i = int(start * SR)
    if i >= N or i < 0:
        return
    j = min(N, i + len(sig))
    l = np.cos((pan + 1) * np.pi / 4)
    r = np.sin((pan + 1) * np.pi / 4)
    buf[0, i:j] += sig[: j - i] * gain * l
    buf[1, i:j] += sig[: j - i] * gain * r


def taiko(size=1.0):
    """太鼓の一打。低い胴鳴り＋皮を打つ音"""
    n = int(0.6 * size * SR)
    t = np.arange(n) / SR
    f = (95 * np.exp(-t * 9) + 55) / size
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * (6 / size))
    hit = rng.uniform(-1, 1, n) * np.exp(-t * 60)
    return body * 0.9 + hit * 0.25


def click():
    """拍子木・締太鼓の「カッ」"""
    n = int(0.05 * SR)
    t = np.arange(n) / SR
    return (np.sin(2 * np.pi * 1800 * t) * 0.6 + rng.uniform(-1, 1, n) * 0.4) * np.exp(-t * 90)


def shamisen(freq, length=0.3):
    """三味線風のはじく音（鋸歯状波が速く減衰。最初だけ音程が少し上から落ちる）"""
    n = int(length * SR)
    t = np.arange(n) / SR
    f = freq * (1 + 0.02 * np.exp(-t * 40))
    ph = np.cumsum(f) / SR
    saw = 2 * (ph % 1) - 1
    buzz = np.sin(2 * np.pi * ph * 2) * 0.3
    return (saw * 0.7 + buzz) * np.exp(-t * 9)


def drone(freq, length):
    n = int(length * SR)
    t = np.arange(n) / SR
    w = np.sin(2 * np.pi * freq * t) + 0.4 * np.sin(2 * np.pi * freq * 2.003 * t)
    e = np.minimum(1, t / 0.3) * np.minimum(1, (length - t) / 0.3)
    return w * e


def whoosh(length=0.35):
    n = int(length * SR)
    t = np.arange(n) / SR
    x = rng.uniform(-1, 1, n)
    # だんだん高くなるノイズ（簡単なフィルタの代わりに、差分の混ぜ具合を変える）
    hi = np.diff(np.concatenate([[0], x]))
    mix = np.linspace(0.2, 1.0, n)
    e = np.sin(np.pi * t / length) ** 2
    return (x * (1 - mix) + hi * mix) * e


def crash(length=1.6):
    n = int(length * SR)
    t = np.arange(n) / SR
    x = np.diff(np.concatenate([[0], rng.uniform(-1, 1, n)]))
    return x * np.exp(-t * 2.2)


# ---- 曲（tease の間は止める）
BPM = 140
beat = 60 / BPM
scale = [62, 63, 67, 69, 70, 74, 75, 79]  # 都節（D）
tease = next(s for s in tl["scenes"] if s["kind"] == "tease")
mute_from, mute_to = tease["start"], tease["start"] + tease["dur"]
phrase = [0, 2, 3, 4, 3, 2, 1, 0, 2, 3, 5, 4, 3, 2, 3, None]

k = 0
t = 0.0
while t < DUR:
    if not (mute_from - 0.05 <= t < mute_to):
        bar_pos = k % 8  # 8分音符で数える
        if bar_pos in (0, 4):
            add(t, taiko(1.0), 0.55)
        if bar_pos == 6 and (k // 8) % 2 == 1:
            add(t, taiko(0.8), 0.35)
        if bar_pos in (2, 6):
            add(t, click(), 0.25, 0.3)
        if bar_pos % 2 == 1:
            add(t, click(), 0.08, -0.3)
        m = phrase[k % len(phrase)]
        if m is not None:
            add(t, shamisen(note(scale[m])), 0.13, -0.15)
        if k % 16 == 0:
            add(t, drone(note(38), min(beat * 8, DUR - t)), 0.10)
            add(t, drone(note(45), min(beat * 8, DUR - t)), 0.05)
    k += 1
    t += beat / 2

# ---- 場面ごとの効果音
for s in tl["scenes"]:
    if s["kind"] == "rank":
        big = s["rank"] == 1
        add(s["start"] - 0.25, whoosh(0.35), 0.18)
        add(s["start"] + 0.05, taiko(1.6 if big else 1.2), 0.9 if big else 0.6)
        if big:
            add(s["start"] + 0.2, taiko(1.6), 0.7)
            add(s["start"] + 0.05, crash(2.2), 0.22, 0.2)
        elif s["rank"] <= 3:
            add(s["start"] + 0.05, crash(1.2), 0.12)
    elif s["kind"] == "tease":
        # 太鼓の連打。だんだん速く、大きく
        tt = s["start"] + 0.1
        gap = 0.16
        while tt < s["start"] + s["dur"] - 0.08:
            prog = (tt - s["start"]) / s["dur"]
            add(tt, taiko(0.7), 0.2 + 0.4 * prog, rng.uniform(-0.3, 0.3))
            gap = max(0.055, gap * 0.9)
            tt += gap
    elif s["kind"] in ("list", "end"):
        add(s["start"] - 0.2, whoosh(0.3), 0.12)

# ---- 仕上げ（最後の1秒でフェードアウト、音割れしないよう全体を整える）
fade = int(1.0 * SR)
buf[:, -fade:] *= np.linspace(1, 0, fade)
peak = np.max(np.abs(buf))
buf = buf / peak * 0.85
os.makedirs(os.path.join(ROOT, "public", "audio"), exist_ok=True)
out = os.path.join(ROOT, "public", "audio", "bgm.wav")
with wave.open(out, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((buf.T * 32767).astype(np.int16).tobytes())
print(f"{out} {DUR:.2f}s")
