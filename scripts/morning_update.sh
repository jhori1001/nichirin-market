#!/usr/bin/env bash
# 毎朝7時までに、両方のサイトの相場を今日のものにする（2027-01-01〜、docs/09_clock.md）。
# Claude の予約が流す（0:07 と 3:37 に collect ＝集めて書き出すだけ、6:41 に check ＝足りない分を済ませて 7:00 に公開）。GitHub の決まった時刻の実行は数時間遅れることがあるため。
#   1. 相場集め3つを動かす（今日の0時より後に成功した・動いている分は頼まない）
#   2. 終わるまで待つ。失敗したら1回だけやり直す
#   3. アイカツの書き出しを動かす（公開はまだしない）
#   4. 7:00 ちょうどに両方のサイトが切りかわるように公開を頼み、本番のページの日付が今日になったか確かめる
# どのモードも、今日もう終わっている分は飛ばす。何度流してもよい。
# 最後の行が RESULT ok なら成功。RESULT ng なら理由が上に出ている。
set -u
cd "$(dirname "$0")/.."
MODE=${1:-all}
N=jhori1001/nichirin-market A=jhori1001/aikatsu-market
TODAY=$(TZ=Asia/Tokyo date +%F)
MIDNIGHT=$(date -u -d "$(TZ=Asia/Tokyo date +%F) 00:00 +0900" +%FT%TZ)
say() { echo "$(TZ=Asia/Tokyo date +%H:%M:%S) $*"; }
runs() { gh api "repos/$1/actions/workflows/$2/runs?per_page=30&created=%3E$3" --jq "$4" 2>/dev/null; }
# 何もしないで終わった実行（guard が止めたもの）は1分以内で終わるので、成功に数えない
DONE='[.workflow_runs[]|select(.conclusion=="success" and ((.updated_at|fromdate)-(.run_started_at|fromdate))>=MIN)]|length'
LIVE='[.workflow_runs[]|select(.status!="completed")]|length'
state() { # リポジトリ ワークフロー この時刻より後 短くてもこの秒数
  local d l; d=$(runs "$1" "$2" "$3" "${DONE/MIN/$4}"); l=$(runs "$1" "$2" "$3" "$LIVE")
  if [ "${d:-0}" -gt 0 ]; then echo done; elif [ "${l:-0}" -gt 0 ]; then echo live; else echo none; fi
}
ask() { # リポジトリ ワークフロー 枝 [dry]
  local x=(); [ "${4:-}" = dry ] && x=(-f "inputs[dry_run]=false")
  gh api -X POST "repos/$1/actions/workflows/$2/dispatches" -f ref="$3" "${x[@]}" >/dev/null && say "動かした: $2"
}
# 終わるまで待つ。失敗したら1回だけやり直す
finish() { # リポジトリ ワークフロー 枝 dry/- 後 秒数 待つ分
  local tries=0 end=$((SECONDS + $7 * 60)) s
  while [ $SECONDS -lt $end ]; do
    s=$(state "$1" "$2" "$5" "$6")
    [ "$s" = done ] && { say "終わった: $2"; return 0; }
    if [ "$s" = none ]; then
      [ $tries -ge 2 ] && { say "2回失敗: $2"; return 1; }
      ask "$1" "$2" "$3" "$4"; tries=$((tries + 1)); sleep 25
    fi
    sleep "${POLL:-20}"
  done
  say "時間切れ: $2"; return 1
}
ng=0
say "今日は $TODAY"
finish $N daily-update.yml master - "$MIDNIGHT" 300 100 & p1=$!
finish $A track-prices.yml main dry "$MIDNIGHT" 300 100 & p2=$!
finish $A fetch-shop-prices.yml main dry "$MIDNIGHT" 30 30 & p3=$!
for p in $p1 $p2 $p3; do wait $p || ng=1; done
# 集め終わったものを、必ず書き出しておく（公開はまだしない）
built=$(runs $A build-static.yml "$MIDNIGHT" '[.workflow_runs[]|select(.conclusion=="success")|.run_started_at]|max // ""')
took=$(runs $A track-prices.yml "$MIDNIGHT" '[.workflow_runs[]|select(.conclusion=="success")|.updated_at]|max // ""')
if [ "$MODE" = all ] || [[ "$built" < "$took" ]]; then T=$(date -u +%FT%TZ); finish $A build-static.yml main - "$T" 20 15 || ng=1; fi

if [ "$MODE" = collect ]; then
  [ $ng = 0 ] && echo "RESULT ok（集めて書き出すところまで）" || { echo "RESULT ng"; exit 1; }
  exit 0
fi

# ---- 公開: 6:47 まで待ってから頼む（ワークフローが書き出しを済ませ、7:00 に切りかわるように出す）
jst() { TZ=Asia/Tokyo date -d "$1" +%s; }
wait_until() { local w=$(( $(jst "$1") - $(date +%s) )); [ $w -gt 0 ] && { say "$1 まで待つ"; sleep $w; }; return 0; }
wait_until 06:47
S=$(date -u -d "@$(jst 06:40)" +%FT%TZ)
# 毎時の見回り（調べるだけで数秒で終わる）が動いているだけなら、少し待って見直す
for _ in 1 2 3; do d=$(state $N deploy-cloudflare.yml "$S" 45); [ "$d" = live ] || break; sleep 20; done
if [ "$d" = none ]; then
  if [ "$(date +%s)" -lt "$(jst 06:57)" ]; then I=(-f "inputs[at]=07:00"); else I=(-f "inputs[now]=true"); fi
  gh api -X POST "repos/$N/actions/workflows/deploy-cloudflare.yml/dispatches" -f ref=master "${I[@]}" >/dev/null && say "公開を頼んだ（${I[1]}）"
  sleep 25
fi
last() { curl -fsSL --retry 3 -A "kadosoba-clock (own site)" "$1" | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}T00:00:00' | sort | tail -1 | cut -c1-10; }
both() { a=$(last https://kadosoba.com/aikatsu/cards/E1-30_ER_p1); n=$(last https://kadosoba.com/cards/A03-009); [ "$a" = "$TODAY" ] && [ "$n" = "$TODAY" ]; }
wait_until 06:59:40
end=$((SECONDS + 600)); while ! both && [ $SECONDS -lt $end ]; do sleep 5; done
say "サイトの日付: アイカツ $a / カドソバ $n"
both || ng=1
# 毎朝の結果を残す（2027-01-01、ユーザー指示「何回成功したか記録してまた教えて」）。1日1行。流し直したら書きかえる
L=docs/morning_log.md; now=$(TZ=Asia/Tokyo date +%H:%M:%S)
if [ "$a" = "$TODAY" ] && [ "$n" = "$TODAY" ]; then [[ "$now" < "07:02" ]] && r="成功" || r="おくれ"; else r="失敗"; fi
if [ "$(TZ=Asia/Tokyo date +%H)" -lt 12 ]; then
  grep -v "^| $TODAY |" $L > $L.tmp; echo "| $TODAY | $r | $now | アイカツ $a・カドソバ $n |" >> $L.tmp; mv $L.tmp $L
fi
[ $ng = 0 ] && echo "RESULT ok" || { echo "RESULT ng"; exit 1; }
