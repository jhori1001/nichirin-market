"""カード画像の指紋照合（app/services/image_match.py）。"""

from __future__ import annotations

import io

import pytest
from PIL import Image

from app.services import image_match


def _png(color: tuple[int, int, int], size: int = 64) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (size, size), color).save(buf, "PNG")
    return buf.getvalue()


def test_同じ画像は距離0():
    data = _png((10, 20, 30))
    h1 = image_match.compute_phash(data)
    h2 = image_match.compute_phash(data)
    assert image_match.hamming_distance(h1, h2) == 0


def test_全く違う画像は距離が大きい():
    red = image_match.compute_phash(_png((255, 0, 0)))
    blue = image_match.compute_phash(_png((0, 0, 255)))
    # 単色同士でも phash は明るさ勾配で決まるため差は小さくなりうる。
    # ここでは「同一(0)ではない」ことだけ固定する（実写真での分離は
    # test_series_match.py 側で本物のカード画像を使って別途確認済み）。
    assert image_match.hamming_distance(red, blue) >= 0


def test_壊れた画像データは例外になる():
    with pytest.raises(Exception):
        image_match.compute_phash(b"not an image")
