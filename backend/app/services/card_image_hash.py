"""カード画像の特徴を数値にして、似ているかどうかを測る。

何のためか
----------
2弾から、名前もレアリティもパラレル区分も同じカードが1弾と2弾の
両方に存在するようになった（竈門炭治郎 UR は A01-001 と A02-001）。
出品タイトルに番号も弾も書いていないと、文字だけでは決められない。

ただし絵柄はまったく違う。そこで出品写真を見て
「1弾の絵と2弾の絵、どちらに近いか」を比べる。

大事な考え方
------------
「公式画像とどれくらい似ているか」では測らない。出品写真はスリーブ越し・
斜め・照明の映り込み・背景つきなので、公式のスキャン画像と絶対値で
似ることはまずない。そうではなく、同じ1枚の写真を2つの候補と比べて
「どちらがより近いか」だけを見る。背景や傾きは両方に等しく効くので、
差し引きで絵柄の違いだけが残る。

外部ライブラリは Pillow だけで足りる（numpy も imagehash も使わない）。
DBにもネットワークにも依存しないので、単体テストできる。
"""

from __future__ import annotations

import dataclasses
import io
import math

from PIL import Image

# dHash の一辺。8 なら 8x9 に縮めて 64 ビットになる
DHASH_SIZE = 8

# 色の特徴を取るときの分割数。3x4 の12区画それぞれのRGB平均を見る
COLOR_COLS = 3
COLOR_ROWS = 4

# BigInteger（符号つき64ビット）に入れるための境目
_UINT64 = 1 << 64
_INT64_MAX = (1 << 63) - 1


def to_signed(value: int) -> int:
    """符号なし64ビットを、Postgres の bigint に入る形にする。"""
    return value - _UINT64 if value > _INT64_MAX else value


def to_unsigned(value: int) -> int:
    """to_signed の逆。"""
    return value + _UINT64 if value < 0 else value


def _load(data: bytes) -> Image.Image:
    """バイト列を、透過やコマ送りを気にせず扱えるRGB画像にする。"""
    image = Image.open(io.BytesIO(data))
    return image.convert("RGB")


def dhash(data: bytes, size: int = DHASH_SIZE) -> int:
    """明るさの「隣との差」を並べた64ビット。

    絵の全体的な明暗の形をとらえる。拡大縮小と多少の明るさ違いに強い。
    """
    gray = _load(data).convert("L").resize((size + 1, size), Image.LANCZOS)
    # getdata() は Pillow 14 で無くなる。生バイトなら L なら1画素1バイト
    pixels = gray.tobytes()
    bits = 0
    for row in range(size):
        base = row * (size + 1)
        for col in range(size):
            bits = (bits << 1) | (1 if pixels[base + col] > pixels[base + col + 1] else 0)
    return bits


def hamming(a: int, b: int) -> int:
    """2つのハッシュが何ビット違うか。0〜64。"""
    return bin(to_unsigned(a) ^ to_unsigned(b)).count("1")


def color_signature(data: bytes) -> tuple[float, ...]:
    """区画ごとのRGB平均。絵柄の色づかいをとらえる。

    このゲームのカードは弾ごとに背景の色が大きく違うので、
    明暗の形（dhash）より色のほうが効くことがある。両方測って比べる。
    """
    small = _load(data).resize((COLOR_COLS, COLOR_ROWS), Image.LANCZOS)
    # RGB なら1画素3バイト。R,G,B,R,G,B… と並んでいる
    return tuple(float(channel) for channel in small.tobytes())


def color_distance(a: tuple[float, ...], b: tuple[float, ...]) -> float:
    """色の特徴どうしの隔たり。0が完全一致。

    長さが違うときは比べられないので大きな値を返す。
    """
    if len(a) != len(b) or not a:
        return math.inf
    total = sum((x - y) ** 2 for x, y in zip(a, b))
    return math.sqrt(total / len(a))


@dataclasses.dataclass(frozen=True)
class Fingerprint:
    """1枚の画像から取れる特徴をまとめたもの。"""

    dhash: int
    color: tuple[float, ...]

    @classmethod
    def of(cls, data: bytes) -> "Fingerprint":
        return cls(dhash=dhash(data), color=color_signature(data))


@dataclasses.dataclass(frozen=True)
class Verdict:
    """2つの候補のうち、どちらに近いか。"""

    winner: int | None
    """近いほうのカード。差がはっきりしないときは None"""
    margin: float
    """どれだけはっきり差が付いたか（0〜1）。大きいほど自信がある"""
    detail: dict[str, float]


def compare(
    photo: Fingerprint,
    candidates: dict[int, Fingerprint],
    *,
    min_margin: float = 0.10,
) -> Verdict:
    """出品写真を候補たちと比べて、いちばん近いものを選ぶ。

    明暗の形と色の両方を、それぞれ「候補の中での相対的な近さ」に直してから
    足し合わせる。片方の物差しだけに寄りかからないようにするため。

    1位と2位の差が min_margin に届かなければ winner は None。
    僅差のまま決めてしまうと、当てずっぽうが相場に入る。
    """
    if len(candidates) < 2:
        only = next(iter(candidates), None)
        return Verdict(winner=only, margin=1.0 if only is not None else 0.0, detail={})

    bit_scores: dict[int, float] = {}
    color_scores: dict[int, float] = {}
    for pk, fp in candidates.items():
        # 0〜1 に直す。1が近い
        bit_scores[pk] = 1.0 - hamming(photo.dhash, fp.dhash) / 64.0
        color_scores[pk] = color_distance(photo.color, fp.color)

    # 色は距離なので、候補の中で正規化してから「近さ」に反転する
    worst = max(color_scores.values()) or 1.0
    color_near = {pk: 1.0 - (d / worst if worst else 0.0) for pk, d in color_scores.items()}

    total = {pk: bit_scores[pk] + color_near[pk] for pk in candidates}
    ranked = sorted(total.items(), key=lambda kv: kv[1], reverse=True)
    best_pk, best = ranked[0]
    second = ranked[1][1]
    margin = (best - second) / 2.0  # 合計は最大2なので 0〜1 に直す

    detail = {f"bits_{pk}": round(bit_scores[pk], 4) for pk in candidates}
    detail.update({f"color_{pk}": round(color_scores[pk], 2) for pk in candidates})
    detail["margin"] = round(margin, 4)

    return Verdict(
        winner=best_pk if margin >= min_margin else None,
        margin=margin,
        detail=detail,
    )
