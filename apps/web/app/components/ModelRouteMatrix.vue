<script setup lang="ts">
/**
 * 环节 × 模型矩阵：每个创作环节用哪个模型。
 *
 * 从 ModelHubPanel 抽出来，供「系统配置 → 模型路由」使用。
 * 抽出来的原因：这是**全局路由**（workspace_id 为空时），属于系统配置；
 * 而模型清单（有哪些模型、加/删/探测）属于资源 → 模型管理。两件事分开放。
 *
 * 三件必须做对的事（改这里之前先看）：
 * 1. **继承要看得出来**。某环节没单独配时用的是全局模型，格子必须显示成浅色 + 「继承」，
 *    不能画得跟用户配过一样——否则用户以为配了其实没配。
 * 2. **降级要说清楚**。模型被停用/被跳过时 degraded=true，要写明实际用了谁。
 * 3. **润色禁桥接**。polish 要求亚秒响应，本地 CLI 冷启动 ~8s，后端硬拦，前端置灰。
 */
import { useModels, MODE_LABEL, KIND_LABEL, surfaceLabelOf, type ModelView } from '~/composables/useModels';
import { cn } from '~/lib/utils';

const props = withDefaults(defineProps<{ workspaceId?: string }>(), { workspaceId: '' });

const { models, groups, grouped, loading, saving, error, load, modelsOfKind, setRoute, batchApply } = useModels();

/**
 * 某格子的下拉选项：同类别，且排除会把这个环节配死的项。
 * - 已停用的当前值仍要列出（见 modelsOfKind 注释）
 * - polish 不允许 bridge，直接不列，避免用户选了才被后端 400 打回来
 */
const optionsFor = (cell: any) =>
  modelsOfKind(cell.kind, cell.model_key).filter((m) => !(cell.bridgeBlocked && m.mode === 'bridge'));

/** 引擎分组展示名：group_key → label（下拉按组用 optgroup 分区） */
const groupLabels = computed(() => new Map(groups.value.map((g) => [g.key, g.label])));

/** 某格子的选项按组分区：本地引擎一组一段，未分组的按「预置 / 手动添加」 */
const optionSections = (cell: any): Array<{ label: string; models: ModelView[] }> => {
  const byLabel = new Map<string, ModelView[]>();
  for (const m of optionsFor(cell)) {
    const label = m.group_key
      ? (groupLabels.value.get(m.group_key) ?? m.group_key)
      : m.builtin
        ? '预置'
        : '手动添加';
    const list = byLabel.get(label);
    if (list) list.push(m);
    else byLabel.set(label, [m]);
  }
  return [...byLabel.entries()].map(([label, list]) => ({ label, models: list }));
};

/** 「一键全用某引擎」：每个有启用模型的引擎分组取第一个可用模型 */
const fillGroups = computed(() =>
  groups.value
    .map((g) => ({ key: g.key, label: g.label, model: models.value.find((m) => m.group_key === g.key && m.enabled) }))
    .filter((g): g is { key: string; label: string; model: ModelView } => !!g.model),
);
const fillGroupKey = ref('');
watch(
  fillGroups,
  (list) => {
    if (!list.some((g) => g.key === fillGroupKey.value)) fillGroupKey.value = list[0]?.key ?? '';
  },
  { immediate: true },
);

/**
 * 模板里的 @change 不能直接抛，异常会变成未捕获。
 * 保存失败时 <select> 已经切到新值了，必须回刷一次把显示拉回库里的真实状态。
 */
const onRouteChange = async (cell: any, e: Event) => {
  try {
    await setRoute(props.workspaceId, cell.surface, cell.kind, (e.target as HTMLSelectElement).value);
  } catch {
    await load(props.workspaceId);
  }
};

/** 一键铺满：把这个引擎分组的第一个可用模型铺到所有允许它的环节（polish 会跳过 bridge） */
const fillAllGroup = async () => {
  const g = fillGroups.value.find((x) => x.key === fillGroupKey.value);
  if (!g) return;
  try {
    await batchApply(props.workspaceId, g.model.key);
  } catch {
    await load(props.workspaceId);
  }
};

onMounted(() => load(props.workspaceId));
watch(() => props.workspaceId, (id) => load(id));
</script>

<template>
  <div class="grid gap-4">
    <Panel title="环节 × 模型" description="每个创作环节用哪个模型。没单独配的会继承全局，显示为浅色「继承」。">
      <template #actions>
        <div v-if="fillGroups.length" class="flex items-center gap-2">
          <select
            v-model="fillGroupKey"
            aria-label="选择要一键铺满的引擎"
            class="h-8 rounded-[8px] border border-border bg-background px-2 text-[12px]"
          >
            <option v-for="g in fillGroups" :key="g.key" :value="g.key">{{ g.label }}</option>
          </select>
          <Button
            size="sm"
            variant="outline"
            :disabled="saving === 'batch'"
            title="把这个引擎的第一个可用模型铺到所有允许它的环节"
            @click="fillAllGroup"
          >
            一键全用
          </Button>
        </div>
      </template>

      <div v-if="loading" class="py-8 text-center text-[12px] text-muted-foreground">加载中…</div>

      <!--
        一行一个环节。多 kind 的环节（成片/封面/一稿多吃）会有两行格子，
        所以环节名要顶部对齐，不能居中——否则和第一个下拉错位。
      -->
      <div v-else class="divide-y divide-border rounded-[12px] border border-border">
        <div
          v-for="row in grouped"
          :key="row.surface"
          class="grid items-start gap-x-4 gap-y-2 px-3.5 py-3 sm:grid-cols-[132px_minmax(0,1fr)]"
          :class="row.surface === 'global' ? 'bg-muted/30' : ''"
        >
          <!-- h-8 + items-center：和多 kind 行第一格的下拉（h-8）对齐中线 -->
          <div class="flex h-8 min-w-0 items-center gap-1.5">
            <strong class="truncate text-[13px]">{{ row.label || surfaceLabelOf(row.surface) }}</strong>
            <span v-if="row.surface === 'global'" class="shrink-0 text-[10.5px] text-muted-foreground">继承根</span>
          </div>

          <div class="grid min-w-0 gap-2">
            <div
              v-for="cell in row.cells"
              :key="`${cell.surface}:${cell.kind}`"
              class="flex min-w-0 items-center gap-2"
            >
              <span class="w-10 shrink-0 text-[11px] text-muted-foreground">{{ KIND_LABEL[cell.kind] }}</span>

              <select
                :value="cell.inherited ? '' : cell.model_key"
                :disabled="saving === `${cell.surface}:${cell.kind}`"
                :class="cn(
                  'h-8 min-w-0 flex-1 rounded-[8px] border px-2 text-[12px] outline-none transition-colors',
                  'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20',
                  cell.inherited
                    ? 'border-dashed border-border bg-transparent text-muted-foreground'
                    : 'border-border bg-background',
                )"
                @change="onRouteChange(cell, $event)"
              >
                <option value="">
                  {{
                    cell.resolvedKey && cell.resolvedKey !== cell.surface
                      ? `继承自 ${surfaceLabelOf(cell.resolvedKey)}`
                      : '（未配置，走兜底）'
                  }}
                </option>
                <!-- 选项按引擎分组分区：本地引擎的模型各自一组，未分组的按 预置 / 手动添加 -->
                <optgroup v-for="grp in optionSections(cell)" :key="grp.label" :label="grp.label">
                  <option v-for="m in grp.models" :key="m.key" :value="m.key">
                    {{ m.label }} · {{ MODE_LABEL[m.mode] }}{{ m.enabled ? '' : '（已停用）' }}
                  </option>
                </optgroup>
              </select>

              <!-- 角标固定宽度区，避免每行右边缘参差不齐 -->
              <span class="flex w-[76px] shrink-0 items-center gap-1">
                <!-- 别用 bg-muted：这个配色下它是深灰底，配深色字等于看不见 -->
                <span
                  v-if="cell.inherited"
                  class="rounded-full border border-border px-1.5 py-0.5 text-[10.5px] text-muted-foreground"
                >继承</span>
                <span
                  v-if="cell.bridgeBlocked"
                  class="rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10.5px] text-amber-600"
                  title="本环节要求亚秒响应，本地 CLI 冷启动约 8 秒，故不开放本机桥接"
                >禁桥接</span>
                <span
                  v-if="cell.degraded"
                  class="rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10.5px] text-amber-600"
                  :title="cell.degradedReason"
                >已降级</span>
              </span>
            </div>

            <p
              v-if="row.cells.some((c: any) => c.degraded && c.degradedReason)"
              class="text-[11px] leading-relaxed text-amber-600"
            >
              {{ row.cells.find((c: any) => c.degradedReason)?.degradedReason }}
            </p>
          </div>
        </div>
      </div>

      <p v-if="error" class="mt-2 text-[11.5px] text-red-500">{{ error }}</p>
    </Panel>
  </div>
</template>
