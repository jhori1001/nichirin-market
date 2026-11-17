"""「前回からどれだけ動いた？」動画のナレーションと場面の長さ（src/diff-timeline.json）を作る。

    VV=<VOICEVOX一式のフォルダ> python tools/make_diff_narration.py

src/diff.json（tools/make_diff_data.py が作る）から、取り上げるカードを決めて台本にする。
  - 上がった: 値動き（販売中の平均）の上がり幅がいちばん大きいカード
  - 下がった: 順位を落としたカードのうち、値動きが出ているもの（無ければ下がり幅がいちばん大きいもの）
  - 1位
声は make_narration.py と同じ（春日部つむぎ）。
"""
import json
import os
import wave

from make_narration import READING, base_name  # noqa: E402  同じフォルダ
from voicevox_core.blocking import Onnxruntime, OpenJtalk, Synthesizer, VoiceModelFile

VV = os.environ["VV"]
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
OUT = os.path.join(ROOT, "public", "audio")
STYLE = 8
KANJI_NUM = "〇一二三四五六七八九"


def kanji(n: int) -> str:
    """読み上げ用の数（10000 未満の正の整数）"""
    out = ""
    for unit, name in ((1000, "千"), (100, "百"), (10, "十")):
        d, n = divmod(n, unit)
        if d:
            out += ("" if d == 1 else KANJI_NUM[d]) + name
    return out + (KANJI_NUM[n] if n else "")


def who(it: dict, items: list[dict]) -> str:
    name = READING.get(base_name(it["name"]), base_name(it["name"]))
    same = [x for x in items if base_name(x["name"]) == base_name(it["name"]) and x["rarity"] != "PR"]
    if len(same) > 1 and it.get("series") and it["rarity"] != "PR":
        name += "、" + it["series"].replace("1弾", "いちだん").replace("2弾", "にだん")
    return name


def pick(diff: dict) -> tuple[dict, dict | None, dict]:
    items = diff["items"]
    moved = [x for x in items if x["change"] is not None]
    up = max(moved, key=lambda x: x["change_ratio"])
    fell = [x for x in moved if x["prev_rank"] and x["rank"] > x["prev_rank"] and x is not up]
    down = fell[0] if fell else min((x for x in moved if x is not up), key=lambda x: x["change_ratio"], default=None)
    return up, down, items[0]


def main() -> None:
    diff = json.load(open(os.path.join(ROOT, "src", "diff.json"), encoding="utf-8"))
    items = diff["items"]
    up, down, top = pick(diff)
    days = (
        __import__("datetime").date.fromisoformat(diff["date"]) - __import__("datetime").date.fromisoformat(diff["prev_date"])
    ).days
    rank_words = {1: "一位", 2: "二位", 3: "三位", 4: "四位", 5: "五位", 6: "六位", 7: "七位", 8: "八位", 9: "九位", 10: "十位"}

    up_line = f"{who(up, items)}が、"
    if up["prev_rank"] and up["prev_rank"] > up["rank"]:
        up_line += f"{rank_words[up['prev_rank']]}から{rank_words[up['rank']]}へ浮上！"
    else:
        up_line += "いちばんの値上がり！"
    script = [
        ("hook", f"前回のトップテン、{kanji(days)}日でどう動いた？"),
        ("chart", up_line),
        ("up", f"{kanji(days)}日で、{kanji(up['change'])}円アップ！"),
    ]
    if down:
        if down["prev_rank"] and down["rank"] > down["prev_rank"]:
            script.append(("down", f"{who(down, items)}は、{rank_words[down['rank']]}に後退。"))
        else:
            script.append(("down", f"{who(down, items)}は、少し値下がり。"))
    same_top = top["prev_rank"] == 1
    script.append(("top", f"一位は{who(top, items)}が{'キープ' if same_top else '奪取'}！"))
    script.append(("end", "全カードのグラフは、プロフィールのリンクから！次の動きもお見逃しなく！"))

    ort = Onnxruntime.load_once(
        filename=os.path.join(VV, "voicevox_onnxruntime-linux-x64-1.17.3", "lib", "libvoicevox_onnxruntime.so.1.17.3")
    )
    syn = Synthesizer(ort, OpenJtalk(os.path.join(VV, "open_jtalk_dic_utf_8-1.11")))
    with VoiceModelFile.open(os.path.join(VV, "0.vvm")) as m:
        syn.load_voice_model(m)

    os.makedirs(OUT, exist_ok=True)
    lengths = {}
    for key, text in script:
        q = syn.create_audio_query(text, STYLE)
        q.speed_scale = 1.22
        q.intonation_scale = 1.3
        q.pre_phoneme_length = 0.05
        q.post_phoneme_length = 0.1
        path = os.path.join(OUT, f"diff-{key}.wav")
        with open(path, "wb") as f:
            f.write(syn.synthesis(q, STYLE))
        with wave.open(path) as w:
            lengths[key] = w.getnframes() / w.getframerate()
        print(f"{key:6s} {lengths[key]:.2f}s  {text}")

    # 場面の長さ: 見せたい絵の時間（下限）と、言い切る長さの長いほう
    minimum = {"hook": 2.4, "chart": 5.2, "up": 4.6, "down": 3.4, "top": 3.4, "end": 4.6}
    scenes, t = [], 0.0
    for key, _ in script:
        dur = round(max(minimum[key], lengths[key] + 0.6), 2)
        scenes.append({"key": key, "start": round(t, 2), "dur": dur, "narr": lengths[key]})
        t += dur
    tl = {
        "fps": 30,
        "total": round(t, 2),
        "scenes": scenes,
        "up": up["key"],
        "down": down["key"] if down else None,
        "top": top["key"],
        "days": days,
    }
    json.dump(tl, open(os.path.join(ROOT, "src", "diff-timeline.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"合計 {t:.2f}s")


if __name__ == "__main__":
    main()
