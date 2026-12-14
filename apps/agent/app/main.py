"""FastAPI 入口：ai-agent 无状态推理服务。

职责边界（docs/RESEARCH_SAGA_MCP.md）：
- 本服务只做推理 + tool calling 编排 + SAG2 本地检索；
- 一切业务写操作回呼 NestJS BFF 的 MCP 门面（双鉴权 / 幂等 / 审批 / 审计）；
- Saga 持久循环、断点续跑、补偿栈在 NestJS 侧（BullMQ + Redis）。
"""
from __future__ import annotations

import logging

from fastapi import FastAPI

from .api.routes import router
from .config import get_settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("ai-agent")

settings = get_settings()
errors = settings.validate()
if errors:
    # fail-closed：生产缺密钥直接拒绝启动
    raise RuntimeError("ai-agent 启动校验失败：" + "; ".join(errors))

app = FastAPI(
    title="MetaDream AI Agent",
    version="0.1.0",
    description="OpenAI-compatible tool calling + SAG2 零向量多跳检索 + MCP 门面回呼",
)
app.include_router(router, prefix=settings.api_prefix)


@app.on_event("startup")
async def on_startup() -> None:
    log.info("ai-agent 启动 env=%s prefix=%s model=%s", settings.env, settings.api_prefix, settings.model_name)
