# 苍述口播剪辑 Skills（数字人成片）

来源：<https://github.com/QQTangBa/cangshu-koubo-video-skills>（Apache-2.0）

已加入系统技能库，可在「成片」环节和数字人成片流程中使用：

- `cangshu-koubo-wudongxiao`：口播无动效剪辑基座，输出 9:16 竖屏成片（剪口误/停顿、光流剪点、字幕、敏感词替换、进度栏）。
- `cangshu-koubo-motion-edit`：口播动效剪辑管线，输出 3:4 动效成片（真人段 ↔ Remotion 图形段、抠像、BGM/音效、质检）。依赖上面的基座，两者必须同目录。

## 落盘与注册

- 完整技能目录：`.claude/skills/cangshu-koubo-wudongxiao/`、`.claude/skills/cangshu-koubo-motion-edit/`（含 scripts/references/assets，共 102 个文件）。
- 项目级清单：`.claude/skills/cangshu-koubo-video-skills.json`。
- 系统技能库（SQLite `skills`）：两条 GitHub 来源记录，sha256 与远端 SKILL.md 一致，已启用并挂载到 `production`。
- API 验证：`GET /api/skills?surface=production` 可见两条；`GET /api/skills/inject-preview?surface=production` 会把两条摘要注入 system prompt。

## 使用方式

1. 在「成片」页点「技能」进入 SkillQuickPicker，两个技能默认已启用；当前成片调用不会自动执行这些技能的脚本。
2. 在 Claude Code 会话中直接调用项目级 skill（例如 `/cangshu-koubo-wudongxiao 剪一下 /path/口播.mp4`，或 `/cangshu-koubo-motion-edit 剪成 3:4 动效版`）。脚本在 macOS Apple Silicon 本机运行，需要 ffmpeg、uv、mlx-whisper；动效版另需 Node.js 18+、Xcode CLT（Vision 抠像）和 Remotion。

## 许可与环境

仓库代码/文档 Apache-2.0；Remotion 有独立商用许可，字体/音效/BGM/图库由用户自备。首次转写会从 Hugging Face 下载 mlx-community/whisper-large-v3-turbo（约 1.6GB）。
