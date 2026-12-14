#!/usr/bin/env python3
"""常驻流式 ASR worker（Vosk small-cn）—— 给「边说边出字」提供毫秒级增量字幕。

参考 Trae 的实现（ai-modules-chat：getUserMedia → PCM 16k mono → WebSocket → 流式 ASR 实时
返回整段 currentText，松手发末帧结束）。本项目保持本地/离线：音频不离开本机，
前端 Web Audio 抽 PCM 16k → POST /api/ai/transcribe/stream → 本 worker 做 Vosk 增量识别。
定稿仍走 faster-whisper（更准、带标点），见 transcribe_worker.py。

协议（stdin/stdout 均为逐行 JSON）：
  请求: {"id": 1, "op": "start", "sessionId": "s1"}
        {"id": 2, "op": "chunk", "sessionId": "s1", "pcm": "<base64 int16le 16k mono>"}
        {"id": 3, "op": "end",   "sessionId": "s1"}
        {"id": 4, "op": "cancel","sessionId": "s1"}
  响应: {"id": 1, "op": "start", "ok": true, "partial": ""}
        {"id": 2, "op": "chunk", "ok": true, "partial": "设置 建议"}
        {"id": 3, "op": "end",   "ok": true, "text": "个 设置 建议 跟着 过 一遍"}
        {"id": 4, "op": "cancel","ok": true}

模型路径：环境变量 STREAM_VOSK_MODEL；否则依次尝试仓库内 apps/api/data/vosk-model-small-cn-0.22
与本机已缓存路径。找不到模型时所有请求返回 ok=false + error，前端回退到累积式重转。
"""
import base64
import json
import os
import sys
import time

# ctranslate2 / vosk 底层可能往 fd1 打日志：先把 fd1 重定向到 stderr，响应时再临时恢复。
_saved_stdout = None
try:
    _saved_stdout = os.dup(1)
    os.dup2(2, 1)
except OSError:
    _saved_stdout = None


def write_json(obj):
    global _saved_stdout
    line = json.dumps(obj, ensure_ascii=False) + "\n"
    if _saved_stdout is not None:
        try:
            os.write(_saved_stdout, line.encode("utf-8"))
            return
        except OSError:
            pass
    sys.stdout.write(line)
    sys.stdout.flush()


def find_model_dir():
    env = os.environ.get("STREAM_VOSK_MODEL") or os.environ.get("VOSK_MODEL") or ""
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        env,
        os.path.join(here, "..", "data", "vosk-model-small-cn-0.22"),
        os.path.expanduser("~/Documents/deepseek-harness/default-workspace/xiaomi-speaker/models/vosk-model-small-cn-0.22"),
    ]
    for c in candidates:
        if c and os.path.isdir(c) and os.path.isdir(os.path.join(c, "am")):
            return os.path.abspath(c)
    return ""


MODEL = None
MODEL_ERROR = ""
try:
    _model_dir = find_model_dir()
    if _model_dir:
        from vosk import Model, KaldiRecognizer, SetLogLevel  # noqa: E402
        SetLogLevel(-1)
        MODEL = Model(_model_dir)
    else:
        KaldiRecognizer = None
        MODEL_ERROR = "未找到 Vosk 中文模型（可设 STREAM_VOSK_MODEL 指向模型目录）"
except Exception as exc:  # noqa: BLE001
    KaldiRecognizer = None
    MODEL = None
    MODEL_ERROR = f"Vosk 初始化失败: {type(exc).__name__}: {exc}"

# sessionId -> {"rec": KaldiRecognizer, "committed": str, "bytes": int, "touched": float}
SESSIONS = {}

MAX_SESSION_BYTES = 16 * 1024 * 1024  # 16k mono s16le ≈ 8 分钟
SESSION_TTL_SEC = 300


def clean_text(s):
    return str(s or "").strip()


def gc_sessions(now):
    stale = [k for k, v in SESSIONS.items() if now - v["touched"] > SESSION_TTL_SEC]
    for k in stale:
        SESSIONS.pop(k, None)


def handle(req):
    rid = req.get("id", -1)
    op = str(req.get("op") or "")
    sid = str(req.get("sessionId") or "")
    if op not in ("start", "chunk", "end", "cancel"):
        return {"id": rid, "op": op, "ok": False, "error": "unknown op"}
    if not sid:
        return {"id": rid, "op": op, "ok": False, "error": "sessionId missing"}

    now = time.time()
    gc_sessions(now)

    if op == "start":
        if MODEL is None or KaldiRecognizer is None:
            return {"id": rid, "op": op, "ok": False, "error": MODEL_ERROR or "Vosk 不可用"}
        try:
            rec = KaldiRecognizer(MODEL, 16000)
            rec.SetWords(False)
        except Exception as exc:  # noqa: BLE001
            return {"id": rid, "op": op, "ok": False, "error": f"{type(exc).__name__}: {exc}"}
        SESSIONS[sid] = {"rec": rec, "committed": "", "bytes": 0, "touched": now}
        return {"id": rid, "op": op, "ok": True, "partial": ""}

    sess = SESSIONS.get(sid)
    if sess is None:
        return {"id": rid, "op": op, "ok": False, "error": "session not found"}

    if op == "cancel":
        SESSIONS.pop(sid, None)
        return {"id": rid, "op": op, "ok": True, "partial": ""}

    if op == "chunk":
        try:
            raw = base64.b64decode(str(req.get("pcm") or ""))
        except Exception:  # noqa: BLE001
            return {"id": rid, "op": op, "ok": False, "error": "bad pcm base64"}
        sess["touched"] = now
        if not raw:
            return {"id": rid, "op": op, "ok": True, "partial": clean_text(sess["committed"])}
        if sess["bytes"] + len(raw) > MAX_SESSION_BYTES:
            return {"id": rid, "op": op, "ok": False, "error": "录音过长，请分段说"}
        sess["bytes"] += len(raw)
        # 16k s16le 单声道：2 字节 = 1 帧。奇数长度补零，避免 Vosk 断言。
        if len(raw) % 2:
            raw = raw + b"\x00"
        rec = sess["rec"]
        try:
            if rec.AcceptWaveform(raw):
                seg = clean_text((json.loads(rec.Result()) or {}).get("text", ""))
                if seg:
                    sess["committed"] = (sess["committed"] + " " + seg).strip()
                partial = sess["committed"]
            else:
                part = clean_text((json.loads(rec.PartialResult()) or {}).get("partial", ""))
                partial = (sess["committed"] + " " + part).strip() if part else sess["committed"]
        except Exception as exc:  # noqa: BLE001
            return {"id": rid, "op": op, "ok": False, "error": f"{type(exc).__name__}: {exc}"}
        return {"id": rid, "op": op, "ok": True, "partial": partial}

    if op == "end":
        sess = SESSIONS.pop(sid, None)
        try:
            tail = clean_text((json.loads(sess["rec"].FinalResult()) or {}).get("text", ""))
        except Exception:  # noqa: BLE001
            tail = ""
        text = (sess["committed"] + (" " + tail if tail else "")).strip()
        return {"id": rid, "op": op, "ok": True, "text": text, "partial": text}

    return {"id": rid, "op": op, "ok": False, "error": "unknown op"}


def main():
    if MODEL is not None:
        print("[stream-worker] vosk model ready", file=sys.stderr, flush=True)
    else:
        print(f"[stream-worker] vosk unavailable: {MODEL_ERROR}", file=sys.stderr, flush=True)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:  # noqa: BLE001
            write_json({"id": -1, "op": "", "ok": False, "error": "invalid json"})
            continue
        try:
            resp = handle(req)
        except Exception as exc:  # noqa: BLE001
            resp = {"id": req.get("id", -1), "op": req.get("op", ""), "ok": False, "error": f"{type(exc).__name__}: {exc}"}
        write_json(resp)


if __name__ == "__main__":
    main()
