<template>
  <div class="page-stack">
    <PageHeader :title="skill?.name ?? 'Skill 详情'" :description="skill?.description ?? '查看 Skill 的仓库来源、挂载点与注入摘要。'">
      <template #actions>
        <Button variant="default" size="sm" @click="navigateTo('/skills')">
          <ArrowLeft class="h-4 w-4" /> 返回技能管理
        </Button>
      </template>
    </PageHeader>

    <div v-if="pending" class="grid gap-3 sm:grid-cols-2">
      <SkeletonRows v-for="i in 2" :key="i" :count="4" />
    </div>
    <template v-else-if="skill">
      <div class="grid gap-3 sm:grid-cols-2">
        <Panel title="基本信息">
          <dl class="grid grid-cols-[110px_1fr] gap-y-2 text-[13px]">
            <dt class="text-muted-foreground">ID</dt>
            <dd class="break-all font-mono">{{ skill.id }}</dd>
            <dt class="text-muted-foreground">来源</dt>
            <dd>{{ sourceLabel(skill.source) }}</dd>
            <dt class="text-muted-foreground">启用</dt>
            <dd>
              <Badge :tone="skill.enabled ? 'success' : 'muted'">{{ skill.enabled ? '已启用' : '已停用' }}</Badge>
            </dd>
            <dt class="text-muted-foreground">仓库</dt>
            <dd v-if="skill.owner && skill.repo" class="break-all font-mono">{{ skill.owner }}/{{ skill.repo }}</dd>
            <dd v-else class="text-muted-foreground">—</dd>
            <dt class="text-muted-foreground">Ref</dt>
            <dd class="font-mono">{{ skill.ref || '—' }}</dd>
            <dt class="text-muted-foreground">子目录</dt>
            <dd class="font-mono">{{ skill.subdir || '—' }}</dd>
            <dt class="text-muted-foreground">SHA256</dt>
            <dd class="break-all font-mono text-[11px]" :title="skill.sha256 || ''">
              {{ skill.sha256 ? `${skill.sha256.slice(0, 16)}…` : '—' }}
            </dd>
            <dt class="text-muted-foreground">清单路径</dt>
            <dd class="break-all font-mono text-[11px]">{{ skill.manifestPath || '—' }}</dd>
            <dt class="text-muted-foreground">安装时间</dt>
            <dd>{{ formatDate(skill.installedAt) }}</dd>
          </dl>
        </Panel>

        <Panel title="挂载环节" description="只有启用且挂载的 Skill 才会出现在 AI 上下文；全局对所有环节生效。点击即可切换。">
          <div class="grid grid-cols-2 gap-1.5">
            <button
              v-for="s in SKILL_SURFACES"
              :key="s"
              type="button"
              :class="
                cn(
                  'flex items-center justify-between rounded-md border px-2.5 py-1.5 text-[12.5px] transition-colors',
                  skill.mountedSurfaces.includes(s)
                    ? 'border-accent bg-accent/10 text-foreground'
                    : 'border-border text-muted-foreground hover:border-accent/40',
                )
              "
              @click="toggleMount(s)"
            >
              <span>{{ SURFACE_LABEL[s] }}</span>
              <span class="font-mono text-[10.5px]">{{ skill.mountedSurfaces.includes(s) ? 'ON' : 'off' }}</span>
            </button>
          </div>
          <div class="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
            <Button variant="secondary" size="sm" @click="toggleEnabled">
              {{ skill.enabled ? '停用 Skill' : '启用 Skill' }}
            </Button>
            <Button variant="destructive" size="sm" @click="remove">卸载</Button>
          </div>
        </Panel>
      </div>

      <Panel
        title="注入给 AI 的内容"
        description="两层：先给所有挂载技能的名称+简介（第一层），用户在成稿页勾选的技能再注入 SKILL.md 正文（第二层，最多 6000 字）。"
      >
        <div class="space-y-3">
          <div>
            <div class="mb-1.5 flex items-center gap-2 text-[11.5px] text-muted">
              <span class="rounded-full bg-secondary px-2 py-0.5 font-mono">L1 摘要</span>
              <span>所有启用且挂载的技能都会带上</span>
            </div>
            <pre class="overflow-x-auto rounded-lg bg-secondary p-3 font-mono text-[11.5px] leading-relaxed">{{ contextPreview }}</pre>
          </div>
          <div>
            <div class="mb-1.5 flex items-center gap-2 text-[11.5px] text-muted">
              <span class="rounded-full bg-secondary px-2 py-0.5 font-mono">L2 正文</span>
              <span>{{ bodyLength ? `${bodyLength} 字，勾选后全文注入` : '没有正文，勾选也不会产生约束' }}</span>
            </div>
            <pre
              v-if="bodyPreview"
              class="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-secondary p-3 font-mono text-[11.5px] leading-relaxed"
              data-skill-body
              >{{ bodyPreview }}</pre
            >
            <Empty
              v-else
              mark="空"
              title="这条技能只有摘要"
              :description="
                skill?.source === 'github'
                  ? '重新安装一次即可拉到 SKILL.md 正文。'
                  : '内置技能已带正文，可卸载后重装恢复。'
              "
            />
          </div>
        </div>
      </Panel>
    </template>
    <Empty v-else mark="技" title="Skill 不存在" description="可能已被卸载。" />
  </div>
</template>

<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import { SKILL_SURFACES, SURFACE_LABEL, type SkillItem, type SkillSurface } from '~/composables/useSkills';

definePageMeta({ title: 'Skill 详情' });

const route = useRoute();
const skillsApi = useSkills();
const id = String(route.params.id ?? '');
const sourceLabel = (s: string) =>
  ({ builtin: '内置', github: '来自 GitHub', local: '本地' })[s] ?? s;
const formatDate = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('zh-CN', { hour12: false });
};

const skill = ref<SkillItem | null>(null);
const pending = ref(true);
const contextPreview = computed(() =>
  skill.value ? JSON.stringify([{ name: skill.value.name, description: skill.value.description }], null, 2) : '',
);
const bodyPreview = computed(() => (skill.value?.body ?? '').trim());
const bodyLength = computed(() => bodyPreview.value.length);

const load = async () => {
  pending.value = true;
  try {
    skill.value = (await skillsApi.detail(id)).skill ?? null;
  } catch (e: any) {
    notify(`加载 Skill 失败：${e?.message ?? '未知错误'}`);
  } finally {
    pending.value = false;
  }
};

const toggleMount = async (surface: SkillSurface) => {
  if (!skill.value) return;
  const on = !skill.value.mountedSurfaces.includes(surface);
  const backup = [...skill.value.mountedSurfaces];
  skill.value.mountedSurfaces = on ? [...backup, surface] : backup.filter((s) => s !== surface);
  try {
    const res = await skillsApi.setMount(skill.value.id, surface, on);
    if (res.skill) skill.value.mountedSurfaces = res.skill.mountedSurfaces;
  } catch (e: any) {
    skill.value.mountedSurfaces = backup;
    notify(`更新挂载失败：${e?.message ?? '未知错误'}`);
  }
};

const toggleEnabled = async () => {
  if (!skill.value) return;
  try {
    await skillsApi.setEnabled(skill.value.id, !skill.value.enabled);
    await load();
  } catch (e: any) {
    notify(`切换失败：${e?.message ?? '未知错误'}`);
  }
};

const remove = async () => {
  if (!skill.value || !window.confirm(`卸载 Skill「${skill.value.name}」？`)) return;
  try {
    await skillsApi.uninstall(skill.value.id);
    notify('已卸载');
    await navigateTo('/skills');
  } catch (e: any) {
    notify(`卸载失败：${e?.message ?? '未知错误'}`);
  }
};

onMounted(load);
</script>
