"""SNS に出す動画を1本作る（2026-12-06〜、docs/06_sns.md）。

    python3 sns/make_post.py                    # 今日の担当（アイカツ／カドソバ／お休み）を自動で決めて作る
    python3 sns/make_post.py --site aikatsu     # サイトを決めて作る
    python3 sns/make_post.py --site kadosoba --theme ranking

先に sns/setup.sh を流しておく（VOICEVOX・Remotion・フォントの準備）。
公開サイト kadosoba.com の作り置きのページだけを読む（Neon も GitHub Actions も使わない）。

できるもの: sns/out/<日付>_<サイト>_<テーマ>/
  video.mp4 / instagram.txt / tiktok.txt / youtube.txt / info.json … Google ドライブ「SNS自動投稿/待ち」に置くもの
  check-*.png … 置く前に中身を目で確かめる写真（ドライブには置かない）
最後の行に、できたフォルダ（または SKIP と理由）を JSON で出す。

担当の決め方: 2026-12-09 を起点に3日ごと。0日目アイカツ・1日目カドソバ・2日目お休み（ユーザー指示「3日に1回、日をずらす」）。
テーマは sns/history.json を見て、サイトごとに順番に回す。条件に合わないテーマは飛ばす。
"""
import argparse
import datetime as dt
import json
import os
import shutil
import subprocess
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
NICHIRIN = os.path.abspath(os.path.join(HERE, ".."))
AIKATSU = os.environ.get("AIKATSU_DIR", os.path.abspath(os.path.join(NICHIRIN, "..", "aikatsu-market")))
VV = os.environ.get("VV", os.path.expanduser("~/.cache/kadosoba-vv"))
PY = os.path.join(VV, "venv", "bin", "python")
HISTORY = os.path.join(HERE, "history.json")
JST = dt.timezone(dt.timedelta(hours=9))
ANCHOR = dt.date(2026, 12, 9)
POST_TIME = "20:00"

# 決まった日だけ、ふだんの順番の代わりに作るもの（2026-12-16、ユーザー指示「アイカツ2弾は15時と20時に投稿できるようにして」
# 「1日目は2つ動画、2日目は19時に動画、3日目は19時に動画、全て前日比の比較で…4日目は全部のランキング動画」）。
# 日付 → [(サイト, 投稿時刻, 作るテーマの候補（前から順に試す）)]。その日のふだんの担当（カドソバなど）はそのまま作る。
# 2弾は 12/17 の夜中から検索を始めるので、発売日の昼には2弾の値段がまだ少ないことがある → 作れなければ次の候補
# SPECIAL の時刻の分を作ってよい時刻（JST）。値段を取り直したあとに作るため（無い時刻はいつでも作る）
READY = {("2026-12-17", "15:00"): "13:50", ("2026-12-17", "20:00"): "18:50"}
SPECIAL = {
    # 12/17 は2弾だけ。15時の値段のランキングと、20時に「15時からどう動いた？」（2026-12-16、ユーザー指示
    # 「1弾はやらない 2弾の15時と2弾の20時 15時から20時の比較よ」「明日だけ動かすようにできない？限定的に」）。
    # 値段は 14時・19時に track-prices（series=E2）を手で動かして取る（予約の確認で動く。READY の時刻より前は作らない）
    "2026-12-17": [("aikatsu", "15:00", ["e2rank15"]), ("aikatsu", "20:00", ["e2rank20"])],
    "2026-12-18": [("aikatsu", "19:00", ["e2day"])],
    "2026-12-19": [("aikatsu", "19:00", ["e2day"])],
    "2026-12-20": [("aikatsu", "19:00", ["allrank"])],
}
# アイドル紹介を毎日1本ずつ（2027-01-01〜01-14、14人ぶん。2026-12-31、ユーザー指示「アイドル紹介毎日投稿いこ 特例で」）。
# このあいだ、アイカツのふだんの分は作らない。カドソバの日はカドソバ（20:00）も作る。終わったら自動でふだんの順番に戻る
SPECIAL |= {(dt.date(2027, 1, 1) + dt.timedelta(days=i)).isoformat(): [("aikatsu", "19:00", ["idol"])] for i in range(14)}

THEMES = {
    # アイカツ: インスタ（リール）・TikTok
    "aikatsu": ["idol", "coord", "diff14", "chance", "diff7", "since"],
    # カドソバ: TikTok・YouTube ショート
    "kadosoba": ["ranking", "diff"],
}
# 同じ型として数えるテーマ（見た目がほぼ同じもの）
FAMILY = {"diff14": "diff", "diff7": "diff", "e1day": "diff", "e2day": "diff"}
REPEAT_DAYS = 14
# アイドル紹介は毎回ちがう人なので、14日待たずに出してよい（続けては出さない。2026-12-30〜）
REPEAT_BY_THEME = {"idol": 6}
# アイカツも YouTube ショートへ（2026-12-09、ユーザー指示「アイカツの動画は Youtube も対応したい」。チャンネルはカドソバと同じ）
PLATFORMS = {"aikatsu": ["instagram", "tiktok", "youtube"], "kadosoba": ["tiktok", "youtube"]}
TAGS = {
    "aikatsu": "#アイカツアンコール #アイカツ #アイカツカード #パラレル #カード相場",
    "kadosoba": "#バトスラ #日輪バトルスラッシュ #鬼滅の刃 #トレカ相場 #カード相場",
}
CREDIT = "非公式ファンサイト　VOICEVOX:春日部つむぎ"


class Skip(Exception):
    """このテーマは今日は作れない（データが足りない・条件に合わない）"""


def run(cmd, cwd, env=None):
    print("$", " ".join(cmd), flush=True)
    subprocess.run(cmd, cwd=cwd, check=True, env={**os.environ, **(env or {})})


def browser_args():
    import glob
    for b in glob.glob("/opt/pw-browsers/chromium_headless_shell-*/chrome-linux/headless_shell"):
        if os.access(b, os.X_OK):
            return [f"--browser-executable={b}"]
    return []


def render(cwd, comp, out_mp4):
    os.makedirs(os.path.join(cwd, "out"), exist_ok=True)
    raw = os.path.join(cwd, "out", f"{comp}-raw.mp4")
    run(["npx", "remotion", "render", "src/index.ts", comp, raw, *browser_args(), "--concurrency=4", "--log=error"], cwd)
    run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-c:v", "libx264", "-crf", "20", "-preset", "medium",
         "-pix_fmt", "yuv420p", "-af", "loudnorm=I=-14:TP=-1.5", "-ar", "48000", "-c:a", "aac", "-b:a", "192k",
         "-movflags", "+faststart", out_mp4], cwd)


MAX_MB = 7.0  # Google ドライブへ Claude から送れるのは1本7.5MBくらいまで（2026-12-07 に確かめた）。ユーザー指示「この7MBで今後行こう」


def shrink(outdir):
    """video.mp4 が 7MB を超えていたら、2パスで 7MB に縮める（元は video_full.mp4 として残す。ドライブには置かない）"""
    src = os.path.join(outdir, "video.mp4")
    if os.path.getsize(src) <= MAX_MB * 1024 * 1024:
        return
    full = os.path.join(outdir, "video_full.mp4")
    os.replace(src, full)
    dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", full]))
    vb = int((MAX_MB * 8 * 1024 * 1024 / dur - 96000) / 1000)
    log = os.path.join(outdir, "ffpass")
    run(["ffmpeg", "-y", "-loglevel", "error", "-i", full, "-c:v", "libx264", "-b:v", f"{vb}k", "-pass", "1",
         "-passlogfile", log, "-preset", "slow", "-an", "-f", "mp4", "/dev/null"], outdir)
    run(["ffmpeg", "-y", "-loglevel", "error", "-i", full, "-c:v", "libx264", "-b:v", f"{vb}k", "-pass", "2",
         "-passlogfile", log, "-preset", "slow", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k",
         "-movflags", "+faststart", src], outdir)
    for f in os.listdir(outdir):
        if f.startswith("ffpass"):
            os.remove(os.path.join(outdir, f))
    if os.path.getsize(src) > 7.4 * 1024 * 1024:
        raise RuntimeError(f"7MB に縮まらなかった（{os.path.getsize(src) / 1e6:.1f}MB）")


def stills(cwd, comp, timeline, outdir):
    """場面ごとに1枚（終わり近く）写真を撮る。置く前に Claude が見て確かめる"""
    tl = json.load(open(os.path.join(cwd, timeline), encoding="utf-8"))
    fps = tl.get("fps", 30)
    for i, sc in enumerate(tl["scenes"]):
        f = int((sc["start"] + sc["dur"] * 0.8) * fps)
        run(["npx", "remotion", "still", "src/index.ts", comp, os.path.join(outdir, f"check-{i:02d}-{sc['key']}.png"),
             f"--frame={f}", *browser_args(), "--log=error"], cwd)


def md(d):
    return f"{int(d[5:7])}/{int(d[8:10])}" if d[:2] == "20" else d  # 「15時」などはそのまま


def sign(n):
    return f"+{n}" if n > 0 else f"{n}"


def jpy(n):
    return f"{int(round(n)):,}円"


# ---------------------------------------------------------------- アイカツ

def youtube_from_instagram(ig):
    """インスタの説明文から YouTube ショートの文を作る（1行目がタイトル。リンクを押せるのでサイトのアドレスを入れる）"""
    lines = ig.strip().split("\n")
    title = lines[0]
    if len(title) > 90:
        title = title[:90]
    body = [l.replace("プロフィールのリンクから", " https://kadosoba.com/aikatsu から") for l in lines[1:]]
    return "\n".join([f"{title} #Shorts", *[l for l in body if not l.startswith("（サイトのガイド")]])


def aikatsu_diff(days, outdir, series=None, prev_snap=None, comp="CmBoard"):
    """アイカツの前日比・ランキングの動画はスコアボード版（CmBoard）で作る（2026-12-18〜、ユーザー指示「全く違うデザインのランキング動画」。
    2026-12-20〜 すべてこちらに。ユーザー指摘「動画前回のデザインで行くはずじゃなかった？」）。前の見た目にするなら comp="CmDiff"。
    series（E2 など）を渡すと、その弾の ER・PR だけで比べる（2026-12-16〜、2弾の前日比）。
    prev_snap を渡すと、同じ日の15時に残した値段と、いま（20時）の値段をくらべる（2弾の発売日）"""
    cm = os.path.join(AIKATSU, "cm")
    if prev_snap:
        run([PY, "tools/make_diff_data.py", "--series", series, "--prev-snap", prev_snap], cm)
    else:
        run([PY, "tools/make_diff_data.py", "--days", str(days), *(["--series", series] if series else [])], cm)
    d = json.load(open(os.path.join(cm, "src", "diff.json"), encoding="utf-8"))
    moved = [x for x in d["items"] if x["change"] is not None]
    if len(moved) < (4 if series else 6):
        raise Skip(f"{days}日前と比べられるカードが{len(moved)}枚しかない")
    run([PY, "tools/make_diff_narration.py"], os.path.join(cm), {"VV": VV})
    tl = json.load(open(os.path.join(cm, "src", "diff-timeline.json"), encoding="utf-8"))
    by = {x["code"]: x for x in d["items"]}
    top, up, down = by[tl["top"]], by[tl["up"]], by[tl["down"]]
    span = (d.get("span") or {}).get("label") or f"{days}日"
    title = (d.get("heading") or {}).get("title", "アイカツ！アンコール パラレルTOP10").replace("アイカツ！アンコール ", "")
    when = span if prev_snap else "前日から" if days == 1 else f"この{span}で"
    render(cm, comp, os.path.join(outdir, "video.mp4"))
    stills(cm, comp, "src/diff-timeline.json", outdir)

    def rank_move(x):
        # 順位が同じときは「3位→3位」ではなく「3位キープ」（2026-12-18）
        if not x["prev_rank"]:
            return f"{x['rank']}位でTOP10入り"
        return f"{x['rank']}位キープ" if x["prev_rank"] == x["rank"] else f"{x['prev_rank']}位→{x['rank']}位"

    ig = "\n".join([
        f"【アイカツ！アンコール】{title}、{when}どう動いた？📈",
        "",
        f"{up['name']}は{rank_move(up)}（{sign(up['change_ratio'])}%）✨",
        f"{down['name']}は{rank_move(down)}（{sign(down['change_ratio'])}%）",
        "",
        f"1位の{top['name']}はいくらになった？👑",
        "全カードの値動きグラフは、プロフィールのリンクから💕",
        "",
        f"※フリマで販売中の出品の平均（{md(d['prev_date'])}→{md(d['date'])}）による参考値です",
        f"※{CREDIT}",
        "",
        TAGS["aikatsu"],
    ])
    tt = (f"アイカツ！アンコール {title}、{when}どう動いた？{up['name']}は{rank_move(up)}！"
          f"全カードのグラフはプロフィールのリンクから💕 ※販売中の出品の平均による参考値（{md(d['prev_date'])}→{md(d['date'])}）"
          f"・{CREDIT} {TAGS['aikatsu']}")
    return {"instagram": ig, "tiktok": tt}


def aikatsu_chance(outdir):
    cm = os.path.join(AIKATSU, "cm")
    run([PY, "tools/make_chance_data.py"], cm)
    d = json.load(open(os.path.join(cm, "src", "chance.json"), encoding="utf-8"))
    below = [x for x in d["items"] if x["from_peak_ratio"] <= -10]
    # 「今がチャンス！？」と言えるのは、上位の多くが30日の最高値より下がっているときだけ（うそにしない）
    if len(below) < 7:
        raise Skip(f"30日の最高値より10%以上下がっているのが{len(below)}枚だけ（今がチャンスとは言えない）")
    run([PY, "make_chance_narration.py"], os.path.join(cm, "tools"), {"VV": VV})
    render(cm, "CmChance", os.path.join(outdir, "video.mp4"))
    stills(cm, "CmChance", "src/chance-timeline.json", outdir)
    lo, hi = min(-x["from_peak_ratio"] for x in below), max(-x["from_peak_ratio"] for x in below)
    ig = "\n".join([
        "【アイカツ！アンコール】パラレル、買うなら今がチャンス！？💡",
        "",
        f"相場TOP10のうち{len(below)}枚が、30日の最高値より{lo:.0f}〜{hi:.0f}%安くなってるよ📉",
        "1位〜3位の30日グラフは、プロフィールのリンクから💕",
        "",
        f"※フリマで販売中の出品の平均（{md(d['start'])}〜{md(d['date'])}）による参考値です。これからの値段を約束するものではありません",
        f"※{CREDIT}",
        "",
        TAGS["aikatsu"],
    ])
    tt = (f"アイカツ！アンコール パラレル、買うなら今がチャンス！？TOP10のうち{len(below)}枚が30日の最高値より安く📉 "
          f"TOP3のグラフはプロフィールのリンクから💕 ※販売中の出品の平均による参考値・{CREDIT} {TAGS['aikatsu']}")
    return {"instagram": ig, "tiktok": tt}


def aikatsu_coord(outdir):
    """推しコーデ一式いくら？（2026-12-09〜、ユーザー指示）"""
    cm = os.path.join(AIKATSU, "cm")
    run([PY, "tools/make_coord_data.py"], cm)
    d = json.load(open(os.path.join(cm, "src", "coord.json"), encoding="utf-8"))
    if len(d["coords"]) < 3:
        raise Skip(f"値段のそろうコーデが{len(d['coords'])}組しかない")
    run([PY, "make_coord_narration.py"], os.path.join(cm, "tools"), {"VV": VV})
    d = json.load(open(os.path.join(cm, "src", "coord.json"), encoding="utf-8"))
    render(cm, "CmCoord", os.path.join(outdir, "video.mp4"))
    stills(cm, "CmCoord", "src/coord-timeline.json", outdir)
    cs = d["coords"]
    lines = [f"{c['idol']}の「{c.get('display') or c['title']}」{len(c['items'])}枚 … {jpy(c['total'])}" for c in cs[:-1]]
    top = cs[-1]
    ig = "\n".join([
        "【アイカツ！アンコール】推しコーデ、一式そろえるといくら？👗",
        "",
        *lines,
        f"そして{top['idol']}の「{top.get('display') or top['title']}」は…？👑",
        "",
        "あなたの推しコーデの合計は、プロフィールのリンクから💕",
        "（サイトのガイド「コーデをそろえる前に」に、ブランド・アイドル別の一覧があります）",
        "",
        f"※値段はフリマで販売中の出品の平均、無いカードはショップ参考価格（{md(d['date'])}時点）。通常版で計算した参考値です",
        f"※{CREDIT}",
        "",
        TAGS["aikatsu"].replace("#パラレル", "#推しコーデ"),
    ])
    tt = (f"アイカツ！アンコール 推しコーデ、一式そろえるといくら？👗 {lines[0]}から、いちばん高いのは…？"
          f"あなたの推しコーデの合計はプロフィールのリンクから💕 ※フリマ相場・ショップ参考価格による参考値（{md(d['date'])}）・{CREDIT} "
          + TAGS["aikatsu"].replace("#パラレル", "#推しコーデ"))
    return {"instagram": ig, "tiktok": tt}


def aikatsu_idol(outdir):
    """アイドル紹介（2026-12-30〜、ユーザー指示「アイドル紹介は追加して」）。まだ出していない人から順番に"""
    cm = os.path.join(AIKATSU, "cm")
    history = json.load(open(HISTORY, encoding="utf-8")) if os.path.exists(HISTORY) else []
    used = ",".join(h["idol"] for h in history if h.get("idol"))
    p = subprocess.run([PY, "tools/make_idol_data.py", "--used", used], cwd=cm)
    if p.returncode == 3:
        raise Skip("値段とグラフのそろうアイドルがいない")
    if p.returncode == 4:
        # 履歴に残さず止める（サイトが今日の値段になってから、もう一度流せば作れる）
        raise RuntimeError("サイトの値段がまだ今日のものではない。朝の更新（track-prices → 公開）を確かめてから作り直す")
    if p.returncode != 0:
        raise RuntimeError(f"make_idol_data.py が失敗（{p.returncode}）")
    run([PY, "tools/make_idol_narration.py"], cm, {"VV": VV})
    d = json.load(open(os.path.join(cm, "src", "idol.json"), encoding="utf-8"))
    render(cm, "CmIdol", os.path.join(outdir, "video.mp4"))
    stills(cm, "CmIdol", "src/idol-timeline.json", outdir)
    n, top, name = len(d["parallel"]), d["top"], d["idol"]
    lot = f"{n}枚で" if n > 1 else ""
    tags = TAGS["aikatsu"].replace("#パラレル", f"#{name} #パラレル")
    ig = "\n".join([
        f"【アイカツ！アンコール】{name}のカード、いまいくら？💖",
        "",
        f"代表コーデ「{d['display']}」",
        f"通常版 … {lot}{jpy(d['normal_total'])}",
        f"パラレル … {lot}{jpy(d['parallel_total'])}✨",
        *([f"いちばん高いのは「{top['name']}」の{jpy(top['price'])}👑"] if n > 1 else []),
        "",
        f"{name}のカードは全部で{d['count']}枚。値動きのグラフはプロフィールのリンクから💕",
        "次に見たいアイドルをコメントで教えてね！",
        "",
        f"※フリマで販売中の出品の平均（{md(d['date'])}時点）による参考値です",
        f"※{CREDIT}",
        "",
        tags,
    ])
    tt = (f"アイカツ！アンコール {name}のカード、いまいくら？💖「{d['display']}」は通常版が{lot}{jpy(d['normal_total'])}、パラレルだと…？"
          f"次に見たいアイドルをコメントで教えてね！グラフはプロフィールのリンクから💕 "
          f"※販売中の出品の平均による参考値（{md(d['date'])}）・{CREDIT} {tags}")
    return {"instagram": ig, "tiktok": tt, "_idol": name}


def aikatsu_since(outdir):
    """稼働日に買ってたら、いまいくら？（2026-12-12〜、ユーザー指示「④で行こう」）"""
    cm = os.path.join(AIKATSU, "cm")
    run([PY, "make_since_data.py"], os.path.join(cm, "tools"))
    d = json.load(open(os.path.join(cm, "src", "since.json"), encoding="utf-8"))
    if len(d["up"]) < 3 or len(d["down"]) < 2:
        raise Skip("上がったカードが3枚・下がったカードが2枚そろわない")
    run([PY, "make_since_narration.py"], os.path.join(cm, "tools"), {"VV": VV})
    render(cm, "CmSince", os.path.join(outdir, "video.mp4"))
    stills(cm, "CmSince", "src/since-timeline.json", outdir)
    n, up, down = d["counts"], d["up"], d["down"]
    kind = lambda r: "パラレル" if r["parallel"] else "通常版"
    ups = [f"{i + 1}位 {r['name']}（{kind(r)}）{jpy(r['from'])}→{jpy(r['to'])}（{sign(round(r['change_ratio']))}%）" for i, r in enumerate(up)]
    ig = "\n".join([
        "【アイカツ！アンコール】10月末に買ってたら、いまいくら？💸",
        "",
        f"{md(d['start'])}と{md(d['date'])}の値段をくらべてみたよ📈",
        *ups,
        "",
        f"でも上がったのは{n['all']}枚中たった{n['up']}枚！",
        f"{down[0]['name']}（{kind(down[0])}）は{jpy(down[0]['from'])}→{jpy(down[0]['to'])}と、ほぼ半額に📉",
        "通常版は今が集めどきかも？全カードのグラフはプロフィールのリンクから💕",
        "",
        "※フリマで販売中の出品の平均による参考値です。これからの値段を約束するものではありません",
        f"※{CREDIT}",
        "",
        TAGS["aikatsu"],
    ])
    tt = (f"アイカツ！アンコール 10月末に買ってたら、いまいくら？💸 1位は{up[0]['name']}で{jpy(up[0]['from'])}→{jpy(up[0]['to'])}！"
          f"でも上がったのは{n['all']}枚中{n['up']}枚だけ📉 全カードのグラフはプロフィールのリンクから💕 "
          f"※販売中の出品の平均による参考値・{CREDIT} {TAGS['aikatsu']}")
    return {"instagram": ig, "tiktok": tt}


def aikatsu_rank(outdir, series=None, save_snap=None, time_label=None, time_read=None):
    """相場ランキング TOP10（毎回のデータで作る。2026-12-16〜、2弾の発売日と4日目）。
    save_snap を渡すと、いまの値段を残す（20時の「15時からどう動いた？」がくらべる）"""
    cm = os.path.join(AIKATSU, "cm")
    try:
        run([PY, "tools/make_rank_data.py", *(["--series", series] if series else []),
             *(["--save-snap", save_snap] if save_snap else []),
             *(["--time-label", time_label, "--time-read", time_read] if time_label else [])], cm)
    except subprocess.CalledProcessError:
        raise Skip("値段の出ているカードが少ない")
    run([PY, "tools/make_rank_narration.py"], cm, {"VV": VV})
    d = json.load(open(os.path.join(cm, "src", "rank.json"), encoding="utf-8"))
    render(cm, "CmRankLive", os.path.join(outdir, "video.mp4"))
    stills(cm, "CmRankLive", "src/rank-timeline.json", outdir)
    items = d["items"]
    label = d["title"].replace(" 相場ランキング", "").strip()
    if time_label:
        label = f"{label} {time_label}の"
    kind = lambda r: f"パラレル{r['rarity']}" if r["parallel"] else r["rarity"]
    # フリマの相場がまだ無いカードはショップの値段で順位に入れている（2026-12-17〜）
    shop = lambda r: "※ショップ価格" if r.get("basis") == "shop" else (f"（ショップ {jpy(r['shop'])}）" if r.get("shop") else "")
    top3 = [f"{r['rank']}位 {r['name']}（{kind(r)}）{jpy(r['price'])}{shop(r)}" for r in items[:3]]
    ig = "\n".join([
        f"【アイカツ！アンコール】{label}相場ランキング TOP{len(items)}👑",
        "",
        *top3,
        "",
        f"4位〜{len(items)}位は動画で✨ 全カードのグラフはプロフィールのリンクから💕",
        "",
        f"※{d['as_of_label']}、フリマで販売中の出品の平均による参考値です。ショップはカードショップの販売価格です（フリマの相場がまだ無いカードはショップ価格で並べています）",
        f"※{CREDIT}",
        "",
        TAGS["aikatsu"],
    ])
    tt = (f"アイカツ！アンコール {label}相場ランキング TOP{len(items)}👑 1位は{items[0]['name']}（{kind(items[0])}）{jpy(items[0]['price'])}！"
          f"全カードのグラフはプロフィールのリンクから💕 ※{d['as_of_label']}・販売中の出品の平均による参考値・{CREDIT} {TAGS['aikatsu']}")
    return {"instagram": ig, "tiktok": tt}


# ---------------------------------------------------------------- カドソバ

def kadosoba_snapshot(cm):
    """ランキングのときも今日の順位を残す（次の「前回からどう動いた？」の比べる相手になる）"""
    req = urllib.request.Request("https://kadosoba.com/api/x-ranking.json", headers={"User-Agent": "kadosoba-video (own site)"})
    now = json.loads(urllib.request.urlopen(req, timeout=60).read())
    now["items"] = now["items"][:10]
    json.dump(now, open(os.path.join(cm, "src", "snapshots", f"{now['date']}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def kadosoba_ranking(outdir):
    cm = os.path.join(NICHIRIN, "cm")
    p = subprocess.run(["bash", "tools/render_ranking.sh"], cwd=cm, env={**os.environ, "VV": VV})
    if p.returncode == 3:
        raise Skip("相場の付いたカードが足りない")
    if p.returncode != 0:
        raise RuntimeError(f"render_ranking.sh が失敗（{p.returncode}）")
    d = json.load(open(os.path.join(cm, "src", "data.json"), encoding="utf-8"))
    n = len(d["items"])
    shutil.copy(os.path.join(cm, "out", f"kadosoba-all-top{n}-{d['date']}.mp4"), os.path.join(outdir, "video.mp4"))
    stills(cm, "RankingTop10", "src/timeline.json", outdir)
    kadosoba_snapshot(cm)
    top = d["items"][0]
    tt = (f"鬼滅の刃 日輪バトルスラッシュ 高額カードTOP{n}（{md(d['date'])}時点）🔥 1位はいくら？"
          f"全カードの相場と値動きはプロフィールのリンクから！ ※フリマで販売中の出品の平均などによる参考値・{CREDIT} {TAGS['kadosoba']}")
    yt = "\n".join([
        f"【バトスラ】高額カードTOP{n}｜鬼滅の刃 日輪バトルスラッシュ（{md(d['date'])}時点）#Shorts",
        f"日輪バトルスラッシュの高額カードTOP{n}を紹介！",
        "全カードの相場と値動きのグラフは https://kadosoba.com で見られます。",
        "",
        "※フリマで販売中の出品の平均などによる参考値です",
        f"※{CREDIT}",
        "",
        TAGS["kadosoba"],
    ])
    return {"tiktok": tt, "youtube": yt, "_note": f"1位 {top['name']} {jpy(top['price'])}"}


def kadosoba_diff(outdir):
    cm = os.path.join(NICHIRIN, "cm")
    snaps = sorted(f for f in os.listdir(os.path.join(cm, "src", "snapshots")) if f.endswith(".json"))
    if not snaps:
        raise Skip("比べる前回の順位が無い")
    run([PY, "tools/make_diff_data.py"], cm)
    d = json.load(open(os.path.join(cm, "src", "diff.json"), encoding="utf-8"))
    days = (dt.date.fromisoformat(d["date"]) - dt.date.fromisoformat(d["prev_date"])).days
    if days < 3:
        raise Skip(f"前回から{days}日しかたっていない")
    if len([x for x in d["items"] if x["change"] is not None]) < 6:
        raise Skip("前回と比べられるカードが少ない")
    run([PY, "tools/make_diff_narration.py"], cm, {"VV": VV})
    run([PY, "tools/make_diff_bgm.py"], cm)
    render(cm, "RankingDiff", os.path.join(outdir, "video.mp4"))
    stills(cm, "RankingDiff", "src/diff-timeline.json", outdir)
    tl = json.load(open(os.path.join(cm, "src", "diff-timeline.json"), encoding="utf-8"))
    by = {x["key"]: x for x in d["items"]}
    up = by.get(tl.get("up"))
    head = f"高額カードTOP10、前回から{days}日でどう動いた？"
    tt = (f"鬼滅の刃 日輪バトルスラッシュ {head}"
          + (f"{up['name']}は{str(up['prev_rank']) + '位' if up['prev_rank'] else '圏外'}→{up['rank']}位！" if up else "")
          + f"全カードのグラフはプロフィールのリンクから！ ※販売中の出品の平均などによる参考値（{md(d['prev_date'])}→{md(d['date'])}）・{CREDIT} {TAGS['kadosoba']}")
    yt = "\n".join([
        f"【バトスラ】{head}｜鬼滅の刃 日輪バトルスラッシュ #Shorts",
        f"{md(d['prev_date'])}→{md(d['date'])} の順位と値段の動きをまとめました。",
        "全カードの相場と値動きのグラフは https://kadosoba.com で見られます。",
        "",
        "※フリマで販売中の出品の平均などによる参考値です",
        f"※{CREDIT}",
        "",
        TAGS["kadosoba"],
    ])
    return {"tiktok": tt, "youtube": yt}


BUILD = {
    ("aikatsu", "diff14"): lambda o: aikatsu_diff(14, o),
    ("aikatsu", "diff7"): lambda o: aikatsu_diff(7, o),
    ("aikatsu", "chance"): aikatsu_chance,
    ("aikatsu", "coord"): aikatsu_coord,
    ("aikatsu", "since"): aikatsu_since,
    ("aikatsu", "idol"): aikatsu_idol,
    # アイカツ2弾の発売の週だけ使う（SPECIAL）
    ("aikatsu", "e2rank"): lambda o: aikatsu_rank(o, "E2"),
    # 2弾の発売日（12/17）: 15時の値段のランキング（値段を残す）と、20時に「15時からどう動いた？」
    ("aikatsu", "e2rank15"): lambda o: aikatsu_rank(o, "E2", save_snap="E2-2026-12-17-1500"),
    ("aikatsu", "e2intra"): lambda o: aikatsu_diff(0, o, "E2", prev_snap="E2-2026-12-17-1500"),
    # 20時は比較ではなく、その時点の新しい相場ランキング（2026-12-17、ユーザー指示「15時の比較動画じゃなくて、19時頃の新しい相場表として…
    # 20時の相場ランキングですという形で」。15時はショップの値段で並べたカードが多く、比べると値段がおかしくなるため）
    ("aikatsu", "e2rank20"): lambda o: aikatsu_rank(o, "E2", time_label="20時", time_read="二十時"),
}
# 12/17: トロピカルバスケットシューズ（通常版）の値段に別のゲーム「アイプリ」の出品がまざっていたので、2弾の動画から外す
# （15時の分も外して作った。判定のルールを直すまで）
os.environ.setdefault("EXCLUDE_CODES", "E2-68_PR")
BUILD |= {
    # 全カードのランキングもスコアボード版で（TOP10の順位と前日からの動き。2026-12-20〜）
    ("aikatsu", "allrank"): lambda o: aikatsu_diff(1, o),
    ("aikatsu", "e2day"): lambda o: aikatsu_diff(1, o, "E2", comp="CmBoard"),
    ("aikatsu", "e1day"): lambda o: aikatsu_diff(1, o, "E1"),
    ("kadosoba", "ranking"): kadosoba_ranking,
    ("kadosoba", "diff"): kadosoba_diff,
}


def today_jst():
    return dt.datetime.now(JST).date()


def site_for(day):
    return {0: "aikatsu", 1: "kadosoba", 2: None}[(day - ANCHOR).days % 3]


def make(day, site, order, post_time, history, reasons, slot=None):
    """order のテーマを前から試し、できた1本をフォルダに書き出す。できたら True"""
    for theme in order:
        folder = f"{day.isoformat()}_{site}_{theme}"
        outdir = os.path.join(HERE, "out", folder)
        shutil.rmtree(outdir, ignore_errors=True)
        os.makedirs(outdir)
        try:
            caps = BUILD[(site, theme)](outdir)
        except Skip as e:
            reasons.append(f"{theme}: {e}")
            shutil.rmtree(outdir, ignore_errors=True)
            continue
        shrink(outdir)
        if site == "aikatsu" and "youtube" not in caps:
            caps["youtube"] = youtube_from_instagram(caps["instagram"])
        note = caps.pop("_note", None)
        idol = caps.pop("_idol", None)
        for name, text in caps.items():
            open(os.path.join(outdir, f"{name}.txt"), "w", encoding="utf-8").write(text.strip() + "\n")
        post_at = f"{day.isoformat()}T{post_time}+09:00"
        info = {"site": site, "platforms": PLATFORMS[site], "post_at": post_at, "theme": theme}
        json.dump(info, open(os.path.join(outdir, "info.json"), "w", encoding="utf-8"), ensure_ascii=False)
        h = {"date": day.isoformat(), "site": site, "theme": theme, "folder": folder}
        if slot:
            h["slot"] = slot
        if idol:
            h["idol"] = idol  # 次に別の人を選ぶため
        history.append(h)
        json.dump(history, open(HISTORY, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(json.dumps({"folder": outdir, "site": site, "theme": theme, "post_at": post_at, "skipped": reasons, "note": note},
                         ensure_ascii=False))
        return True
    return False


def main():
    """1回の実行で1本作る。その日に作るものが残っていれば、もう一度実行すると次の1本を作る
    （SPECIAL の日は2本以上になることがある。{"skip": ...} が出たらその日はおしまい）"""
    ap = argparse.ArgumentParser()
    ap.add_argument("--site", choices=["aikatsu", "kadosoba"])
    ap.add_argument("--theme")
    ap.add_argument("--date", help="投稿日（JST、YYYY-MM-DD）")
    args = ap.parse_args()
    day = dt.date.fromisoformat(args.date) if args.date else today_jst()
    history = json.load(open(HISTORY, encoding="utf-8")) if os.path.exists(HISTORY) else []
    reasons = []

    # 決まった日の分（SPECIAL）。同じ日・同じ時刻のものをまだ作っていなければ作る
    special = SPECIAL.get(day.isoformat(), []) if not (args.site or args.theme) else []
    for sp_site, post_time, cands in special:
        if any(h["date"] == day.isoformat() and h.get("slot") == post_time for h in history):
            continue
        ready = READY.get((day.isoformat(), post_time))
        if ready and dt.datetime.now(JST).strftime("%Y-%m-%d %H:%M") < f"{day.isoformat()} {ready}":
            print(json.dumps({"skip": f"{post_time} の分は {ready} 以降に作る（値段を取り直してから）"}, ensure_ascii=False))
            return
        made = {h["theme"] for h in history if h["date"] == day.isoformat()}
        order = [t for t in cands if t not in made]
        if make(day, sp_site, order, post_time, history, reasons, slot=post_time):
            return
        # 作れなかった時刻は記録して次へ（もう一度実行しても同じ時刻をくり返さないように）
        history.append({"date": day.isoformat(), "site": sp_site, "theme": "none", "slot": post_time, "failed": reasons[:]})
        json.dump(history, open(HISTORY, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(json.dumps({"failed": f"{day} {post_time} の分が作れなかった。もう一度実行すると次の分へ", "reasons": reasons},
                         ensure_ascii=False))
        sys.exit(4)

    site = args.site or site_for(day)
    # SPECIAL で同じサイトを作った日は、ふだんの担当の分は作らない
    if not args.site and any(sp[0] == site for sp in special):
        site = None
    if not site:
        print(json.dumps({"skip": "今日の分はもう無い（お休みの日、または決まった日の分だけ）"}, ensure_ascii=False))
        return
    if not args.site and any(h["date"] == day.isoformat() and h["site"] == site and not h.get("slot") for h in history):
        print(json.dumps({"skip": f"{day} の {site} はもう作ってある"}, ensure_ascii=False))
        return
    themes = THEMES[site]
    if args.theme:
        order = [args.theme]
    else:
        last = next((h["theme"] for h in reversed(history) if h["site"] == site and h["theme"] in themes), None)
        i = (themes.index(last) + 1) % len(themes) if last in themes else 0
        order = themes[i:] + themes[:i]
    # 同じ型の動画は、そのサイトで14日あける（2026-12-09、ユーザー指摘「その動画最近あげたばっか」。
    # 12/6 の試しと同じ「この2週間でどう動いた？」を12/9に作ってしまった）。diff14 と diff7 は同じ型として数える
    if not args.theme:
        recent = {FAMILY.get(h["theme"], h["theme"]) for h in history
                  if h["site"] == site and (day - dt.date.fromisoformat(h["date"])).days < REPEAT_BY_THEME.get(h["theme"], REPEAT_DAYS)}
        for t in list(order):
            if FAMILY.get(t, t) in recent:
                reasons.append(f"{t}: {REPEAT_BY_THEME.get(t, REPEAT_DAYS)}日以内に同じ型を出した")
                order.remove(t)
    if make(day, site, order, POST_TIME, history, reasons):
        return
    print(json.dumps({"skip": "作れるテーマが無かった", "reasons": reasons}, ensure_ascii=False))
    sys.exit(3)


if __name__ == "__main__":
    main()
