"""OpenAI-compatible LLM 客户端（httpx AsyncClient）。

对齐 docs/RESEARCH_TOOL_CALLING.md §4.1 协议层：
- tools 数组注入；响应兼容 Chat Completions `choices[0].message.tool_calls[]`
  与 Responses `output[].function_call`，内部统一成 ModelToolCall。
- 流式（SSE）按 delta.index 累积 tool_calls，finish_reason 后再 json.loads。
- 所有错误以文本/结构化返回，不裸抛穿到模型上下文外。
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, AsyncIterator

import httpx

from ..config import Settings, get_settings


@dataclass
class ModelToolCall:
    id: str
    name: str
    arguments: dict[str, Any]
    raw_arguments: str = ""

    def to_message(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "type": "function",
            "function": {
                "name": self.name,
                "arguments": json.dumps(self.arguments, ensure_ascii=False),
            },
        }


@dataclass
class ModelResponse:
    content: str = ""
    tool_calls: list[ModelToolCall] = field(default_factory=list)
    finish_reason: str = "stop"
    raw: dict[str, Any] = field(default_factory=dict)

    @property
    def has_tool_calls(self) -> bool:
        return bool(self.tool_calls)


class LlmError(RuntimeError):
    pass


class OpenAiCompatibleClient:
    def __init__(self, settings: Settings | None = None, client: httpx.AsyncClient | None = None):
        self.settings = settings or get_settings()
        self._client = client

    def _endpoint(self) -> str:
        base = self.settings.model_base_url.rstrip("/")
        return f"{base}/chat/completions"

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self.settings.model_api_key}",
        }

    @staticmethod
    def _parse_calls(message: dict[str, Any]) -> list[ModelToolCall]:
        calls: list[ModelToolCall] = []
        for c in message.get("tool_calls") or []:
            fn = c.get("function") or {}
            raw = fn.get("arguments") if isinstance(fn.get("arguments"), str) else json.dumps(fn.get("arguments") or {}, ensure_ascii=False)
            try:
                args = json.loads(raw or "{}")
                if not isinstance(args, dict):
                    args = {}
            except json.JSONDecodeError:
                args = {}
            calls.append(ModelToolCall(
                id=str(c.get("id") or ""), name=str(fn.get("name") or ""),
                arguments=args, raw_arguments=raw or "{}",
            ))
        return calls

    def _parse_response(self, data: dict[str, Any]) -> ModelResponse:
        # Chat Completions 形态
        choices = data.get("choices") or []
        if choices:
            msg = choices[0].get("message") or {}
            return ModelResponse(
                content=msg.get("content") or "",
                tool_calls=self._parse_calls(msg),
                finish_reason=choices[0].get("finish_reason") or "stop",
                raw=data,
            )
        # Responses 形态：output[].function_call
        calls: list[ModelToolCall] = []
        content_parts: list[str] = []
        for item in data.get("output") or []:
            fc = item.get("function_call")
            if fc:
                raw = fc.get("arguments") or "{}"
                try:
                    args = json.loads(raw)
                except json.JSONDecodeError:
                    args = {}
                calls.append(ModelToolCall(
                    id=str(item.get("call_id") or item.get("id") or ""),
                    name=str(fc.get("name") or ""), arguments=args, raw_arguments=raw,
                ))
            elif item.get("type") == "message":
                for c in item.get("content") or []:
                    if c.get("type") == "output_text":
                        content_parts.append(c.get("text") or "")
        return ModelResponse(content="".join(content_parts), tool_calls=calls, raw=data)

    async def chat(
        self,
        messages: list[dict[str, Any]],
        *,
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | dict[str, Any] | None = None,
        temperature: float = 0.7,
        stream: bool = False,
    ) -> ModelResponse:
        if not self.settings.model_base_url:
            raise LlmError("OPENAI_BASE_URL 未配置（无模型通道，无法推理）")
        payload: dict[str, Any] = {
            "model": self.settings.model_name,
            "messages": messages,
            "temperature": temperature,
        }
        if tools:
            payload["tools"] = tools
            payload["tool_choice"] = tool_choice or "auto"
        if stream:
            return await self._chat_stream(payload)
        try:
            if self._client is not None:
                r = await self._client.post(
                    self._endpoint(), json=payload, headers=self._headers(),
                    timeout=self.settings.model_timeout_seconds,
                )
            else:
                async with httpx.AsyncClient() as c:
                    r = await c.post(
                        self._endpoint(), json=payload, headers=self._headers(),
                        timeout=self.settings.model_timeout_seconds,
                    )
        except httpx.HTTPError as exc:
            raise LlmError(f"模型请求网络错误：{exc}") from exc
        if r.status_code >= 400:
            raise LlmError(f"模型返回 HTTP {r.status_code}：{r.text[:300]}")
        try:
            return self._parse_response(r.json())
        except json.JSONDecodeError as exc:
            raise LlmError("模型响应不是合法 JSON") from exc

    async def _chat_stream(self, payload: dict[str, Any]) -> ModelResponse:
        """SSE 累积：按 delta.index 归并 tool_calls 分片。"""
        payload["stream"] = True
        acc: dict[int, dict[str, Any]] = {}
        content_parts: list[str] = []
        finish_reason = "stop"
        try:
            async with httpx.AsyncClient() as c:
                async with c.stream("POST", self._endpoint(), json=payload, headers=self._headers(),
                                    timeout=self.settings.model_timeout_seconds) as resp:
                    if resp.status_code >= 400:
                        raise LlmError(f"模型返回 HTTP {resp.status_code}")
                    async for line in resp.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        chunk = line[5:].strip()
                        if chunk == "[DONE]":
                            break
                        try:
                            delta_data = json.loads(chunk)
                        except json.JSONDecodeError:
                            continue
                        choice = (delta_data.get("choices") or [{}])[0]
                        delta = choice.get("delta") or {}
                        if delta.get("content"):
                            content_parts.append(delta["content"])
                        for tc in delta.get("tool_calls") or []:
                            idx = int(tc.get("index") or 0)
                            slot = acc.setdefault(idx, {"id": "", "name": "", "arguments": ""})
                            if tc.get("id"):
                                slot["id"] = tc["id"]
                            fn = tc.get("function") or {}
                            if fn.get("name"):
                                slot["name"] += fn["name"]
                            if fn.get("arguments"):
                                slot["arguments"] += fn["arguments"]
                        if choice.get("finish_reason"):
                            finish_reason = choice["finish_reason"]
        except httpx.HTTPError as exc:
            raise LlmError(f"模型流式请求错误：{exc}") from exc
        calls: list[ModelToolCall] = []
        for idx in sorted(acc):
            slot = acc[idx]
            try:
                args = json.loads(slot["arguments"] or "{}")
            except json.JSONDecodeError:
                args = {}
            calls.append(ModelToolCall(
                id=slot["id"] or f"call_{idx}", name=slot["name"], arguments=args,
                raw_arguments=slot["arguments"],
            ))
        return ModelResponse(content="".join(content_parts), tool_calls=calls, finish_reason=finish_reason)


_CLIENT: OpenAiCompatibleClient | None = None


def get_llm_client() -> OpenAiCompatibleClient:
    global _CLIENT
    if _CLIENT is None:
        _CLIENT = OpenAiCompatibleClient()
    return _CLIENT
