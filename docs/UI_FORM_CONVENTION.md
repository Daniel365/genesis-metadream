# 表单约定：新增 / 编辑一律走右侧抽屉

## 规定

**站内所有「新增 / 编辑」表单、所有右侧面板，一律用右侧抽屉（`ui/SideDrawer.vue`）打开，不在页面内联展开，也不要自己写 `fixed inset-y-0 right-0` 外壳。**

理由：内联表单会把列表挤走、把上下文顶出屏幕，而且保存失败后用户看不到列表里对应那条。
抽屉保留列表在背后可见，关掉即回到原位。

`ui/Sheet.vue` 已降级为转发旧名的兼容壳（`wide` → `size="md"`），新代码不要再用。

## 组件参数（对齐 Element Plus `el-drawer` + shadcn `Sheet`）

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `v-model` | `boolean` | — | 开关 |
| `title` / `description` | `string` | — | 头部标题与副标题（也可用 `#title` / `#description` 插槽） |
| `size` | `xs`\|`sm`\|`md`\|`lg`\|`xl`\|`full` | `sm` | 360 / 420 / 560 / 720 / 920 / 满屏 |
| `width` | `number`\|`string` | — | 显式宽度，优先级高于 `size` |
| `resizable` | `boolean` | `true` | 左边缘可拖拽调宽，双击复位 |
| `storage-key` | `string` | — | 记住用户拖出来的宽度（`localStorage`） |
| `min-width` / `max-width` | `number` | `320` / `1200` | 拖拽夹取范围，且不超过窗口宽 - 48 |
| `with-header` | `boolean` | `true` | 关掉则完全自绘头部 |
| `closable` | `boolean` | `true` | 右上角关闭按钮 |
| `modal` / `modal-class` | | `true` | 遮罩层 |
| `close-on-click-modal` | `boolean` | `true` | 点遮罩关闭 |
| `close-on-press-escape` | `boolean` | `true` | Esc 关闭，嵌套时只关最上层 |
| `lock-scroll` | `boolean` | `true` | 打开时锁 body 滚动（多抽屉按计数解锁） |
| `destroy-on-close` | `boolean` | `false` | 关闭即销毁内容；默认只隐藏，保留表单输入 |
| `loading` | `boolean` | `false` | 内容区盖一层半透明 loading，交互一并禁用 |
| `padded` / `body-class` | | `true` | 内容区内边距与附加类 |
| `footer-align` | `start`\|`center`\|`end`\|`between` | `end` | 底部按钮对齐 |
| `z-index` | `number` | `121` | 遮罩用 `z-index`，面板用 `z-index + 1` |

插槽：`default`（内容）、`header`（整块替换头部）、`icon`、`title`、`description`、`header-extra`（头部右侧附加控件）、`footer`、`footer-left`。

事件：`update:modelValue`、`open`、`close`、`click-modal`、`resize`、`resize-end`。

暴露方法：`open()`、`close()`、`resetWidth()`、`getWidth()`、`bodyEl()`、`panelEl()`。

`class` 会透传到 `<aside>` 本体（旧 `Sheet` 是双根节点，透传无效）。

## 用哪个宽度

| `size` | 宽度 | 适合 |
|---|---|---|
| `sm`（不传） | 420px | 字段少（≤6 个），单列 |
| `md` | 560px | 字段多、要并排两列、或带说明块 |
| `lg` | 720px | 列表 / 浏览型面板（插件中心、技能市场） |

浏览型抽屉建议同时给 `storage-key`，用户拖宽一次后下次照旧。

## 标准结构

```vue
<SideDrawer
  v-model="open"
  size="md"
  :loading="saving"
  :title="editing ? '编辑音色' : '新增音色'"
  :description="editing ? `正在修改：${editing.label}` : '一句话说明这个表单要填什么'"
>
  <div class="grid gap-4">
    <!-- 字段区：成对字段用 sm:grid-cols-2，需要通栏的用 sm:col-span-2 -->
    <Label label="名称"><Input v-model="form.name" /></Label>
  </div>

  <template #footer>
    <Button variant="ghost" :disabled="saving" @click="open = false">取消</Button>
    <Button variant="primary" :disabled="!canSubmit || saving" @click="submit">
      {{ saving ? '保存中…' : '保存' }}
    </Button>
  </template>
</SideDrawer>
```

要点：

1. **标题随模式变**：`编辑 xx` / `新增 xx`，不要写死。
2. **`description` 随模式变**：编辑时带上正在改的那条的名字，让人确认改对了。
3. **footer 固定两个按钮**，取消在左、保存在右；保存中要禁用并换文案。
4. **主操作按钮在 footer，不在正文里**。正文只放字段。
5. **字段说明放在字段下方**（`mt-1 text-[11px] leading-relaxed text-muted-foreground`），不要用 tooltip —— 移动端 hover 不了。
6. **保存成功后关抽屉 + 刷新列表**；失败时**保持抽屉打开**并显示错误，别把用户输入丢掉。
7. **不要再写一个 `<Panel>` 包表单**。抽屉自带边框和滚动区，嵌套 Panel 会出现双层边框。
8. **保存中传 `:loading="saving"`**，抽屉会盖住内容区，避免重复提交和半途改字段。
9. **`description` 很长时别塞头部**——两行说明会把标题挤扁。挂到 `#header-extra` 做一个 info 图标 + 悬浮说明（参考 `PluginCenterDrawer.vue`）。

## 触发方式

列表页顶部右上角一个 `Button variant="primary"`，文案是「新增 xx」；
列表每行一个「编辑」按钮。两者都设置同一个 `open = true` 并预填 `form`。

## 已有反例（改这里之前先看）

- `pages/voices.vue` 早期版本把新增/编辑表单内联在页面里，表单和列表挤在一起，改完后在页面下方看不到改动结果。
- `components/ModelHubPanel.vue` 的「新增模型」也是内联的，同样问题。

## 不用抽屉的例外

只有两个：

- **内联的单字段编辑**（比如列表里直接改个开关、改个默认值下拉）—— 改的是单个值不是一条记录。
- **页面本身就是详情页**（`/skills/[id]`）—— 那时表单就是页面主体。
