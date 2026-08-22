"""app_settings テーブルの読み書き。

閾値をコードに直書きしないための入口。DBに値が無ければ引数の default を返す。
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import AppSetting

_MISSING = object()


def get_setting(db: Session, key: str, default: Any = _MISSING) -> Any:
    row = db.get(AppSetting, key)
    if row is None:
        if default is _MISSING:
            raise KeyError(f"app_settings に '{key}' がありません")
        return default
    return row.value


def get_all_settings(db: Session) -> dict[str, Any]:
    rows = db.execute(select(AppSetting).order_by(AppSetting.key)).scalars().all()
    return {row.key: row.value for row in rows}


def set_setting(db: Session, key: str, value: Any, description: str | None = None) -> None:
    stmt = insert(AppSetting).values(key=key, value=value, description=description)
    stmt = stmt.on_conflict_do_update(
        index_elements=[AppSetting.key],
        set_={"value": stmt.excluded.value, "updated_at": func.now()},
    )
    db.execute(stmt)


def confidence_label(db: Session, sample_count: int) -> str:
    """サンプル数から信頼度ラベルを決める（要件10）。閾値はDBから読む。"""
    levels = get_setting(
        db,
        "confidence.levels",
        [
            {"min": 20, "label": "高"},
            {"min": 10, "label": "中"},
            {"min": 5, "label": "低"},
            {"min": 1, "label": "参考価格"},
            {"min": 0, "label": "相場データなし"},
        ],
    )
    for level in sorted(levels, key=lambda x: x["min"], reverse=True):
        if sample_count >= level["min"]:
            return level["label"]
    return "相場データなし"
