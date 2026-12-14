#!/usr/bin/env python3
"""浏览器录音 → faster-whisper 中文转写（输入框/全局语音的后端 STT）。

用法：
  python3 transcribe_upload.py --file <webm|wav|mp3> [--model small]

stdout 只打印一行严格 JSON：{"ok":bool,"text":str,"error":str,"provider":"faster-whisper"}
ctranslate2 / MPS 等底层 warning 全部重定向到 stderr，绝不污染 stdout（否则 Node 侧 JSON.parse 整段失败）。
模型由 TRANSCRIBE_MODEL 环境变量覆盖，默认 small；本机已缓存 Systran/faster-whisper-small 可离线跑。
ffmpeg 用 imageio-ffmpeg 自带二进制，统一转 16kHz/mono/WAV 后喂给 faster-whisper。
"""
import argparse
import array
import json
import math
import os
import subprocess
import sys
import tempfile
import wave


def wav_rms_db(wav_path):
    """算整段音频的 RMS 电平（dBFS）。静音约 -100，正常说话约 -40~-15。"""
    try:
        with wave.open(wav_path, "rb") as w:
            raw = w.readframes(w.getnframes())
        a = array.array("h")
        a.frombytes(raw)
        if not a:
            return -100.0
        sq = sum((x / 32768.0) ** 2 for x in a) / len(a)
        rms = math.sqrt(sq)
        if rms <= 1e-8:
            return -100.0
        return 20.0 * math.log10(rms)
    except Exception:
        return -100.0


def ffmpeg_bin():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"


def to_wav(src, wav_path):
    ff = ffmpeg_bin()
    r = subprocess.run(
        [ff, "-hide_banner", "-loglevel", "error", "-y", "-i", src,
         "-vn", "-ac", "1", "-ar", "16000", "-f", "wav", wav_path],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=120,
    )
    if r.returncode != 0:
        raise RuntimeError("ffmpeg 转 WAV 失败: " + r.stderr.decode("utf-8", "ignore")[-300:])


def silence_stdout():
    """把 fd1 重定向到 fd2：底层 C++ warning 走 stderr，stdout 只留给最终 JSON。返回原 fd 供恢复。"""
    saved = None
    try:
        saved = os.dup(1)
        os.dup2(2, 1)
    except OSError:
        saved = None
    return saved


def restore_stdout(saved):
    if saved is None:
        return
    try:
        os.dup2(saved, 1)
        os.close(saved)
    except OSError:
        pass


def collect_valid_text(segments):
    """只收 no_speech_prob < 0.6 的段。

    实测：纯 440Hz 音调在关 VAD 重试时会被 whisper 强行解码成「请不吝点赞 订阅…」，
    但该段 no_speech_prob=0.848；真实中文语音 no_speech_prob≈0.01。用该阈值挡掉幻听。
    """
    parts = []
    for seg in segments:
        try:
            prob = float(getattr(seg, "no_speech_prob", 0.0) or 0.0)
        except (TypeError, ValueError):
            prob = 0.0
        if prob >= 0.6:
            continue  # 非语音 / 幻听段
        text = (getattr(seg, "text", "") or "").strip()
        if text:
            parts.append(text)
    return "".join(parts).strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", required=True)
    ap.add_argument("--model", default=os.environ.get("TRANSCRIBE_MODEL", "small"))
    args = ap.parse_args()

    result = {"ok": False, "text": "", "error": "", "provider": "faster-whisper"}
    exit_code = 0
    tmpdir = tempfile.mkdtemp(prefix="md-stt-")
    saved_stdout = silence_stdout()
    try:
        try:
            wav = os.path.join(tmpdir, "audio.wav")
            to_wav(args.file, wav)
            level = wav_rms_db(wav)

            # 真静音（<-55dB）：麦克风没抓到声音，直接给明确原因，不让 whisper 空跑。
            if level < -55.0:
                result["error"] = "没有采集到声音，请检查麦克风是否选中、音量是否打开后重试"
            else:
                from faster_whisper import WhisperModel
                model = WhisperModel(args.model, device="cpu", compute_type="int8")
                prompt = "以下是一段中文语音输入，内容可能涉及口播稿、标题、AI工具与自媒体创作。"
                segments, _ = model.transcribe(
                    wav, language="zh", beam_size=1, vad_filter=True, initial_prompt=prompt,
                )
                text = collect_valid_text(segments)

                # VAD 可能把轻声/远场整段过滤掉：有声音却空文本时，关掉 VAD 再试一次，
                # 但同样要做幻听过滤（纯音调正是在这一步被误解码成中文）。
                if not text:
                    segments, _ = model.transcribe(
                        wav, language="zh", beam_size=5, vad_filter=False, initial_prompt=prompt,
                    )
                    text = collect_valid_text(segments)

                if text:
                    result.update({"ok": True, "text": text})
                else:
                    result["error"] = "采集到了声音但没能识别成文字，请靠近麦克风、放慢语速再试一次"
        except Exception as exc:  # noqa: BLE001
            result["error"] = f"{type(exc).__name__}: {exc}"[:500]
            exit_code = 2
    finally:
        restore_stdout(saved_stdout)
        try:
            for name in os.listdir(tmpdir):
                os.remove(os.path.join(tmpdir, name))
            os.rmdir(tmpdir)
        except OSError:
            pass
    # stdout 已恢复，此处是唯一一行输出，Node 侧 JSON.parse 可直接解析。
    print(json.dumps(result, ensure_ascii=False))
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
