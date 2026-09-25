"""daily_pricing の純粋関数の単体テスト。"""

from __future__ import annotations

from app.services import daily_pricing
from app.services.pricing import PricingConfig

CONFIG = PricingConfig()


def test_販売中1件でも平均を出す():
    # ユーザー指示（2026-09-25）: グラフが途切れるより、少ない件数でも出す
    assert daily_pricing.asking_average([9200], CONFIG) == 9200


def test_販売中2件でも平均を出す():
    assert daily_pricing.asking_average([9200, 10000], CONFIG) == 9600


def test_販売中0件なら出さない():
    assert daily_pricing.asking_average([], CONFIG) is None


def test_成約側のしきい値は変わらない():
    # min_samples_publish（成約向け）は3のまま。販売中だけ別枠。
    assert CONFIG.min_samples_publish == 3
    assert CONFIG.min_samples_publish_asking == 1
