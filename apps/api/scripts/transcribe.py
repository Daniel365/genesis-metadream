#!/usr/bin/env python3
"""本地真转写：视频直链/本地文件 → faster-whisper 中文口播全文。

用法：
  python3 transcribe.py --url <playable-url> --out <text-file> [--model small] [--max-seconds 600]
  python3 transcribe.py --file <local-media>  --out <text-file>

stdout 只打印一行 JSON 摘要：{"ok":bool,"chars":int,"duration":float,"segments":int,"error":str}
全文写入 --out 指定文件（UTF-8），由调用方读取后存入 sources.fulltext。

依赖：faster-whisper 1.2.x、imageio-ffmpeg（提供 ffmpeg 二进制）、模型缓存 Systran/faster-whisper-<model>。
DNS/网络失败或模型缺失时返回 ok=false 并在 error 里给出原因，调用方据此降级。
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile


def ffmpeg_bin():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"


def extract_audio(source, wav_path, max_seconds, is_url, referer):
    ff = ffmpeg_bin()
    cmd = [ff, "-hide_banner", "-loglevel", "error", "-y"]
    if is_url:
        # 平台 CDN 对 localhost Referer 返回 403，必须伪装来源站
        cmd += [
            "-user_agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        ]
        if referer:
            cmd += ["-headers", "Referer: " + referer + "\r\n"]
    cmd += ["-i", source]
    if max_seconds and max_seconds > 0:
        cmd += ["-t", str(max_seconds)]
    cmd += ["-vn", "-ac", "1", "-ar", "16000", "-f", "wav", wav_path]
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=1800)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg 抽取音频失败: " + r.stderr.decode("utf-8", "ignore")[-300:])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="")
    ap.add_argument("--file", default="")
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default=os.environ.get("TRANSCRIBE_MODEL", "small"))
    ap.add_argument("--max-seconds", type=int, default=1800)
    ap.add_argument("--referer", default="")
    args = ap.parse_args()

    summary = {"ok": False, "chars": 0, "duration": 0, "segments": 0, "error": ""}
    source = args.url or args.file
    is_url = bool(args.url)
    if not source:
        summary["error"] = "缺少 --url 或 --file"
        print(json.dumps(summary, ensure_ascii=False))
        return 1

    tmpdir = tempfile.mkdtemp(prefix="md-asr-")
    wav = os.path.join(tmpdir, "audio.wav")
    try:
        extract_audio(source, wav, args.max_seconds, is_url, args.referer)
        from faster_whisper import WhisperModel
        model = WhisperModel(args.model, device="cpu", compute_type="int8")
        segments, info = model.transcribe(
            wav,
            language="zh",
            beam_size=5,
            vad_filter=True,
            initial_prompt="以下是一段中文口播视频，内容涉及AI工具、自媒体创作与实操教程。",
        )
        lines = []
        for seg in segments:
            text = (seg.text or "").strip()
            if text:
                lines.append(text)
        fulltext = "\n".join(lines)
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(fulltext)
        summary.update({
            "ok": True,
            "chars": len(fulltext),
            "duration": round(float(info.duration or 0), 1),
            "segments": len(lines),
        })
        print(json.dumps(summary, ensure_ascii=False))
        return 0
    except Exception as exc:  # noqa: BLE001
        summary["error"] = f"{type(exc).__name__}: {exc}"[:600]
        print(json.dumps(summary, ensure_ascii=False))
        return 2
    finally:
        try:
            for name in os.listdir(tmpdir):
                os.remove(os.path.join(tmpdir, name))
            os.rmdir(tmpdir)
        except OSError:
            pass


if __name__ == "__main__":
    sys.exit(main())
