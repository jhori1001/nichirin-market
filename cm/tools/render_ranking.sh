#!/usr/bin/env bash
# 「高額カード TOP10」動画を、準備から書き出しまで1回で作る（2026-12-01〜）。
#
#   tools/render_ranking.sh          # 全体の TOP10
#   tools/render_ranking.sh 3弾      # 3弾だけの TOP10（「3弾 高額カード TOP10（速報）」）
#
# 新しい作業環境でもそのまま動くように、足りないもの（フォント・VOICEVOX・numpy・Remotion）は
# ここで落としてくる。VOICEVOX 一式は $VV（既定 ~/.cache/kadosoba-vv）に置く（リポジトリの外）。
# 相場の付いたカードが MIN 枚（既定5）に満たないときは何も作らず、終了コード 3 で終わる。
# できた動画: out/kadosoba-<弾 or all>-top<N>-<日付>.mp4（out/ は .gitignore 済み）
set -euo pipefail
cd "$(dirname "$0")/.."

SERIES="${1:-}"
MIN="${MIN:-5}"
VV="${VV:-$HOME/.cache/kadosoba-vv}"
GH=https://github.com

# ---- フォント（OFL）
mkdir -p public/fonts
for f in ofl/delagothicone/DelaGothicOne-Regular.ttf ofl/zenkakugothicnew/ZenKakuGothicNew-Black.ttf ofl/zenkakugothicnew/ZenKakuGothicNew-Bold.ttf; do
  [ -s "public/fonts/$(basename "$f")" ] || curl -fsSL -o "public/fonts/$(basename "$f")" "https://raw.githubusercontent.com/google/fonts/main/$f"
done

# ---- VOICEVOX（CORE 0.16.4・onnxruntime 1.17.3・open_jtalk 辞書 1.11・0.vvm）と numpy
mkdir -p "$VV"
(
  cd "$VV"
  # 落とす途中で切れることがあるので、ファイルに落としてから展開する（3回まで試す）
  fetch() { for i in 1 2 3; do curl -fsSL --retry 3 -o "$2" "$1" && return 0; sleep 3; done; return 1; }
  [ -d voicevox_onnxruntime-linux-x64-1.17.3 ] || { fetch "$GH/VOICEVOX/onnxruntime-builder/releases/download/voicevox_onnxruntime-1.17.3/voicevox_onnxruntime-linux-x64-1.17.3.tgz" ort.tgz && tar xzf ort.tgz; }
  [ -s 0.vvm ] || fetch "$GH/VOICEVOX/voicevox_vvm/releases/download/0.16.3/0.vvm" 0.vvm
  [ -d open_jtalk_dic_utf_8-1.11 ] || { fetch "$GH/r9y9/open_jtalk/releases/download/v1.11.1/open_jtalk_dic_utf_8-1.11.tar.gz" dic.tgz && tar xzf dic.tgz; }
  if [ ! -x venv/bin/python ]; then
    python3 -m venv venv
    fetch "$GH/VOICEVOX/voicevox_core/releases/download/0.16.4/voicevox_core-0.16.4-cp310-abi3-manylinux_2_34_x86_64.whl" voicevox_core-0.16.4-cp310-abi3-manylinux_2_34_x86_64.whl
    venv/bin/pip install -q voicevox_core-0.16.4-cp310-abi3-manylinux_2_34_x86_64.whl numpy
  fi
)
PY="$VV/venv/bin/python"

# ---- Remotion
[ -d node_modules/remotion ] || npm install --no-audit --no-fund --silent

# ---- データ（公開サイトから。相場の付いたカードが足りなければここで終わる）
args=(--min "$MIN")
[ -n "$SERIES" ] && args+=(--series "$SERIES")
set +e
"$PY" tools/make_ranking_data.py "${args[@]}"
code=$?
set -e
[ $code -eq 0 ] || exit $code

# ---- 声・場面の長さ・BGM
VV="$VV" "$PY" tools/make_narration.py
"$PY" tools/make_bgm.py

# ---- 書き出し（この環境のブラウザがあれば使う。無ければ Remotion が自分で落とす）
browser=()
for b in /opt/pw-browsers/chromium_headless_shell-*/chrome-linux/headless_shell; do
  [ -x "$b" ] && browser=(--browser-executable="$b") && break
done
mkdir -p out
npx remotion render src/index.ts RankingTop10 out/ranking-raw.mp4 "${browser[@]}" --concurrency=4 --log=error

date=$(python3 -c "import json;print(json.load(open('src/data.json'))['date'])")
n=$(python3 -c "import json;print(len(json.load(open('src/data.json'))['items']))")
out="out/kadosoba-${SERIES:-all}-top${n}-${date}.mp4"
ffmpeg -y -loglevel error -i out/ranking-raw.mp4 -c:v libx264 -crf 20 -preset slow -pix_fmt yuv420p \
  -af loudnorm=I=-14:TP=-1.5 -ar 48000 -c:a aac -b:a 192k -movflags +faststart "$out"
echo "できた: $(pwd)/$out"
