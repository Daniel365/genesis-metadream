"""工具注册表：对齐 NestJS apps/api/src/agentic/tools.registry.ts。

服务端持有 tools 定义（不给前端传可执行代码）。新增工具 = 在此加一条 + TS 侧同步。
confirmRequired 覆盖 collect / generateDraft / produceVideo（消耗额度）。
"""
from __future__ import annotations

from typing import Any

# 轻量 JSON Schema 子集：type / enum / required / properties / items / minItems / maxItems / min / max
JsonSchema = dict[str, Any]

S = lambda desc: {"type": "string", "description": desc}
ARRAY_STRING = lambda desc, min_items=0: {"type": "array", "items": S(""), "description": desc, "minItems": min_items}

PLATFORM_KEYS = ["douyin", "xiaohongshu", "wechat", "x", "youtube", "other", "saved"]
DAYS = {
    "type": "string",
    "enum": ["近 24 小时", "近 7 天", "近 30 天", "全部"],
    "description": "时间范围。中文别名：「最近/近期」→近 7 天，「今天」→近 24 小时；模型只输出枚举值。",
}
ANGLE = {
    "type": "string",
    "enum": ["低粉爆款", "上升热点", "今日热搜", "全部"],
    "description": "选题角度，用户说「低粉爆款」直接输出该值。",
}
SORT = {"type": "string", "enum": ["heat", "ratio", "new"], "description": "排序：热度/爆款比/最新。"}
MODE = {"type": "string", "enum": ["rewrite", "original", "continuation"], "description": "成稿模式。"}
RATIO = {"type": "string", "enum": ["9:16", "16:9"], "description": "成片画幅，默认 9:16。"}


class ToolDefinition(dict):
    """字典即定义：{name, description, parameters, confirmRequired, compensation?}。"""

    @property
    def name(self) -> str:
        return self["name"]

    def openai_shape(self) -> dict[str, Any]:
        return {
            "type": "function",
            "function": {
                "name": self["name"],
                "description": self["description"],
                "parameters": self["parameters"],
            },
        }


TOOL_REGISTRY: list[ToolDefinition] = [
    ToolDefinition(name="navigate", description="页面跳转。path 为应用内路由，如 /sources、/writing。",
        parameters={"type": "object", "required": ["path"], "properties": {"path": S("目标路由，如 /sources。")}},
        confirmRequired=False, compensation={"type": "navigate", "params": {"path": "/"}}),
    ToolDefinition(name="setFilter", description="设置选题筛选（场景1核心）。平台 key：douyin/xiaohongshu/wechat/x/youtube/other/saved；抖音=douyin、小红书=xiaohongshu、X/推特=x。「最近」→近 7 天。",
        parameters={"type": "object", "required": ["platforms"], "properties": {
            "platforms": {"type": "array", "items": {"type": "string", "enum": PLATFORM_KEYS}, "minItems": 1, "description": "平台 key 列表。"},
            "keyword": S("搜索关键词，如 codex。"), "days": DAYS, "angle": ANGLE, "sort": SORT}},
        confirmRequired=False, compensation={"type": "setFilter", "params": {"platforms": [], "days": "全部", "angle": "全部", "sort": "heat"}}),
    ToolDefinition(name="searchTopics", description="搜索/列出话题候选。可复用 POST /workspaces/:id/sources/topics + GET /sources。",
        parameters={"type": "object", "required": ["keyword"], "properties": {
            "keyword": S("搜索关键词。"), "days": DAYS,
            "platforms": {"type": "array", "items": {"type": "string", "enum": PLATFORM_KEYS}},
            "limit": {"type": "integer", "description": "候选条数，1~20，默认 5。", "minimum": 1, "maximum": 20}}},
        confirmRequired=False),
    ToolDefinition(name="selectTopic", description="选中一个话题（sourceId 来自 searchTopics 回填）。",
        parameters={"type": "object", "required": ["sourceId"], "properties": {"sourceId": S("候选话题 id。"), "reason": S("选择理由。")}},
        confirmRequired=False),
    ToolDefinition(name="collect", description="按规则采集热点（消耗积分，必须二次确认）。",
        parameters={"type": "object", "properties": {
            "keywords": S("采集关键词，多个用逗号分隔。"),
            "limit": {"type": "integer", "description": "采集条数，1~100。", "minimum": 1, "maximum": 100}}},
        confirmRequired=True),
    ToolDefinition(name="saveSource", description="保存/收藏一条素材。",
        parameters={"type": "object", "required": ["sourceId"], "properties": {"sourceId": S("素材 id。")}}, confirmRequired=False),
    ToolDefinition(name="generateDraft", description="成稿（场景2核心，写操作/额度，必须二次确认）。习惯未知时先 clarify。",
        parameters={"type": "object", "required": ["mode"], "properties": {
            "topicId": S("话题 id。"), "title": S("指定标题。"), "mode": MODE,
            "goals": {"type": "array", "items": S("")}, "styleProfileId": S("用户风格档案 id。")}},
        confirmRequired=True, compensation={"type": "saveDraft", "params": {"contentId": "", "body": ""}}),
    ToolDefinition(name="saveDraft", description="保存稿件修订。",
        parameters={"type": "object", "required": ["contentId", "body"], "properties": {"contentId": S("稿件 id。"), "body": S("修订后的正文。")}},
        confirmRequired=False),
    ToolDefinition(name="newDraft", description="新建草稿。", parameters={"type": "object", "properties": {}}, confirmRequired=False),
    ToolDefinition(name="importMaterials", description="打开/执行素材导入。",
        parameters={"type": "object", "properties": {"urls": ARRAY_STRING("要导入的 URL 列表。")}}, confirmRequired=False),
    ToolDefinition(name="refresh", description="刷新当前页面数据。", parameters={"type": "object", "properties": {}}, confirmRequired=False),
    ToolDefinition(name="toggleTheme", description="切换明暗主题。", parameters={"type": "object", "properties": {}}, confirmRequired=False),
    ToolDefinition(name="copyUrl", description="复制当前页面链接。", parameters={"type": "object", "properties": {}}, confirmRequired=False),
    ToolDefinition(name="voiceStart", description="开启语音输入。", parameters={"type": "object", "properties": {
        "lang": S("识别语言，默认 zh-CN。"), "continuous": {"type": "boolean", "description": "是否连续识别。"}}}, confirmRequired=False),
    ToolDefinition(name="voiceStop", description="停止语音输入。", parameters={"type": "object", "properties": {}}, confirmRequired=False),
    ToolDefinition(name="clarify", description="缺参数/不懂习惯时向用户提问，渲染选项卡片，用户选择作 tool_result 回填。不要用文本提问。",
        parameters={"type": "object", "required": ["question", "options"], "properties": {
            "question": S("要澄清的问题，中文。"),
            "options": {"type": "array", "minItems": 2, "maxItems": 4, "description": "2~4 个选项卡片。", "items": {
                "type": "object", "required": ["id", "label"], "properties": {
                    "id": S("选项 id。"), "label": S("选项标题。"), "description": S("后果说明。")}}},
            "context": S("补充上下文。")}}, confirmRequired=False),
    ToolDefinition(name="produceVideo", description="成片（消耗额度，必须二次确认）。topicId/contentId 来自前序真实回填；script 支持 {{generateDraft.body}} 引用。",
        parameters={"type": "object", "required": ["script"], "properties": {
            "topicId": S("话题 id。"), "contentId": S("稿件 id。"), "script": S("成片脚本。"), "title": S("标题。"),
            "mode": {"type": "string", "enum": ["auto", "draft", "script"]}, "ratio": RATIO,
            "voice": S("配音音色。"), "source_id": S("素材来源 id。")}},
        confirmRequired=True, compensation={"type": "cancelProduction", "params": {"jobId": "{{produceVideo.jobId}}"}}),
    ToolDefinition(name="cancelProduction", description="produceVideo 的 Saga 补偿：按 jobId 取消 production job。内部动作。",
        parameters={"type": "object", "required": ["jobId"], "properties": {"jobId": S("要取消的 job id。")}}, confirmRequired=False),
    ToolDefinition(name="notify", description="纯进度/结论播报，不改变状态。", parameters={"type": "object", "properties": {"message": S("播报内容。")}}, confirmRequired=False),
    # Python 侧新增：SAG2 检索作为一等工具（见 docs/RESEARCH_SAG2_RAG.md）
    ToolDefinition(name="sag2_multi_hop_search", description="零向量多跳检索：从用户习惯/历史成稿/热点语料里检索证据链。适合高频更新语料+多跳，query 用专有名词/话题标签串联。",
        parameters={"type": "object", "required": ["query"], "properties": {
            "query": S("检索问题，尽量含专有名词/话题标签。"),
            "top_k": {"type": "integer", "description": "每段返回证据数，1~20，默认 5。", "minimum": 1, "maximum": 20},
            "max_hops": {"type": "integer", "description": "最大词法扩展跳数，0~3，默认 2。", "minimum": 0, "maximum": 3}}},
        confirmRequired=False),
]

TOOL_NAMES = [t.name for t in TOOL_REGISTRY]
TOOL_MAP = {t.name: t for t in TOOL_REGISTRY}


def get_tool(name: str) -> ToolDefinition | None:
    return TOOL_MAP.get(name)


def openai_tools() -> list[dict[str, Any]]:
    return [t.openai_shape() for t in TOOL_REGISTRY]


class ToolValidationError(ValueError):
    def __init__(self, tool_name: str, message: str):
        super().__init__(f"{tool_name}: {message}")
        self.tool_name = tool_name


def _type_of(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "array"
    if isinstance(value, dict):
        return "object"
    return type(value).__name__


def validate_params(schema: JsonSchema, value: Any, path: str = "$") -> str | None:
    """按最小 JSON Schema 子集校验，返回中文错误；成功返回 None。"""
    if not schema:
        return None
    if "enum" in schema and value not in schema["enum"]:
        return f"{path} 必须是以下值之一：{' / '.join(map(str, schema['enum']))}"
    expected = schema.get("type")
    if expected:
        actual = _type_of(value)
        ok = actual == expected
        if expected == "integer" and actual == "integer":
            ok = True
        elif expected == "number" and actual in ("integer", "number"):
            ok = True
        if not ok:
            return f"{path} 应为 {expected}，实际为 {actual}"
    if expected == "object" and isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                return f"{path}.{key} 为必填"
        for key, child in schema.get("properties", {}).items():
            if key in value:
                err = validate_params(child, value[key], f"{path}.{key}")
                if err:
                    return err
    if expected == "array" and isinstance(value, list):
        if "minItems" in schema and len(value) < schema["minItems"]:
            return f"{path} 至少需要 {schema['minItems']} 项"
        if "maxItems" in schema and len(value) > schema["maxItems"]:
            return f"{path} 最多 {schema['maxItems']} 项"
        if "items" in schema:
            for i, item in enumerate(value):
                err = validate_params(schema["items"], item, f"{path}[{i}]")
                if err:
                    return err
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            return f"{path} 不能小于 {schema['minimum']}"
        if "maximum" in schema and value > schema["maximum"]:
            return f"{path} 不能大于 {schema['maximum']}"
    return None


def parse_tool_arguments(name: str, raw: str) -> dict[str, Any]:
    """校验并归一化模型 tool_call 的 arguments 字符串。"""
    import json

    tool = get_tool(name)
    if not tool:
        raise ToolValidationError(name, "未注册的工具名（服务端白名单拒绝）")
    try:
        parsed = json.loads(raw or "{}")
    except json.JSONDecodeError:
        raise ToolValidationError(name, "arguments 不是合法 JSON")
    if not isinstance(parsed, dict):
        raise ToolValidationError(name, "arguments 必须是 JSON 对象")
    err = validate_params(tool["parameters"], parsed)
    if err:
        raise ToolValidationError(name, err)
    return parsed
