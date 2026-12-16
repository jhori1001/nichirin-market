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

THEMES = {
    # アイカツ: インスタ（リール）・TikTok
    "aikatsu": ["coord", "diff14", "chance", "diff7", "since"],
    # カドソバ: TikTok・YouTube ショート
    "kadosoba": ["ranking", "diff"],
}
# 同じ型として数えるテーマ（見た目がほぼ同じもの）
FAMILY = {"diff14": "diff", "diff7": "diff"}
REPEAT_DAYS = 14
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
    return f"{int(d[5:7])}/{int(d[8:10])}"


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
    body = [l.replace("プロフィールのリンクから", "https://kadosoba.com/aikatsu から") for l in lines[1:]]
    return "\n".join([f"{title} #Shorts", *[l for l in body if not l.startswith("（サイトのガイド")]])


def aikatsu_diff(days, outdir):
    cm = os.path.join(AIKATSU, "cm")
    run([PY, "tools/make_diff_data.py", "--days", str(days)], cm)
    d = json.load(open(os.path.join(cm, "src", "diff.json"), encoding="utf-8"))
    moved = [x for x in d["items"] if x["change"] is not None]
    if len(moved) < 6:
        raise Skip(f"{days}日前と比べられるカードが{len(moved)}枚しかない")
    run([PY, "tools/make_diff_narration.py"], os.path.join(cm), {"VV": VV})
    tl = json.load(open(os.path.join(cm, "src", "diff-timeline.json"), encoding="utf-8"))
    by = {x["code"]: x for x in d["items"]}
    top, up, down = by[tl["top"]], by[tl["up"]], by[tl["down"]]
    span = (d.get("span") or {}).get("label") or f"{days}日"
    render(cm, "CmDiff", os.path.join(outdir, "video.mp4"))
    stills(cm, "CmDiff", "src/diff-timeline.json", outdir)

    def rank_move(x):
        return f"{x['prev_rank']}位→{x['rank']}位" if x["prev_rank"] else f"{x['rank']}位でTOP10入り"

    ig = "\n".join([
        f"【アイカツ！アンコール】パラレルTOP10、この{span}でどう動いた？📈",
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
    tt = (f"アイカツ！アンコール パラレルTOP10、この{span}でどう動いた？{up['name']}は{rank_move(up)}！"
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
        "【アイカツ！アンコール】稼働日に買ってたら、いまいくら？💸",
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
    tt = (f"アイカツ！アンコール 稼働日に買ってたら、いまいくら？💸 1位は{up[0]['name']}で{jpy(up[0]['from'])}→{jpy(up[0]['to'])}！"
          f"でも上がったのは{n['all']}枚中{n['up']}枚だけ📉 全カードのグラフはプロフィールのリンクから💕 "
          f"※販売中の出品の平均による参考値・{CREDIT} {TAGS['aikatsu']}")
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
    ("kadosoba", "ranking"): kadosoba_ranking,
    ("kadosoba", "diff"): kadosoba_diff,
}


def today_jst():
    return dt.datetime.now(JST).date()


def site_for(day):
    return {0: "aikatsu", 1: "kadosoba", 2: None}[(day - ANCHOR).days % 3]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--site", choices=["aikatsu", "kadosoba"])
    ap.add_argument("--theme")
    ap.add_argument("--date", help="投稿日（JST、YYYY-MM-DD）")
    args = ap.parse_args()
    day = dt.date.fromisoformat(args.date) if args.date else today_jst()
    site = args.site or site_for(day)
    if not site:
        print(json.dumps({"skip": "今日はお休みの日（3日のうち1日）"}, ensure_ascii=False))
        return
    history = json.load(open(HISTORY, encoding="utf-8")) if os.path.exists(HISTORY) else []
    if not args.site and any(h["date"] == day.isoformat() and h["site"] == site for h in history):
        print(json.dumps({"skip": f"{day} の {site} はもう作ってある"}, ensure_ascii=False))
        return
    themes = THEMES[site]
    if args.theme:
        order = [args.theme]
    else:
        last = next((h["theme"] for h in reversed(history) if h["site"] == site), None)
        i = (themes.index(last) + 1) % len(themes) if last in themes else 0
        order = themes[i:] + themes[:i]
    reasons = []
    # 同じ型の動画は、そのサイトで14日あける（2026-12-09、ユーザー指摘「その動画最近あげたばっか」。
    # 12/6 の試しと同じ「この2週間でどう動いた？」を12/9に作ってしまった）。diff14 と diff7 は同じ型として数える
    if not args.theme:
        recent = {FAMILY.get(h["theme"], h["theme"]) for h in history
                  if h["site"] == site and (day - dt.date.fromisoformat(h["date"])).days < REPEAT_DAYS}
        for t in list(order):
            if FAMILY.get(t, t) in recent:
                reasons.append(f"{t}: 14日以内に同じ型を出した")
                order.remove(t)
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
        for name, text in caps.items():
            open(os.path.join(outdir, f"{name}.txt"), "w", encoding="utf-8").write(text.strip() + "\n")
        info = {"site": site, "platforms": PLATFORMS[site], "post_at": f"{day.isoformat()}T{POST_TIME}+09:00", "theme": theme}
        json.dump(info, open(os.path.join(outdir, "info.json"), "w", encoding="utf-8"), ensure_ascii=False)
        history.append({"date": day.isoformat(), "site": site, "theme": theme, "folder": folder})
        json.dump(history, open(HISTORY, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(json.dumps({"folder": outdir, "site": site, "theme": theme, "skipped": reasons, "note": note}, ensure_ascii=False))
        return
    print(json.dumps({"skip": "作れるテーマが無かった", "reasons": reasons}, ensure_ascii=False))
    sys.exit(3)


if __name__ == "__main__":
    main()
