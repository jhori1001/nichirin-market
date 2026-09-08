"""相場計算・外れ値除去の単体テスト（設計書 11章）。"""

from __future__ import annotations

from app.services import pricing
from app.services.pricing import PricingConfig

CONFIG = PricingConfig()


def test_empty_input_returns_no_price():
    stats = pricing.compute_price_stats([], CONFIG)
    assert stats.median_price is None
    assert stats.average_price is None
    assert stats.sample_count == 0
    assert stats.outlier_count == 0


def test_median_is_the_main_price():
    # 平均は 1,400 に引っ張られるが、中央値は 1,300 のまま
    values = [1200, 1250, 1300, 1350, 1400]
    stats = pricing.compute_price_stats(values, CONFIG)
    assert stats.median_price == 1300
    assert stats.average_price == 1300
    assert stats.min_price == 1200
    assert stats.max_price == 1400
    assert stats.sample_count == 5


def test_extreme_outlier_is_removed():
    # 100円の投げ売りと 50,000円の吹っかけを落とす
    values = [1200, 1250, 1300, 1280, 1320, 1260, 100, 50000]
    stats = pricing.compute_price_stats(values, CONFIG)
    assert stats.outlier_count == 2
    assert stats.sample_count == 6
    assert stats.min_price == 1200
    assert stats.max_price == 1320


def test_median_ratio_guard_catches_what_iqr_misses():
    # ばらつきが大きくIQRの上限が緩くても、中央値の200%超は落とす
    values = [1000, 1500, 2000, 2500, 9000]
    result = pricing.remove_outliers(values, CONFIG)
    assert 9000 in result.removed
    assert result.upper_bound is not None
    assert result.upper_bound <= 2000 * CONFIG.median_upper_ratio


def test_no_outlier_removal_with_small_sample():
    # 4件未満で除去すると0件になる事故が起きるため、除去自体を行わない
    values = [1000, 9000, 100]
    result = pricing.remove_outliers(values, CONFIG)
    assert result.removed == []
    assert result.kept == values


def test_target_samples_limits_the_window():
    values = list(range(1000, 1000 + 50))
    config = PricingConfig(target_samples=10)
    stats = pricing.compute_price_stats(values, config)
    # 先頭10件（新しい順に渡される前提）だけを使う
    assert stats.sample_count == 10
    assert stats.max_price == 1009


def test_configurable_iqr_multiplier():
    values = [1000, 1010, 1020, 1030, 1500]
    loose = pricing.remove_outliers(values, PricingConfig(iqr_multiplier=5.0))
    tight = pricing.remove_outliers(values, PricingConfig(iqr_multiplier=0.5))
    assert len(tight.removed) >= len(loose.removed)


def test_day_over_day_up():
    diff, ratio, label = pricing.day_over_day(1280, 1100)
    assert diff == 180
    assert ratio == 16.4
    assert label == "+180円 (+16.4%)"


def test_day_over_day_down():
    diff, ratio, label = pricing.day_over_day(900, 1000)
    assert diff == -100
    assert ratio == -10.0
    assert label == "-100円 (-10.0%)"


def test_day_over_day_without_previous_data():
    diff, ratio, label = pricing.day_over_day(1280, None)
    assert diff is None
    assert ratio is None
    assert label == "比較データなし"


def test_absurd_prices_dropped_before_iqr():
    """桁違いの価格は、IQRの前に落とす。

    高額カードとの抱き合わせが何件も混ざると四分位そのものが持ち上がり、
    IQR法では落とせなくなる（実測: SRの採用に49,500円が残り、
    中央値538円に対して90倍の開きが出ていた）。
    """
    values = [500, 520, 540, 560, 580, 600, 49500, 47000, 38000]
    stats = pricing.compute_price_stats(values, CONFIG)
    assert stats.max_price < 5000, f"桁違いが残っている: {stats.max_price}"
    assert stats.median_price is not None and 500 <= stats.median_price <= 620


def test_absurd_guard_keeps_normal_spread():
    """通常のばらつきは落とさない。"""
    values = [900, 1000, 1100, 1200, 1300, 1400, 1500]
    stats = pricing.compute_price_stats(values, CONFIG)
    assert stats.sample_count == len(values)
    assert stats.outlier_count == 0
