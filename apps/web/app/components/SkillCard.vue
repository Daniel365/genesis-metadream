<template>
  <Panel :padded="!compact" :class="cn('skill-card flex h-full flex-col', compact && 'rounded-lg border border-border bg-background p-3 shadow-none')">
    <template #header>
      <div class="flex min-w-0 items-center gap-2">
        <span class="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-secondary text-accent">
          <Sparkles class="h-4 w-4" />
        </span>
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <strong class="truncate text-[14px]">{{ skill.name }}</strong>
            <Badge :tone="skill.enabled ? 'success' : 'muted'">
              <span class="mr-1 inline-block h-1.5 w-1.5 rounded-full" :class="skill.enabled ? 'bg-success' : 'bg-muted-foreground'" />
              {{ skill.enabled ? '已启用' : '已停用' }}
            </Badge>
          </div>
          <span class="line-clamp-1 font-mono text-[10.5px] text-muted-foreground">{{ skill.id }}</span>
        </div>
      </div>
    </template>

    <template #actions>
      <Badge :tone="sourceTone">{{ sourceLabel }}</Badge>
    </template>

    <p class="line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">{{ skill.description }}</p>

    <!-- 正文状态：没有正文的技能勾选了也不会约束模型，这里必须让人一眼看见 -->
    <div class="mt-1.5 flex items-center gap-1 text-[11px]">
      <template v-if="skill.bodyLength">
        <FileText class="h-3 w-3 shrink-0 text-success" />
        <span class="text-muted-foreground">正文 {{ skill.bodyLength }} 字，勾选即注入</span>
      </template>
      <template v-else>
        <FileWarning class="h-3 w-3 shrink-0 text-warning" />
        <span class="text-warning">只有摘要，无正文可注入</span>
      </template>
    </div>

    <!-- 来源：内置显示徽标，GitHub/本地显示 owner/repo 等宽字体 -->
    <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-foreground">
      <template v-if="skill.source === 'github' && skill.owner && skill.repo">
        <Github class="h-3.5 w-3.5 shrink-0" />
        <span class="font-mono">{{ skill.owner }}/{{ skill.repo }}</span>
        <span v-if="skill.subdir" class="font-mono opacity-70">/{{ skill.subdir }}</span>
        <span v-if="skill.ref" class="text-[10.5px] opacity-70">@{{ skill.ref }}</span>
      </template>
      <template v-else-if="skill.source === 'local'">
        <FolderOpen class="h-3.5 w-3.5 shrink-0" />
        <span class="font-mono">local</span>
      </template>
      <template v-else>
        <Boxes class="h-3.5 w-3.5 shrink-0" />
        <span>系统内置，随版本发布</span>
      </template>
    </div>

    <!-- 一键校验：sha256 前 8 位 -->
    <div v-if="skill.sha256" class="mt-1 flex items-center gap-1 text-[10.5px] text-muted-foreground">
      <ShieldCheck class="h-3 w-3 shrink-0" />
      <span class="font-mono">sha256:{{ skill.sha256.slice(0, 8) }}</span>
    </div>

    <!-- 挂载摘要：一行 + Dialog 七环节网格 -->
    <button
      type="button"
      class="mt-2.5 flex w-full items-center gap-1.5 rounded-md border border-border bg-secondary/40 px-2 py-1.5 text-left transition-colors hover:border-accent/50"
      @click="mountOpen = true"
    >
      <Layers class="h-3.5 w-3.5 shrink-0 text-accent" />
      <span class="text-[11.5px] text-foreground">{{ mountSummary }}</span>
      <span class="ml-auto text-[11px] text-accent">管理</span>
    </button>

    <div :class="cn('mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3', compact && 'gap-x-2 gap-y-1.5')">
      <Button size="sm" :variant="skill.enabled ? 'secondary' : 'primary'" @click="emit('toggle-enabled', skill)">
        {{ skill.enabled ? '停用' : '启用' }}
      </Button>
      <Button size="sm" variant="outline" @click="mountOpen = true">挂载环节</Button>
      <NuxtLink :to="`/skills/${skill.id}`" :class="cn('text-[12px] text-accent hover:underline', !compact && 'ml-auto')">查看 →</NuxtLink>
      <button type="button" class="text-[12px] text-destructive hover:underline" @click="emit('remove', skill)">卸载</button>
    </div>

    <Dialog v-model="mountOpen" :title="`挂载环节 · ${skill.name}`" description="勾选后该技能会出现在对应环节的可用技能里；全局对所有环节生效。">
      <div class="grid grid-cols-2 gap-2">
        <button
          v-for="s in SKILL_SURFACES"
          :key="s"
          type="button"
          :class="
            cn(
              'flex items-center justify-between rounded-md border px-2.5 py-2 text-left text-[12.5px] transition-colors',
              skill.mountedSurfaces.includes(s)
                ? 'border-accent bg-accent/10 text-foreground'
                : 'border-border text-muted-foreground hover:border-accent/40',
            )
          "
          @click="emit('toggle-mount', skill, s)"
        >
          <span>{{ SURFACE_LABEL[s] }}</span>
          <span class="font-mono text-[10.5px]">{{ skill.mountedSurfaces.includes(s) ? 'ON' : 'off' }}</span>
        </button>
      </div>
      <template #footer>
        <span class="mr-auto text-[11.5px] text-muted-foreground">{{ mountSummary }}</span>
        <Button size="sm" variant="secondary" @click="mountOpen = false">完成</Button>
      </template>
    </Dialog>
  </Panel>
</template>

<script setup lang="ts">
import { Boxes, FolderOpen, Github, Layers, ShieldCheck, Sparkles, FileText, FileWarning } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import { SKILL_SURFACES, SURFACE_LABEL, type SkillItem, type SkillSurface } from '~/composables/useSkills';

const props = withDefaults(defineProps<{ skill: SkillItem; compact?: boolean }>(), { compact: false });
const emit = defineEmits<{
  'toggle-enabled': [SkillItem];
  'toggle-mount': [SkillItem, SkillSurface];
  remove: [SkillItem];
}>();

const mountOpen = ref(false);

const sourceLabel = computed(
  () => ({ builtin: '内置', github: '来自 GitHub', local: '本地' })[props.skill.source] ?? props.skill.source,
);
const sourceTone = computed(() =>
  props.skill.source === 'builtin' ? 'muted' : props.skill.source === 'github' ? 'accent' : 'outline',
);

/** 一行摘要：「已挂载 3 个环节 · 成稿、封面、全局」/「未挂载到任何环节」 */
const mountSummary = computed(() => {
  const list = props.skill.mountedSurfaces ?? [];
  if (!list.length) return '未挂载到任何环节';
  const names = list.map((s) => SURFACE_LABEL[s as SkillSurface] ?? s).join('、');
  return `已挂载 ${list.length} 个环节 · ${names}`;
});
</script>
