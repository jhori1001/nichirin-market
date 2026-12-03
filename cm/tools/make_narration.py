"""ランキング動画のナレーションを VOICEVOX で作り、場面の長さ（src/timeline.json）を決める。

    VV=<VOICEVOX一式のフォルダ> python tools/make_narration.py

VOICEVOX CORE 0.16.4 の Python 版・voicevox_onnxruntime 1.17.3・open_jtalk の辞書・0.vvm を
VV のフォルダに置いて使う（GitHub の各リリースから落とす。cm/README.md を参照）。
声は 春日部つむぎ（ノーマル、スタイルID 8）。アイカツのCM（aikatsu-market/cm）と同じ。
利用規約により、動画には「VOICEVOX:春日部つむぎ」とクレジットを出す。

順位・カード・値段は src/data.json（/api/x-ranking?n=10 をそのまま保存したもの）から読む。
読みは、カード名をそのまま読ませると間違えるものがあるので、ここで仮名にしておく。
"""
import json
import os
import wave

from voicevox_core.blocking import Onnxruntime, OpenJtalk, Synthesizer, VoiceModelFile

VV = os.environ["VV"]
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
OUT = os.path.join(ROOT, "public", "audio")
STYLE = 8  # 春日部つむぎ

# カード名の読み（出品の名前ではなく、cards.name の飾りを除いたもの）
READING = {
    "冨岡義勇": "とみおかぎゆう",
    "煉獄杏寿郎": "れんごくきょうじゅろう",
    "竈門炭治郎": "かまどたんじろう",
    "竈門禰豆子": "かまどねずこ",
    "胡蝶しのぶ": "こちょうしのぶ",
    "嘴平伊之助": "はしびらいのすけ",
    "魘夢": "えんむ",
    "我妻善逸": "あがつまぜんいつ",
    # 3弾以降に出てきそうなキャラ（2026-12-01 に先回りで足した。読み間違えを防ぐ）
    "宇髄天元": "うずいてんげん",
    "甘露寺蜜璃": "かんろじみつり",
    "時透無一郎": "ときとうむいちろう",
    "悲鳴嶼行冥": "ひめじまぎょうめい",
    "不死川実弥": "しなずがわさねみ",
    "不死川玄弥": "しなずがわげんや",
    "伊黒小芭内": "いぐろおばない",
    "栗花落カナヲ": "つゆりかなを",
    "胡蝶カナエ": "こちょうかなえ",
    "鱗滝左近次": "うろこだきさこんじ",
    "錆兎": "さびと",
    "真菰": "まこも",
    "珠世": "たまよ",
    "愈史郎": "ゆしろう",
    "堕姫": "だき",
    "妓夫太郎": "ぎゅうたろう",
    "猗窩座": "あかざ",
    "童磨": "どうま",
    "黒死牟": "こくしぼう",
    "半天狗": "はんてんぐ",
    "玉壺": "ぎょっこ",
    "累": "るい",
    "鬼舞辻無惨": "きぶつじむざん",
    "継国縁壱": "つぎくによりいち",
    "竈門炭十郎": "かまどたんじゅうろう",
    "煉獄槇寿郎": "れんごくしんじゅろう",
    "産屋敷耀哉": "うぶやしきかがや",
}
RANK_READING = {1: "第一位", 2: "第二位", 3: "第三位", 4: "第四位", 5: "第五位",
                6: "第六位", 7: "第七位", 8: "第八位", 9: "第九位", 10: "第十位"}


RARITY_READING = {"MR": "エムアール", "UR": "ユーアール", "SR": "エスアール", "R": "レア", "C": "コモン"}

# 「トップ〇」の読み（枚数が10に満たないとき用）
TOP_READING = {10: "テン", 9: "ナイン", 8: "エイト", 7: "セブン", 6: "シックス", 5: "ファイブ", 4: "フォー", 3: "スリー"}


def series_reading(series: str) -> str:
    return (series.replace("1弾", "いちだん").replace("2弾", "にだん").replace("3弾", "さんだん")
            .replace("4弾", "よんだん").replace("5弾", "ごだん"))


def base_name(name: str) -> str:
    return name.split("（")[0]


def kind_reading(item: dict, items: list[dict]) -> str:
    """読み上げに足す種類。同じキャラが2回以上出るときだけ、聞き分けのために言う
    （ほとんどがURパラレルなので、毎回「パラレル」と言うと長くなるだけ。種類は画面に出す）。"""
    same = [x for x in items if base_name(x["name"]) == base_name(item["name"])]
    # MR とパラレルは、並びに同じキャラがいなくても言う（一番の見どころなので）
    if item.get("rarity") == "MR":
        return "エムアール"
    if item.get("is_parallel") and item.get("rarity") != "PR":
        return "パラレル"
    if len(same) < 2:
        return ""
    if item["rarity"] == "PR":
        return "プロモ"
    if len({x.get("series") for x in same if x["rarity"] != "PR"}) > 1 and item.get("series"):
        return series_reading(item["series"])
    # パラレルは「パラレル」とだけ言う
    if item.get("is_parallel"):
        return "パラレル"
    # 同じ名前でレアリティが違う（SR と UR など）ときは、レアリティで言い分ける
    others = [x for x in same if x["rarity"] != "PR"]
    if len({x.get("rarity") for x in others}) > 1:
        return RARITY_READING.get(item.get("rarity") or "", item.get("rarity") or "")
    # 同じ弾の中で、パラレルと通常版が両方並ぶとき（弾ごとのランキングで起きる）
    if len({bool(x.get("is_parallel")) for x in same if x["rarity"] != "PR"}) > 1:
        return "パラレル" if item.get("is_parallel") else "ノーマル"
    return "パラレル" if item.get("is_parallel") else ""


def say(*parts: str) -> str:
    return "、".join(p for p in parts if p) + "！"


def main() -> None:
    data = json.load(open(os.path.join(ROOT, "src", "data.json"), encoding="utf-8"))
    items = data["items"]

    # 弾ごとのランキング（data.json の label、例 "3弾"）は「速報」として読む（2026-12-01〜）
    label = data.get("label") or ""
    top = f"トップ{TOP_READING.get(len(items), str(len(items)))}"
    if label:
        script: list[tuple[str, str]] = [("intro", f"バトスラ{series_reading(label)}、高額カード{top}、速報！")]
    else:
        script = [("intro", f"バトスラの高額カード、{top}！")]
    for rank in range(len(items), 0, -1):
        it = items[rank - 1]
        who = READING.get(base_name(it["name"]), base_name(it["name"]))
        if rank == 1:
            script.append(("r1-tease", "そして、第一位は……"))
            script.append((f"r{rank}", say(who, kind_reading(it, items))))
        else:
            script.append((f"r{rank}", say(RANK_READING[rank], who, kind_reading(it, items))))
    script.append(("list", "保存して、相場チェックに使ってね！"))
    script.append(("end", "相場は毎日更新！カドソバで検索！"))

    ort = Onnxruntime.load_once(
        filename=os.path.join(VV, "voicevox_onnxruntime-linux-x64-1.17.3", "lib", "libvoicevox_onnxruntime.so.1.17.3")
    )
    syn = Synthesizer(ort, OpenJtalk(os.path.join(VV, "open_jtalk_dic_utf_8-1.11")))
    with VoiceModelFile.open(os.path.join(VV, "0.vvm")) as m:
        syn.load_voice_model(m)

    os.makedirs(OUT, exist_ok=True)
    lengths: dict[str, float] = {}
    for key, text in script:
        q = syn.create_audio_query(text, STYLE)
        q.speed_scale = 1.22
        q.intonation_scale = 1.3
        q.pre_phoneme_length = 0.05
        q.post_phoneme_length = 0.1
        path = os.path.join(OUT, f"narr-{key}.wav")
        with open(path, "wb") as f:
            f.write(syn.synthesis(q, STYLE))
        with wave.open(path) as w:
            lengths[key] = w.getnframes() / w.getframerate()
        print(f"{key:9s} {lengths[key]:.2f}s  {text}")

    # 場面の長さ。ナレーションが言い切れる長さを下限に、テンポよく並べる
    scenes = []
    t = 0.0

    def push(key: str, kind: str, minimum: float, pad: float, **extra) -> None:
        nonlocal t
        dur = round(max(minimum, lengths[key] + pad), 2)
        scenes.append({"key": key, "kind": kind, "start": round(t, 2), "dur": dur, "narr": lengths[key], **extra})
        t += dur

    push("intro", "intro", 2.5, 0.4)
    for rank in range(len(items), 0, -1):
        if rank == 1:
            push("r1-tease", "tease", 2.2, 0.6)
            push("r1", "rank", 3.4, 1.4, rank=1)
        elif rank <= 3:
            push(f"r{rank}", "rank", 2.6, 0.5, rank=rank)
        else:
            push(f"r{rank}", "rank", 2.0, 0.35, rank=rank)
    push("list", "list", 3.4, 1.0)
    push("end", "end", 3.0, 0.8)

    timeline = {"fps": 30, "total": round(t, 2), "scenes": scenes, "date": data["date"]}
    json.dump(timeline, open(os.path.join(ROOT, "src", "timeline.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"合計 {t:.2f}s")


if __name__ == "__main__":
    main()
