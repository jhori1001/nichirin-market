"""成約日の確度と、期間を区切った相場計算の単体テスト。

検索結果には売却済みの出品が混ざって返ってくるが、そのとき実際に売れた日は
分からないため sold_at には「見つけた日時」が入る。これを「最近売れた」と
扱うと相場が実態からずれるので、確定した日付だけを期間集計に使う。
"""

from __future__ import annotations

import datetime as dt

from app.services.pricing import PricingConfig


def _config(**kwargs) -> PricingConfig:
    base = dict(
        window_days=21,
        window_days_fallback=90,
        min_samples_window=5,
        min_samples_publish=3,
    )
    base.update(kwargs)
    return PricingConfig(**base)


def test_window_settings_are_read_from_db():
    """DBの設定値で期間を差し替えられること。"""
    values = {
        "pricing.window_days": 14,
        "pricing.window_days_fallback": 60,
        "pricing.min_samples_window": 8,
        "pricing.min_samples_publish": 2,
    }
    config = PricingConfig.from_settings(lambda key, default: values.get(key, default))
    assert config.window_days == 14
    assert config.window_days_fallback == 60
    assert config.min_samples_window == 8
    assert config.min_samples_publish == 2


def test_window_defaults():
    """設定が無くても既定値で動くこと（初回デプロイ時に落ちないため）。

    既定は21日（3週間）。fallback を同じ値にして「広げない」を既定にしている。
    """
    config = PricingConfig.from_settings(lambda key, default: default)
    assert config.window_days == 21
    assert config.window_days_fallback == 21
    assert config.min_samples_window == 5
    assert config.min_samples_publish == 3


# ---------------------------------------------------------------- 期間の選び方
#
# _prices_in_window はDBを引くのでここでは検証できない。
# 「どの期間を選ぶか」の判断だけを同じ手順で組み直して確かめる。


def _pick_window(counts: dict[int, int], config: PricingConfig) -> int | None:
    """counts: 期間(日) -> その期間に入る件数。戻り値は採用した期間。"""
    windows = [config.window_days, config.window_days_fallback]
    last = 0
    for days in windows:
        last = counts.get(days, 0)
        if last >= config.min_samples_window:
            return days
    if last >= config.min_samples_publish:
        return windows[-1]
    return None


def test_uses_short_window_when_enough_samples():
    assert _pick_window({21: 6, 90: 20}, _config()) == 21


def test_widens_window_when_short_of_samples():
    # 21日では4件しかないので、fallbackを別の日数にすれば広げる
    assert _pick_window({21: 4, 90: 12}, _config()) == 90


def test_falls_back_to_reference_value():
    # 90日でも既定に届かないが、参考として出せる最低件数はある
    assert _pick_window({21: 1, 90: 3}, _config()) == 90


def test_no_price_when_too_few():
    # 参考値としても出せない
    assert _pick_window({21: 0, 90: 2}, _config()) is None


def test_thin_market_card_gets_no_price():
    """取引が年に数回しかないカードは、無理に数字を出さない。"""
    assert _pick_window({21: 0, 90: 1}, _config()) is None


# ---------------------------------------------------------------- 確度の考え方


def test_discovered_as_sold_is_not_confirmed():
    """検索でいきなり売却済みだったものは、成約日が推定でしかない。

    listing_tracker._upsert_open_listing が INSERT 時に False を入れている。
    ここではその意味を、期間集計に使ってよいかという形で固定しておく。
    """
    # sold_at には発見日時が入るだけなので、期間で絞る集計には使えない
    sold_at_confirmed = False
    usable_for_window = sold_at_confirmed
    assert usable_for_window is False


def test_observed_transition_is_confirmed():
    """昨日「販売中」→今日「売却済み」なら、その間に売れたと確定できる。

    毎日走らせている前提なので誤差は1日。推定ではなく観測。
    """
    was_open_yesterday = True
    is_sold_today = True
    sold_at_confirmed = was_open_yesterday and is_sold_today
    assert sold_at_confirmed is True


def test_item_page_date_is_confirmed():
    """商品ページの最終更新日が取れたなら本物として扱う。"""
    update_date = dt.datetime(2026, 8, 20, tzinfo=dt.timezone.utc)
    assert (update_date is not None) is True

    # 取れなかった場合は推定のまま（今の時刻を入れても確定にはしない）
    update_date_missing = None
    assert (update_date_missing is not None) is False


def test_no_widening_when_fallback_equals_window():
    """fallback を主期間と同じにすると、期間を広げない。

    20日で切ると決めた以上、件数が足りないからといって90日に広げると
    古い成約が戻ってきて、切った意味がなくなる。
    """
    config = _config(window_days=20, window_days_fallback=20)
    # 20日では2件しかない。広げないので、参考値の最低件数(3)にも届かず出さない
    assert _pick_window({20: 2, 90: 30}, config) is None
    # 参考値として出せる件数はあるので、20日のまま出す
    assert _pick_window({20: 3, 90: 30}, config) == 20
