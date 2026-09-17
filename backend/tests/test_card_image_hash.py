"""画像の特徴くらべ。

本物のカード画像は使わず、作った画像で性質だけを確かめる。
「同じ絵は近い」「違う絵は遠い」「僅差では決めない」の3点。
"""

from __future__ import annotations

import io

import pytest
from PIL import Image, ImageDraw

from app.services import card_image_hash as h


def png(draw_fn, size=(120, 174)) -> bytes:
    image = Image.new("RGB", size, "white")
    draw_fn(ImageDraw.Draw(image), size)
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def red_card(draw, size):
    draw.rectangle([0, 0, size[0], size[1]], fill=(190, 40, 40))
    draw.ellipse([20, 30, size[0] - 20, 110], fill=(250, 220, 120))


def blue_card(draw, size):
    draw.rectangle([0, 0, size[0], size[1]], fill=(30, 60, 160))
    draw.rectangle([15, 90, size[0] - 15, size[1] - 20], fill=(230, 230, 250))


def noisy(base_fn, shift=6):
    """写真のつもり。少しずらして、明るさを変えて、枠を足す。"""

    def draw(d, size):
        base_fn(d, size)
        d.rectangle([0, 0, shift, size[1]], fill=(60, 60, 60))
        d.rectangle([0, 0, size[0], shift], fill=(60, 60, 60))

    return draw


def test_同じ画像は距離ゼロ():
    data = png(red_card)
    assert h.hamming(h.dhash(data), h.dhash(data)) == 0
    assert h.color_distance(h.color_signature(data), h.color_signature(data)) == 0


def test_違う絵は離れる():
    red = h.Fingerprint.of(png(red_card))
    blue = h.Fingerprint.of(png(blue_card))
    assert h.hamming(red.dhash, blue.dhash) > 8
    assert h.color_distance(red.color, blue.color) > 30


def test_多少荒れても_正しいほうを選ぶ():
    photo = h.Fingerprint.of(png(noisy(red_card)))
    candidates = {
        1: h.Fingerprint.of(png(red_card)),
        2: h.Fingerprint.of(png(blue_card)),
    }
    verdict = h.compare(photo, candidates)
    assert verdict.winner == 1, verdict.detail


def test_同じ絵が2つ並ぶと_決めない():
    """区別のつかない候補しかないときに、当てずっぽうで決めないこと。"""
    data = png(red_card)
    photo = h.Fingerprint.of(data)
    candidates = {1: h.Fingerprint.of(data), 2: h.Fingerprint.of(data)}
    verdict = h.compare(photo, candidates)
    assert verdict.winner is None
    assert verdict.margin == pytest.approx(0.0, abs=1e-9)


def test_候補が1つだけならそれを返す():
    data = png(red_card)
    verdict = h.compare(h.Fingerprint.of(data), {7: h.Fingerprint.of(data)})
    assert verdict.winner == 7


def test_符号つき64ビットに収まる():
    """bigint（符号つき）に入れても、戻せば同じ値になること。"""
    for value in (0, 1, (1 << 63) - 1, 1 << 63, (1 << 64) - 1):
        assert h.to_unsigned(h.to_signed(value)) == value
        assert -(1 << 63) <= h.to_signed(value) <= (1 << 63) - 1


def test_ハミング距離は符号つきでも正しい():
    a = h.to_signed((1 << 64) - 1)  # 全ビット1
    b = h.to_signed(0)
    assert h.hamming(a, b) == 64
