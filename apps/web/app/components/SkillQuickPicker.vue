<template>
  <SideDrawer
    v-model="open"
    :size="size"
    :title="title"
    description="勾选的技能会随请求以 skills[] 传给后端；这里勾选即启用/停用。"
  >
    <div data-skill-quick-picker class="grid gap-2">
      <div v-if="!loading && skills.length" class="flex items-center justify-between text-[11.5px] text-muted-foreground">
        <span data-skill-quick-count>已选 {{ enabledCount }} / 共 {{ skills.length }}</span>
        <span class="font-mono text-[10.5px] opacity-70">{{ surface }}</span>
      </div>

      <div v-if="loading" class="space-y-2">
        <div v-for="i in 3" :key="i" class="h-11 animate-pulse rounded-md border border-border bg-secondary/40" />
      </div>

      <div v-else-if="!skills.length" class="rounded-md border border-dashed border-border px-3 py-8 text-center">
        <p class="text-[12.5px] text-muted-foreground">该环节还没有挂载任何技能。</p>
        <NuxtLink to="/skills" class="mt-2 inline-block text-[12.5px] text-accent hover:underline">去技能市场挑选 →</NuxtLink>
      </div>

      <div v-else class="grid gap-1.5">
        <button
          v-for="s in skills"
          :key="s.id"
          type="button"
          :data-skill-id="s.id"
          :data-skill-enabled="s.enabled ? '1' : '0'"
          :class="
            cn(
              'flex items-start gap-2.5 rounded-md border px-3 py-2 text-left transition-colors',
              s.enabled ? 'border-accent/60 bg-accent/5' : 'border-border hover:border-accent/40',
            )
          "
          :disabled="busy === s.id"
          @click="toggle(s)"
        >
          <span
            :class="
              cn(
                'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border transition-colors',
                s.enabled ? 'border-accent bg-accent text-accent-foreground' : 'border-border',
              )
            "
          >
            <Check v-if="s.enabled" class="h-3 w-3" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="flex flex-wrap items-center gap-1.5">
              <strong class="truncate text-[12.5px]">{{ s.name }}</strong>
              <Badge :tone="s.source === 'builtin' ? 'muted' : 'accent'" class="text-[10px]">
                {{ s.source === 'builtin' ? '内置' : s.source === 'github' ? 'GitHub' : '本地' }}
              </Badge>
              <span v-if="s.mountedSurfaces?.includes('global')" class="font-mono text-[10px] text-muted-foreground">global</span>
            </span>
            <span class="mt-0.5 line-clamp-2 block text-[11.5px] leading-relaxed text-muted-foreground">{{ s.description }}</span>
          </span>
        </button>
      </div>
    </div>

    <template #footer>
      <button type="button" class="mr-auto text-[12px] text-accent hover:underline" @click="emit('manage'); open = false">管理全部技能 →</button>
      <Button size="sm" variant="secondary" @click="open = false">完成</Button>
    </template>
  </SideDrawer>
</template>

<script setup lang="ts">
import { Check } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import { SURFACE_LABEL, type SkillItem, type SkillSurface } from '~/composables/useSkills';

/** 尺寸对齐 SideDrawer：成稿页传 sm（窄列），成片页保持默认 */
const props = defineProps<{ surface: SkillSurface; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'full' }>();
const emit = defineEmits<{ manage: [] }>();
const open = defineModel<boolean>({ default: false });

const api = useSkills();
const loading = ref(false);
const busy = ref('');
const skills = ref<SkillItem[]>([]);
const enabledCount = computed(() => skills.value.filter((s) => s.enabled).length);

const title = computed(() => `${SURFACE_LABEL[props.surface] ?? props.surface} 环节技能`);

/** 只列出该环节已挂载（含 global）的技能，启停直接落库 */
async function load() {
  loading.value = true;
  try {
    const all = (await api.list()).skills ?? [];
    skills.value = all
      .filter((s) => s.mountedSurfaces?.includes(props.surface) || s.mountedSurfaces?.includes('global'))
      .sort((a, b) => Number(b.enabled) - Number(a.enabled));
  } catch (e: any) {
    skills.value = [];
    notify(`加载环节技能失败：${e?.message ?? '未知错误'}`);
  } finally {
    loading.value = false;
  }
}

async function toggle(s: SkillItem) {
  busy.value = s.id;
  const next = !s.enabled;
  s.enabled = next; // 乐观更新
  try {
    const res = await api.setEnabled(s.id, next);
    if (res.skill) s.enabled = res.skill.enabled;
    notify(next ? `已启用 ${s.name}` : `已停用 ${s.name}`);
  } catch (e: any) {
    s.enabled = !next;
    notify(`切换失败：${e?.message ?? '未知错误'}`);
  } finally {
    busy.value = '';
  }
}

watch(open, (v) => {
  if (v) load();
});
</script>
