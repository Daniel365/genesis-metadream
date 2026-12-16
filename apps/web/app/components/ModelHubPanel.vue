<script setup lang="ts">
/**
 * 模型清单：有哪些模型（内置 / 自带 Key / 本机桥接），加、删、探测、启停。
 *
 * **环节路由不在这里**。哪个环节用哪个模型属于全局路由配置，
 * 已移到「系统配置 → 模型路由」（组件见 ModelRouteMatrix.vue）。
 * 分工：这里管「有什么」，那边管「谁用谁」。
 */
import { RefreshCw, Plus, Trash2, Plug, ChevronDown } from 'lucide-vue-next';
import { useModels, MODE_LABEL, KIND_LABEL, surfaceLabelOf, type ModelMode, type ModelKind } from '~/composables/useModels';
import { cn } from '~/lib/utils';

const props = defineProps<{ workspaceId: string }>();

const {
  models, loading, saving, error,
  load, modelsOfKind, batchApply, create, update, remove, discover, probe,
} = useModels();

const formOpen = ref(false);
/** 非空表示正在编辑这个模型（存 id），此时 key 锁定不给改 */
const editing = ref('');
const discovering = ref(false);
const candidates = ref<Array<{ modelId: string; label: string; contextWindow?: number }>>([]);
const candidateHint = ref('');
const probing = ref('');
const form = reactive({
  key: '',
  label: '',
  mode: 'builtin' as ModelMode,
  kind: 'text' as ModelKind,
  provider: 'openai',
  endpoint: '',
  model_id: '',
  api_key: '',
  fallback: 'none' as 'none' | 'builtin',
});

const MODES: ModelMode[] = ['builtin', 'byok', 'bridge'];
const KINDS: ModelKind[] = ['text', 'image', 'video'];

/**
 * 某格子的下拉选项：同类别，且排除会把这个环节配死的项。
 * - 已停用的当前值仍要列出（见 modelsOfKind 注释）
 * - polish 不允许 bridge，直接不列，避免用户选了才被后端 400 打回来
 */
const resetForm = () => {
  Object.assign(form, {
    key: '', label: '', mode: 'builtin', kind: 'text', provider: 'openai',
    endpoint: '', model_id: '', api_key: '', fallback: 'none',
  });
  editing.value = '';
  candidates.value = [];
  candidateHint.value = '';
};

const openForm = () => { resetForm(); formOpen.value = true; };

/** 编辑：把现有值灌回表单。api_key 不回显（后端只给末四位），留空即保持不变 */
const openEdit = (m: any) => {
  resetForm();
  editing.value = m.id;
  Object.assign(form, {
    key: m.key,
    label: m.label,
    mode: m.mode,
    kind: m.kind,
    provider: m.provider,
    endpoint: m.endpoint,
    model_id: m.model_id,
    api_key: '',
    fallback: m.fallback ?? 'none',
  });
  formOpen.value = true;
};

/** 拉目录：codex 拿不到时后端返回空，这里如实提示手填，不假装能发现 */
const runDiscover = async () => {
  discovering.value = true;
  candidateHint.value = '';
  try {
    const res = await discover(form.mode === 'byok' ? 'byok' : 'bridge', {
      provider: form.provider,
      endpoint: form.endpoint,
      ...(form.mode === 'byok' && form.api_key ? { api_key: form.api_key } : {}),
    });
    candidates.value = res.models ?? [];
    if (res.error) candidateHint.value = res.error;
    else if (!candidates.value.length) {
      candidateHint.value = `没有发现可用模型（${form.provider} 可能不支持自动发现），请手动填写模型 id`;
    }
  } catch (e: any) {
    candidateHint.value = e?.message ?? '发现失败';
  } finally {
    discovering.value = false;
  }
};

const submit = async () => {
  if (!form.label.trim()) return;
  const common = {
    label: form.label.trim(),
    mode: form.mode,
    kind: form.kind,
    provider: form.provider.trim() || form.mode,
    endpoint: form.endpoint.trim(),
    model_id: form.model_id.trim(),
    fallback: form.fallback,
    // 留空 = 不改动已存的 key；填了才覆盖（后端会顺手删掉旧的密文）
    ...(form.api_key.trim() ? { api_key: form.api_key.trim() } : {}),
  };
  try {
    if (editing.value) {
      await update(editing.value, common);
    } else {
      await create({
        ...(props.workspaceId ? { workspace_id: props.workspaceId } : {}),
        key: form.key.trim() || `custom:${Date.now().toString(36)}`,
        ...common,
      });
    }
    const wasEditing = !!editing.value;
    const savedLabel = form.label.trim();
    formOpen.value = false;
    resetForm(); // 会清空 candidateHint，所以提示要放在它后面写
    candidateHint.value = `「${savedLabel}」已${wasEditing ? '更新' : '添加'}`;
  } catch (e: any) {
    candidateHint.value = e?.message ?? '保存失败';
  }
};

/** 启停：停用不删数据，路由会自动降级到上一级并标记 degraded */
const toggleEnabled = async (m: any) => {
  try {
    await update(m.id, { enabled: !m.enabled });
    candidateHint.value = `「${m.label}」已${m.enabled ? '停用' : '启用'}`;
  } catch (e: any) {
    candidateHint.value = e?.message ?? '操作失败';
  }
};

const runProbe = async (id: string) => {
  probing.value = id;
  try {
    const { probe: r } = await probe(id);
    candidateHint.value = `${r.ok ? '✓' : '✗'} ${r.detail}`;
  } catch (e: any) {
    candidateHint.value = e?.message ?? '探测失败';
  } finally {
    probing.value = '';
  }
};

const drop = async (id: string, label: string) => {
  if (!confirm(`删除模型「${label}」？被环节引用的模型会拒绝删除。`)) return;
  try {
    await remove(id);
    candidateHint.value = `「${label}」已删除`;
  } catch (e: any) {
    // 被环节引用时后端回 409，原因要原样给用户看，不能只说「删除失败」
    candidateHint.value = e?.message ?? '删除失败';
  }
};

/**
 * 切换桥接失败策略。默认 `none`（不静默出境）；
 * 改成 `builtin` 等于允许把内容发到云端，用 confirm 挡住误触。
 */
const toggleFallback = async (m: any) => {
  const next = m.fallback === 'builtin' ? 'none' : 'builtin';
  if (next === 'builtin' && !confirm(`开启后，「${m.label}」本机无响应时内容会发送到云端通道。确认开启？`)) return;
  try {
    await update(m.id, { fallback: next });
    candidateHint.value = `「${m.label}」已改为${next === 'builtin' ? '失败回落云端' : '失败不降级'}`;
  } catch (e: any) {
    candidateHint.value = e?.message ?? '操作失败';
  }
};

const fillAll = async (key: string) => {
  try {
    const res = await batchApply(props.workspaceId, key);
    const skipped = res?.skipped?.length ? `，跳过 ${res.skipped.map((s) => s.surface).join('/')}` : '';
    candidateHint.value = `已应用到 ${res?.applied?.length ?? 0} 个环节${skipped}`;
  } catch (e: any) {
    candidateHint.value = e?.message ?? '批量应用失败';
  }
};

onMounted(() => load(props.workspaceId));
watch(() => props.workspaceId, (id) => load(id));
</script>

<template>
  <div class="grid gap-4">
    <!-- 模型清单 -->
    <Panel title="模型清单" description="内置、自带 Key、本机桥接三种来源，同一张表管理。">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span class="text-[12px] text-muted-foreground">共 {{ models.length }} 个模型</span>
        <div class="flex gap-2">
          <Button size="sm" variant="ghost" @click="load(workspaceId)"><RefreshCw class="mr-1 size-3.5" />刷新</Button>
          <Button size="sm" variant="outline" @click="openForm"><Plus class="mr-1 size-3.5" />新增模型</Button>
        </div>
      </div>

      <ul class="divide-y divide-border">
        <li v-for="m in models" :key="m.id" class="flex flex-wrap items-center gap-2 py-2.5">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="truncate text-[13px] font-medium">{{ m.label }}</span>
              <span class="rounded-full border border-border px-1.5 py-0.5 text-[10.5px] text-muted-foreground">{{ MODE_LABEL[m.mode] }}</span>
              <span class="rounded-full border border-border px-1.5 py-0.5 text-[10.5px] text-muted-foreground">{{ KIND_LABEL[m.kind] }}</span>
              <span v-if="!m.enabled" class="rounded-full bg-red-500/10 px-1.5 py-0.5 text-[10.5px] text-red-600">已停用</span>
              <!--
                m.builtin 是「来自内置种子清单，不可删除」，和 mode==='builtin'（谁付费）不是一回事。
                对内置模型两者都为真，所以这里不能也写「内置」——会和左边的 mode 徽标重复。
              -->
              <span v-if="m.builtin" class="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10.5px] text-primary">预置</span>
            </div>
            <div class="mt-0.5 truncate text-[11px] text-muted-foreground">
              {{ m.provider }}<template v-if="m.model_id"> · {{ m.model_id }}</template>
              <template v-if="m.secret_hint"> · key ****{{ m.secret_hint }}</template>
              <template v-if="m.mode === 'bridge'"> · 失败{{ m.fallback === 'builtin' ? '回落内置' : '不降级' }}</template>
            </div>
          </div>
          <Button
            v-if="m.mode === 'bridge'"
            size="sm"
            :variant="m.fallback === 'builtin' ? 'destructive' : 'ghost'"
            :title="m.fallback === 'builtin' ? '本机失败时会把内容发到云端，点击改为不降级' : '点击允许本机失败时回落云端内置通道'"
            @click="toggleFallback(m)"
          >
            {{ m.fallback === 'builtin' ? '失败回落云端' : '失败不降级' }}
          </Button>
          <Button size="sm" variant="ghost" :disabled="probing === m.id" @click="runProbe(m.id)">
            <Plug class="mr-1 size-3.5" />{{ probing === m.id ? '探测中' : '探测' }}
          </Button>
          <Button size="sm" variant="ghost" @click="fillAll(m.key)">铺满</Button>
          <Button size="sm" variant="ghost" @click="openEdit(m)">编辑</Button>
          <Button size="sm" variant="ghost" @click="toggleEnabled(m)">{{ m.enabled ? '停用' : '启用' }}</Button>
          <Button size="sm" variant="ghost" @click="drop(m.id, m.label)"><Trash2 class="size-3.5" /></Button>
        </li>
      </ul>
      <p v-if="candidateHint" class="mt-2 rounded-[8px] bg-muted/50 px-2.5 py-1.5 text-[11.5px] text-muted-foreground">{{ candidateHint }}</p>
    </Panel>

    <!-- 新增 / 编辑：一律走右侧抽屉（见 docs/UI_FORM_CONVENTION.md） -->
    <Sheet
      v-model="formOpen"
      wide
      :title="editing ? '编辑模型' : '新增模型'"
      :description="editing ? 'Key 不可改（可能被环节引用）；API Key 留空表示保持不变。' : '选来源 → 填端点 →（桥接/BYOK 可先拉目录）→ 保存。'"
    >
      <div class="grid gap-4">
        <!-- 基本 -->
        <div class="grid gap-4 sm:grid-cols-2">
          <Label label="来源">
            <Select v-model="form.mode">
              <option v-for="m in MODES" :key="m" :value="m">{{ MODE_LABEL[m] }}</option>
            </Select>
          </Label>
          <Label label="类别">
            <Select v-model="form.kind">
              <option v-for="k in KINDS" :key="k" :value="k">{{ KIND_LABEL[k] }}</option>
            </Select>
          </Label>
          <Label label="展示名" class="sm:col-span-2">
            <Input v-model="form.label" placeholder="我的 DeepSeek" />
          </Label>
        </div>

        <div class="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
          <Label :label="form.mode === 'bridge' ? '本机 agent' : '供应商'">
            <Input v-model="form.provider" :placeholder="form.mode === 'bridge' ? 'codex / opencode' : 'openai / deepseek'" />
          </Label>
          <Label :label="form.mode === 'builtin' ? '端点（留空用服务端 env）' : '端点 base_url / CLI 名'">
            <Input v-model="form.endpoint" :placeholder="form.mode === 'bridge' ? 'opencode' : 'https://api.example.com/v1'" />
          </Label>
          <Label label="模型 id" class="sm:col-span-2">
            <Input v-model="form.model_id" placeholder="厂商侧的模型标识，如 deepseek-chat" />
          </Label>
        </div>

        <!-- 凭据与降级：按来源显示 -->
        <div
          v-if="form.mode === 'byok' || form.mode === 'bridge'"
          class="grid gap-4 border-t border-border pt-4"
        >
          <Label v-if="form.mode === 'byok'" label="API Key">
            <Input v-model="form.api_key" type="password" placeholder="sk-…（加密存储，只回末四位）" />
          </Label>
          <Label v-else label="桥接失败后">
            <Select v-model="form.fallback">
              <option value="none">不降级（推荐：数据不出本机）</option>
              <option value="builtin">回落内置通道（数据会发到云端）</option>
            </Select>
          </Label>

          <div class="grid gap-2">
            <Button size="sm" variant="outline" class="w-fit" :disabled="discovering" @click="runDiscover">
              <ChevronDown class="mr-1 size-3.5" />{{ discovering ? '拉取中…' : '拉取可用模型' }}
            </Button>
            <select
              v-if="candidates.length"
              class="h-8 w-full min-w-0 rounded-[8px] border border-border bg-background px-2 text-[12px]"
              @change="form.model_id = ($event.target as HTMLSelectElement).value"
            >
              <option value="">从 {{ candidates.length }} 个候选中选择</option>
              <option v-for="c in candidates" :key="c.modelId" :value="c.modelId">
                {{ c.label || c.modelId }}{{ c.contextWindow ? ` · ${Math.round(c.contextWindow / 1000)}k` : '' }}
              </option>
            </select>
          </div>
        </div>
      </div>

      <template #footer>
        <Button variant="ghost" @click="formOpen = false; resetForm()">取消</Button>
        <Button variant="primary" :disabled="!form.label.trim()" @click="submit">保存</Button>
      </template>
    </Sheet>
  </div>
</template>
