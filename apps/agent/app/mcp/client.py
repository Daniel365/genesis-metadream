"""MCP 门面客户端：Python 侧一切业务写操作经此收口到 NestJS BFF。

铁律（对齐 docs/RESEARCH_SAGA_MCP.md）：
- NestJS 是唯一写业务库方；Python 不直连业务库。
- 双鉴权：HMAC-SHA256 服务签名 + 用户票据（短 TTL，服务端验签）。
- 幂等：每次写带 idempotencyKey；BFF 用 DB 唯一键去重（jobId 仅入队去重）。
- 审批：confirmRequired 动作必须先由 BFF 生成一次性 approvalId 并消费。
- 熔断/限流/审计由 BFF 收口，Python 只处理失败与重试语义。
"""
from __future__ import annotations

import json
import uuid
from dataclasses import dataclass
from typing import Any

import httpx

from ..config import Settings, get_settings
from ..security.signer import sign_request
from ..tools.registry import get_tool

WRITE_TOOL_NAMES = {"collect", "generateDraft", "produceVideo", "saveDraft", "saveSource", "newDraft"}
APPROVAL_REQUIRED = {"collect", "generateDraft", "produceVideo"}


class McpError(RuntimeError):
    def __init__(self, message: str, *, status_code: int = 0, code: str = "", retryable: bool = False):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.retryable = retryable


@dataclass(frozen=True)
class ActionResult:
    ok: bool
    data: Any = None
    error: str = ""
    step_status: str = "succeeded"
    idempotency_key: str = ""
    approval_id: str = ""


class BffMcpClient:
    """JSON-RPC 门面，服务端固定白名单，不信任模型传入的 URL/方法。"""

    def __init__(self, settings: Settings | None = None, client: httpx.AsyncClient | None = None):
        self.settings = settings or get_settings()
        self.mcp_path = self.settings.mcp_path or "/api/v1/mcp"
        self._client = client

    def _endpoint(self) -> str:
        base = self.settings.bff_base_url.rstrip("/")
        return f"{base}{self.mcp_path}"

    def _headers(self, body: bytes, user_ticket: str) -> dict[str, str]:
        # 服务签名只覆盖 HTTP body；用户票据走 Authorization 头（对齐深泉）。
        sig = sign_request(
            secret=self.settings.backend_api_key,
            method="POST",
            path=self.mcp_path,
            body=body,
        )
        return {
            "Content-Type": "application/json",
            "X-Timestamp": sig["X-Timestamp"],
            "X-Nonce": sig["X-Nonce"],
            "X-Signature": sig["X-Signature"],
            "Authorization": f"Bearer {user_ticket}",
        }

    async def _rpc(self, method: str, params: dict[str, Any], user_ticket: str) -> dict[str, Any]:
        payload = {"jsonrpc": "2.0", "id": str(uuid.uuid4()), "method": method, "params": params}
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
        headers = self._headers(body, user_ticket)
        try:
            if self._client is not None:
                resp = await self._client.post(self._endpoint(), content=body, headers=headers, timeout=20)
            else:
                async with httpx.AsyncClient() as c:
                    resp = await c.post(self._endpoint(), content=body, headers=headers, timeout=20)
        except httpx.HTTPError as exc:
            raise McpError(f"MCP 网络错误：{exc}", retryable=True) from exc
        if resp.status_code >= 500:
            raise McpError(f"MCP 服务错误 HTTP {resp.status_code}", status_code=resp.status_code, retryable=True)
        if resp.status_code == 401:
            raise McpError("MCP 鉴权失败（401），检查服务签名/用户票据", status_code=401)
        if resp.status_code == 403:
            raise McpError("MCP 权限不足（403）", status_code=403)
        try:
            data = resp.json()
        except json.JSONDecodeError as exc:
            raise McpError("MCP 响应不是合法 JSON", status_code=resp.status_code) from exc
        if data.get("error"):
            err = data["error"]
            raise McpError(
                f"MCP 错误：{err.get('message', err)}",
                code=str(err.get("code", "")),
                retryable=int(err.get("code", 0)) in (-32000, -32001),
            )
        return data.get("result") or {}

    async def request_approval(self, tool_name: str, params: dict[str, Any], user_ticket: str, *, reason: str = "") -> str:
        """confirmRequired 动作：先申请一次性 approvalId，由 BFF 展示给用户确认。"""
        result = await self._rpc("approval.create", {
            "tool": tool_name,
            "params": params,
            "reason": reason or f"即将执行 {tool_name}，请确认",
        }, user_ticket)
        approval_id = result.get("approvalId") or result.get("approval_id")
        if not approval_id:
            raise McpError("approval.create 未返回 approvalId")
        return str(approval_id)

    async def call_tool(
        self,
        tool_name: str,
        params: dict[str, Any],
        user_ticket: str,
        *,
        idempotency_key: str | None = None,
        approval_id: str | None = None,
        user_confirmed: bool = False,
    ) -> ActionResult:
        tool = get_tool(tool_name)
        if not tool:
            return ActionResult(ok=False, error=f"未注册的工具：{tool_name}", step_status="failed")
        key = idempotency_key or str(uuid.uuid4())

        if tool.get("confirmRequired") and not user_confirmed:
            if not approval_id:
                return ActionResult(
                    ok=False,
                    error=f"{tool_name} 需二次确认：先 request_approval 并把 approvalId 交给用户确认",
                    step_status="failed",
                    idempotency_key=key,
                )
            # 一次性令牌消费：BFF 校验 approvalId 未用且属于当前用户/当前参数。
            try:
                consumed = await self._rpc("approval.consume", {
                    "approvalId": approval_id,
                    "idempotencyKey": key,
                }, user_ticket)
            except McpError as exc:
                return ActionResult(ok=False, error=str(exc), step_status="failed", idempotency_key=key)
            if not consumed.get("ok", True):
                return ActionResult(
                    ok=False,
                    error=str(consumed.get("message", "审批未通过或已消费")),
                    step_status="failed",
                    idempotency_key=key,
                )

        try:
            result = await self._rpc("tools/call", {
                "name": tool_name,
                "arguments": params,
                "idempotencyKey": key,
            }, user_ticket)
        except McpError as exc:
            status = "compensated" if exc.retryable is False and tool_name in WRITE_TOOL_NAMES else "failed"
            return ActionResult(
                ok=False,
                error=str(exc),
                step_status=status if status == "compensated" else "failed",
                idempotency_key=key,
                approval_id=approval_id or "",
            )
        return ActionResult(
            ok=bool(result.get("ok", True)),
            data=result.get("data", result),
            error=str(result.get("error", "")),
            step_status="succeeded" if result.get("ok", True) else "failed",
            idempotency_key=key,
            approval_id=approval_id or "",
        )
