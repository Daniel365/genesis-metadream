#!/usr/bin/env bash
# 装 faster-whisper 的隔离环境（apps/api/.venv-asr）。
#
# 为什么需要：系统自带的 python3 通常没装 faster-whisper，
# 而转写脚本必须用它。装到独立 venv 里，不动系统 Python。
#
# 用法：bash apps/api/scripts/setup-asr.sh
# 装完后后端会自动优先用这个环境（见 src/common/python-runtime.ts）。
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
API_DIR="$(dirname "$HERE")"
VENV="$API_DIR/.venv-asr"

# PyAV 15+ 移除了 metadata_errors 参数，faster-whisper 1.2.1 还在传它。
# 我们的脚本已经改成用 ffmpeg 直接喂 numpy 数组、绕开 PyAV，
# 所以这里不必锁 av 版本；但保留说明，免得有人改回文件路径时踩坑。
echo "==> 创建虚拟环境 $VENV"
command -v uv >/dev/null 2>&1 || { echo "需要 uv（https://docs.astral.sh/uv/），或用 python3 -m venv"; exit 1; }
uv venv "$VENV" --python 3.12

echo "==> 安装 faster-whisper + imageio-ffmpeg"
uv pip install --python "$VENV/bin/python" faster-whisper imageio-ffmpeg

echo "==> 自检"
HF_ENDPOINT="${HF_ENDPOINT:-https://hf-mirror.com}" "$VENV/bin/python" - <<'PY'
import faster_whisper, imageio_ffmpeg
print("faster_whisper", faster_whisper.__version__)
print("ffmpeg", imageio_ffmpeg.get_ffmpeg_exe())
# 真正加载一次模型：首次会下 ~480MB，之后走缓存
from faster_whisper import WhisperModel
WhisperModel("small", device="cpu", compute_type="int8")
print("模型加载 OK")
PY

echo
echo "完成。首次运行需要下载模型（约 480MB），已默认走 hf-mirror 镜像。"
