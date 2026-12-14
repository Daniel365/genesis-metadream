"""双鉴权：服务级 HMAC-SHA256 签名 + 用户级票据。

与 NestJS 侧逐字节对齐：
  backendSigner.ts::signBackendRequest / verifyBackendRequest
  userTicket.ts::signUserTicket / verifyUserTicket
  shen-quan-pro-agent/app/services/sign_service.py / auth_service.py

签名 payload = METHOD\\nPATH\\nTIMESTAMP\\nNONCE\\nsha256(body)
用户票据   = v1.<userUuid>.<expUnixSec>.<base64url(HMAC(secret, "v1.<uuid>.<exp>"))[:32]>
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import time
from dataclasses import dataclass

TICKET_VERSION = "v1"
SIGNATURE_LENGTH = 32


# ---------- 服务级请求签名 ----------

def compute_signature(
    secret: str, method: str, path: str, timestamp: str, nonce: str, body: bytes
) -> str:
    """拼接顺序必须与 NestJS backendSigner.ts 逐字节一致。"""
    body_sha256 = hashlib.sha256(body).hexdigest()
    payload = "\n".join([method.upper(), path, timestamp, nonce, body_sha256])
    return hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()


def sign_request(secret: str, method: str, path: str, body: bytes = b"") -> dict[str, str]:
    """签发请求头（本服务主动回调 NestJS 时用；与 TS buildSignedHeaders 同构）。"""
    timestamp = str(int(time.time()))
    nonce = secrets.token_hex(8)
    return {
        "X-Timestamp": timestamp,
        "X-Nonce": nonce,
        "X-Signature": compute_signature(secret, method, path, timestamp, nonce, body),
    }


@dataclass(frozen=True)
class VerifyResult:
    ok: bool
    reason: str = ""
    status_code: int = 401
    user_uuid: str = ""


def verify_request(
    secret: str,
    method: str,
    path: str,
    timestamp: str | None,
    nonce: str | None,
    signature: str | None,
    body: bytes = b"",
    window_seconds: int = 300,
) -> VerifyResult:
    """验签：缺头/超窗/签名不符 → 401；密钥未配 → 503（fail-closed）。"""
    if not secret:
        return VerifyResult(False, "签名密钥未配置", 503)
    if not timestamp or not nonce or not signature:
        return VerifyResult(False, "缺少签名头（X-Timestamp / X-Nonce / X-Signature）", 401)
    try:
        ts = int(timestamp)
    except ValueError:
        return VerifyResult(False, "X-Timestamp 格式非法", 401)
    if abs(int(time.time()) - ts) > window_seconds:
        return VerifyResult(False, f"请求时间戳超出窗口（±{window_seconds}s）", 401)
    expected = compute_signature(secret, method, path, timestamp, nonce, body)
    if not hmac.compare_digest(expected, signature):
        return VerifyResult(False, "签名校验失败", 401)
    return VerifyResult(True)


# ---------- 用户级票据 ----------

def sign_user_ticket(user_uuid: str, secret: str, ttl_seconds: int = 300) -> str:
    """签发用户票据（与 TS userTicket.ts::signUserTicket 同构）。"""
    if not user_uuid or not secret:
        return ""
    exp = int(time.time()) + int(ttl_seconds)
    payload = f"{TICKET_VERSION}.{user_uuid}.{exp}"
    sig = hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).digest()
    sig_b64url = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")[:SIGNATURE_LENGTH]
    return f"{payload}.{sig_b64url}"


def verify_user_ticket(
    ticket: str | None,
    secret: str,
    max_ttl_seconds: int = 300,
    clock_skew_seconds: int = 60,
) -> VerifyResult:
    """验票据：只判签名 + 有效期，不查库、不判资源归属（归属由 BFF 负责）。"""
    if not secret:
        return VerifyResult(False, "未配置用户票据密钥，已拒绝处理", 503)
    parts = (ticket or "").strip().split(".")
    if len(parts) != 4 or parts[0] != TICKET_VERSION:
        return VerifyResult(False, "票据格式非法", 401)
    _, user_uuid, exp_raw, signature = parts
    try:
        exp = int(exp_raw)
    except ValueError:
        return VerifyResult(False, "票据格式非法", 401)
    if not user_uuid or not signature:
        return VerifyResult(False, "票据格式非法", 401)
    payload = f"{TICKET_VERSION}.{user_uuid}.{exp}"
    expected = (
        base64.urlsafe_b64encode(
            hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).digest()
        )
        .decode("ascii")
        .rstrip("=")[:SIGNATURE_LENGTH]
    )
    if not hmac.compare_digest(expected.encode("utf-8"), signature.encode("utf-8")):
        return VerifyResult(False, "票据签名无效", 401)
    now = int(time.time())
    if exp <= now - clock_skew_seconds:
        return VerifyResult(False, "票据已过期", 401)
    if exp > now + max_ttl_seconds + clock_skew_seconds:
        return VerifyResult(False, "票据有效期过长", 401)
    return VerifyResult(True, user_uuid=user_uuid)
