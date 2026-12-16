# 表单约定：新增 / 编辑一律走右侧抽屉

## 规定

**站内所有「新增 / 编辑」表单从右侧抽屉（`ui/Sheet.vue`）打开，不在页面内联展开。**

理由：内联表单会把列表挤走、把上下文顶出屏幕，而且保存失败后用户看不到列表里对应那条。
抽屉保留列表在背后可见，关掉即回到原位。

## 用哪个宽度

| `wide` | 宽度 | 适合 |
|---|---|---|
| 不传 | 420px | 字段少（≤6 个），单列 |
| `wide` | 560px | 字段多、要并排两列、或带说明块 |

## 标准结构

```vue
<Sheet
  v-model="open"
  wide
  :title="editing ? '编辑音色' : '新增音色'"
  :description="editing ? `正在修改：${editing.label}` : '一句话说明这个表单要填什么'"
>
  <div class="grid gap-4">
    <!-- 字段区：成对字段用 sm:grid-cols-2，需要通栏的用 sm:col-span-2 -->
    <Label label="名称"><Input v-model="form.name" /></Label>
  </div>

  <template #footer>
    <Button variant="ghost" @click="open = false">取消</Button>
    <Button variant="primary" :disabled="!canSubmit || saving" @click="submit">
      {{ saving ? '保存中…' : '保存' }}
    </Button>
  </template>
</Sheet>
```

要点：

1. **标题随模式变**：`编辑 xx` / `新增 xx`，不要写死。
2. **`description` 随模式变**：编辑时带上正在改的那条的名字，让人确认改对了。
3. **footer 固定两个按钮**，取消在左、保存在右；保存中要禁用并换文案。
4. **主操作按钮在 footer，不在正文里**。正文只放字段。
5. **字段说明放在字段下方**（`mt-1 text-[11px] leading-relaxed text-muted-foreground`），不要用 tooltip —— 移动端 hover 不了。
6. **保存成功后关抽屉 + 刷新列表**；失败时**保持抽屉打开**并显示错误，别把用户输入丢掉。
7. **不要再写一个 `<Panel>` 包表单**。抽屉自带边框和滚动区，嵌套 Panel 会出现双层边框。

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
