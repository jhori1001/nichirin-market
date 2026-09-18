"""カード画像の指紋（perceptual hash）による照合。

弾を決められない出品（同じ名前・レアリティ・パラレル区分のカードが
1弾にも2弾にもある）を、番号や「◯弾」の記載が無くても、出品写真と
カードの公式画像を見比べて見分けるために使う。

見た目が近いほど値が小さくなる「距離」を返す。実測（A01-001 と A02-001、
どちらも竈門炭治郎 UR）で 22（0〜64、0が完全一致）。実物の写真には
角度・光の当たり方・スリーブ越しなどのノイズが乗るので、絶対値ではなく
「候補のうちどちらに近いか」の相対比較で使う。
"""

from __future__ import annotations

import io

import imagehash
from PIL import Image

# imagehash.phash の既定と同じ。8x8=64bit のハッシュになる
HASH_SIZE = 8


_BITS = 64
_MASK = (1 << _BITS) - 1
_SIGN_BIT = 1 << (_BITS - 1)


def _to_signed(value: int) -> int:
    """符号なし64bit値を、PostgreSQLのBIGINT（符号付き64bit）に収まる形にする。

    imagehash は64bitの符号なし値を返すが、上位ビットが立つと符号付きの
    最大値を超えて bigint out of range になる。ビットパターンはそのままに、
    2の補数として負の値に読み替える（XORでの距離計算には影響しない）。
    """
    value &= _MASK
    return value - (1 << _BITS) if value & _SIGN_BIT else value


def compute_phash(image_bytes: bytes) -> int:
    """画像データから指紋を計算する。壊れた画像なら例外を投げる（呼び出し側で捕まえる）。

    戻り値は BIGINT に収まる符号付き64bit整数（hamming_distance 側で
    ビットパターンとして正しく比較できるよう、64bitでマスクしてから使う）。
    """
    with Image.open(io.BytesIO(image_bytes)) as img:
        raw = int(str(imagehash.phash(img, hash_size=HASH_SIZE)), 16)
    return _to_signed(raw)


def hamming_distance(a: int, b: int) -> int:
    """指紋2つの近さ。0が完全一致、64bitハッシュなので上限は64。

    a・b は負の値（符号付き64bitとして保存したもの）でもよい。
    64bitでマスクしてからXORすることで、符号のビットパターンを保ったまま
    正しく比較する。
    """
    return bin((a & _MASK) ^ (b & _MASK)).count("1")
