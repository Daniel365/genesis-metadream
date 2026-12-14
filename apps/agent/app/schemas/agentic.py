"""Pydantic 类型：逐字段对齐 NestJS apps/api/src/agentic/schema.ts。

两端字段名必须一致，避免版本漂移；此文件是 Python 侧的契约镜像。
"""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

AgentActionType = Literal[
    "navigate", "setFilter", "collect", "searchTopics", "selectTopic",
    "generateDraft", "saveDraft", "importMaterials", "voiceStart", "voiceStop",
    "clarify", "produceVideo", "cancelProduction", "notify",
    "saveSource", "newDraft", "refresh", "toggleTheme", "copyUrl",
    "sag2_multi_hop_search",  # Python 侧新增：SAG2 检索作为一等工具
]

PlanSourceLabel = Literal["model", "rule-composite", "rule-filter", "fallback-answer"]
IntentLabel = Literal["composite_draft", "composite_video", "topic_filter", "general"]
StepStatus = Literal["pending", "running", "succeeded", "failed", "compensated", "skipped"]
PlanStatus = Literal[
    "planning", "running", "awaiting_clarify", "awaiting_confirm",
    "compensating", "completed", "failed",
]


class ClarifyOption(BaseModel):
    id: str
    label: str
    description: str | None = None


class Compensation(BaseModel):
    type: AgentActionType
    params: dict[str, Any] = Field(default_factory=dict)


class AgentAction(BaseModel):
    id: str
    type: AgentActionType
    params: dict[str, Any] = Field(default_factory=dict)
    confirmRequired: bool = False
    compensation: Compensation | None = None


class ModelToolCallFunction(BaseModel):
    name: str
    arguments: str  # JSON 字符串，不是对象


class ModelToolCall(BaseModel):
    id: str
    type: Literal["function"] = "function"
    function: ModelToolCallFunction


class ToolResultMessage(BaseModel):
    role: Literal["tool"] = "tool"
    tool_call_id: str
    content: str  # JSON 序列化 {ok, data?, error?, stepStatus?}


class StepEvent(BaseModel):
    planId: str
    stepId: str
    action: AgentActionType
    status: StepStatus
    message: str
    at: int


class AgentPlan(BaseModel):
    planId: str
    userId: str
    steps: list[AgentAction] = Field(default_factory=list)
    cursor: int = 0
    status: PlanStatus = "planning"
    history: list[StepEvent] = Field(default_factory=list)
    sourceLabel: PlanSourceLabel | None = None
    intent: IntentLabel | None = None


# ---------- API 请求/响应 ----------

class ChatRequest(BaseModel):
    messages: list[dict[str, Any]] = Field(default_factory=list)
    tools: list[dict[str, Any]] | None = None  # 不传则用服务端注册表
    tool_choice: str | dict[str, Any] | None = None
    max_rounds: int = Field(default=5, ge=1, le=20)
    temperature: float = 0.7
    stream: bool = False


class HarnessDecideRequest(BaseModel):
    """NestJS Harness 单步决策入参：Python 无状态，只出主意。"""
    planId: str
    userId: str
    view: dict[str, Any] = Field(default_factory=dict)  # ContextPacker 打包的视图
    goal: str = ""
    tools: list[dict[str, Any]] | None = None
    history: list[dict[str, Any]] = Field(default_factory=list)


class ToolCallResultItem(BaseModel):
    tool_call_id: str
    content: str | dict[str, Any] | None = None
    ok: bool | None = None
    data: Any = None
    error: str | None = None
    stepStatus: StepStatus | None = None
    choice: str | None = None
    confirmed: bool | None = None


class Envelope(BaseModel):
    """统一响应信封，对齐深泉 success/message/data/code。"""
    success: bool
    message: str = ""
    data: Any = None
    code: int = 0
