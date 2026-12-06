#!/usr/bin/env bash
# SNS の動画づくりの準備（2026-12-06〜、docs/06_sns.md）。何度流しても大丈夫（あるものは飛ばす）。
#   VOICEVOX（CORE 0.16.4・onnxruntime 1.17.3・open_jtalk 辞書 1.11・0.vvm）と numpy
#   両方の cm（カドソバ nichirin-market/cm・アイカツ aikatsu-market/cm）の Remotion とフォント
# アイカツのリポジトリが隣に無ければ取ってくる。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
AIKATSU="${AIKATSU_DIR:-$ROOT/../aikatsu-market}"
VV="${VV:-$HOME/.cache/kadosoba-vv}"
GH=https://github.com
fetch() { for i in 1 2 3; do curl -fsSL --retry 3 -o "$2" "$1" && return 0; sleep 3; done; return 1; }

[ -d "$AIKATSU/cm" ] || git clone -q https://github.com/jhori1001/aikatsu-market "$AIKATSU"

mkdir -p "$VV"
(
  cd "$VV"
  [ -d voicevox_onnxruntime-linux-x64-1.17.3 ] || { fetch "$GH/VOICEVOX/onnxruntime-builder/releases/download/voicevox_onnxruntime-1.17.3/voicevox_onnxruntime-linux-x64-1.17.3.tgz" ort.tgz && tar xzf ort.tgz; }
  [ -s 0.vvm ] || fetch "$GH/VOICEVOX/voicevox_vvm/releases/download/0.16.3/0.vvm" 0.vvm
  [ -d open_jtalk_dic_utf_8-1.11 ] || { fetch "$GH/r9y9/open_jtalk/releases/download/v1.11.1/open_jtalk_dic_utf_8-1.11.tar.gz" dic.tgz && tar xzf dic.tgz; }
  if [ ! -x venv/bin/python ]; then
    python3 -m venv venv
    fetch "$GH/VOICEVOX/voicevox_core/releases/download/0.16.4/voicevox_core-0.16.4-cp310-abi3-manylinux_2_34_x86_64.whl" voicevox_core-0.16.4-cp310-abi3-manylinux_2_34_x86_64.whl
    venv/bin/pip install -q voicevox_core-0.16.4-cp310-abi3-manylinux_2_34_x86_64.whl numpy
  fi
)

# フォント（OFL）
mkdir -p "$ROOT/cm/public/fonts" "$AIKATSU/cm/public/fonts"
for f in ofl/delagothicone/DelaGothicOne-Regular.ttf ofl/zenkakugothicnew/ZenKakuGothicNew-Black.ttf ofl/zenkakugothicnew/ZenKakuGothicNew-Bold.ttf; do
  [ -s "$ROOT/cm/public/fonts/$(basename "$f")" ] || fetch "https://raw.githubusercontent.com/google/fonts/main/$f" "$ROOT/cm/public/fonts/$(basename "$f")"
done
for w in Bold Black; do
  [ -s "$AIKATSU/cm/public/fonts/ZenMaruGothic-$w.ttf" ] || fetch "https://raw.githubusercontent.com/google/fonts/main/ofl/zenmarugothic/ZenMaruGothic-$w.ttf" "$AIKATSU/cm/public/fonts/ZenMaruGothic-$w.ttf"
done

# Remotion
for d in "$ROOT/cm" "$AIKATSU/cm"; do
  [ -d "$d/node_modules/remotion" ] || (cd "$d" && npm ci --no-audit --no-fund --silent)
done
echo "準備できた"
