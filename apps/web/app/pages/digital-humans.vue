<template>
  <div class="page-stack">
    <PageHeader
      eyebrow="AVATAR"
      title="数字人"
      description="口播形象档案：上传一张形象图，绑定音色与驱动，确认授权后就能在「成片」里选用。"
    >
      <template #actions>
        <Button variant="ghost" :disabled="loading" @click="reload">
          {{ loading ? '刷新中…' : '刷新' }}
        </Button>
        <Button variant="primary" @click="startCreate">新增数字人</Button>
      </template>
    </PageHeader>

    <div v-if="error" class="rounded-[10px] border border-destructive/30 bg-destructive/8 px-3 py-2 text-[12px] text-destructive">
      {{ error }}
    </div>

    <!-- 驱动可用性：不可用的驱动是配置问题，先让用户看到原因，别等他建完形象才 400 -->
    <Panel v-if="unavailableDrivers.length" title="驱动状态" description="以下驱动当前不可用，对应的数字人无法出片。">
      <div class="grid gap-1.5">
        <div
          v-for="d in unavailableDrivers"
          :key="d.key"
          class="flex flex-wrap items-start gap-2 rounded-[10px] border border-amber-500/25 bg-amber-500/8 px-2.5 py-2 text-[12px]"
        >
          <Badge tone="muted">{{ d.label }}</Badge>
          <span class="min-w-0 flex-1 leading-relaxed text-muted-foreground">{{ d.reason }}</span>
        </div>
      </div>
    </Panel>

    <!-- 默认形象：解析链 工作台默认 → 全局 → 无 -->
    <Panel title="默认形象" description="成片页选「数字人」但没指定形象时用它。工作台默认留空则回落到全局。">
      <div class="grid gap-3 sm:grid-cols-2">
        <Label label="当前生效">
          <div class="flex flex-wrap items-center gap-1.5">
            <strong class="text-[13px] font-semibold">{{ defaultAvatar.name || '未设置' }}</strong>
            <Badge tone="outline">{{ AVATAR_DEFAULT_SOURCE_LABEL[defaultAvatar.source] }}</Badge>
          </div>
        </Label>
        <Label label="设为本工作台默认">
          <div class="flex items-center gap-1.5">
            <Select v-model="defaultPick">
              <option value="">跟随全局</option>
              <option v-for="v in usableAvatars" :key="v.id" :value="v.id">{{ v.name }}</option>
            </Select>
            <Button variant="primary" :disabled="defaultSaving || defaultPick === defaultAvatar.id" @click="applyDefault">
              {{ defaultSaving ? '保存中…' : '保存' }}
            </Button>
          </div>
        </Label>
      </div>
      <p class="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        解析链：本工作台默认 → 全局默认 → 无。被停用或未授权的形象不会被选中。
      </p>
    </Panel>

    <!-- 新增 / 编辑：一律走右侧抽屉（见 docs/UI_FORM_CONVENTION.md） -->
    <SideDrawer
      v-model="formOpen"
      size="md"
      :loading="saving"
      :title="editing ? '编辑数字人' : '新增数字人'"
      :description="editing ? `正在修改：${editing.name}` : '一张正脸形象图 + 绑定音色 + 授权确认，就能出片。'"
    >
      <div class="grid gap-4">
        <Label label="形象图">
          <div class="grid gap-2">
            <div class="flex flex-wrap items-start gap-3">
              <div class="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-[10px] border border-border bg-secondary">
                <img v-if="formPreview" :src="formPreview" alt="形象预览" class="h-full w-full object-cover" />
                <span v-else class="text-[11px] text-muted-foreground">未选择</span>
              </div>
              <div class="grid min-w-0 gap-1.5">
                <input
                  ref="fileInput"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  class="block w-full max-w-[260px] text-[12px] file:mr-2 file:rounded-md file:border-0 file:bg-secondary file:px-2.5 file:py-1.5 file:text-[12px] file:text-foreground"
                  @change="onPickFile"
                />
                <p class="text-[11px] leading-relaxed text-muted-foreground">
                  单人正脸、清晰无遮挡效果最好。PNG/JPG/WebP，≤5MB。
                  <template v-if="formImageSize">已选 {{ formImageSize }}</template>
                </p>
              </div>
            </div>
          </div>
        </Label>

        <div class="grid gap-4 sm:grid-cols-2">
          <Label label="名字">
            <Input v-model="form.name" placeholder="如：小雨（女主播）" />
          </Label>
          <Label label="性别">
            <Select v-model="form.gender">
              <option value="">未标注</option>
              <option value="female">女</option>
              <option value="male">男</option>
            </Select>
          </Label>
        </div>

        <Label label="绑定音色">
          <Select v-model="form.voice_key">
            <option value="">不绑定（跟随成片页 / 工作台默认）</option>
            <option v-for="v in voiceOptions" :key="v.key" :value="v.key">{{ v.label }}</option>
          </Select>
          <p class="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
            成片时没手选音色就用这个。音色在「资源 › 音色管理」里维护。
          </p>
        </Label>

        <Label label="驱动">
          <Select v-model="form.driver">
            <option v-for="d in drivers" :key="d.key" :value="d.key" :disabled="!d.available">
              {{ d.label }}{{ d.available ? '' : '（不可用）' }}
            </option>
          </Select>
          <p class="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
            {{ currentDriverSummary }}
          </p>
        </Label>

        <Label label="说明">
          <Input v-model="form.description" placeholder="适合的题材 / 风格" />
        </Label>

        <!-- 授权：硬门槛，后端 consent=0 直接 400 -->
        <div class="rounded-[10px] border border-border p-3">
          <label class="flex cursor-pointer items-start gap-2">
            <input v-model="form.consent" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0" />
            <span class="grid gap-1">
              <strong class="text-[12.5px]">我确认拥有该形象的合法使用权</strong>
              <span class="text-[11px] leading-relaxed text-muted-foreground">
                仅上传本人或已获授权的形象，不使用公众人物、他人肖像或未经授权的素材。
                未勾选授权的数字人不能出片。
              </span>
            </span>
          </label>
          <div v-if="form.consent" class="mt-2">
            <Input v-model="form.consent_note" placeholder="授权备注（可选）：如「本人自拍素材」" />
          </div>
        </div>
      </div>

      <template #footer>
        <Button variant="ghost" @click="closeForm">取消</Button>
        <Button variant="primary" :disabled="saving || !canSubmit" @click="submit">
          {{ saving ? '保存中…' : editing ? '保存修改' : '新增' }}
        </Button>
      </template>
    </SideDrawer>

    <!-- 列表 -->
    <Panel title="形象列表" :description="`共 ${avatars.length} 个（全局 ${globalCount} · 本工作台 ${localCount}）`">
      <SkeletonCards v-if="loading && !avatars.length" :count="4" cols-class="grid-cols-2 md:grid-cols-3" />
      <Empty v-else-if="!avatars.length" mark="人" title="还没有数字人" description="点右上角「新增数字人」，上传一张形象图并确认授权。" />
      <div v-else class="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4" data-avatar-list>
        <article
          v-for="a in avatars"
          :key="a.id"
          class="grid content-start gap-2 overflow-hidden rounded-[12px] border border-border"
        >
          <div class="relative aspect-[3/4] bg-secondary">
            <img
              v-if="a.image_url"
              :src="apiUrl(a.image_url)"
              :alt="a.name"
              class="h-full w-full object-cover"
            />
            <span v-else class="grid h-full w-full place-items-center text-[11px] text-muted-foreground">无形象图</span>
            <span class="absolute left-1.5 top-1.5 flex flex-wrap gap-1">
              <span class="rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">{{ a.workspace_id ? '本工作台' : '全局' }}</span>
              <span v-if="a.is_default" class="rounded bg-primary/85 px-1.5 py-0.5 text-[10px] font-medium text-white">默认</span>
            </span>
            <span
              class="absolute right-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-white"
              :class="a.consent ? 'bg-emerald-500/90' : 'bg-amber-600/90'"
            >{{ a.consent ? '已授权' : '未授权' }}</span>
          </div>

          <div class="grid gap-1.5 p-2.5">
            <div class="flex flex-wrap items-center gap-1.5">
              <strong class="truncate text-[13px] font-semibold">{{ a.name }}</strong>
              <Badge v-if="a.gender" tone="muted">{{ a.gender === 'female' ? '女' : a.gender === 'male' ? '男' : a.gender }}</Badge>
              <Badge v-if="!a.enabled" tone="danger">已停用</Badge>
            </div>
            <small class="truncate text-[11px] text-muted-foreground">
              {{ driverLabel(a.driver) }} · {{ a.voice_key ? voiceLabel(a.voice_key) : '不绑定音色' }}
            </small>
            <small v-if="!a.driver_available" class="text-[11px] leading-snug text-amber-600">
              驱动不可用：{{ a.driver_reason }}
            </small>
            <small v-else-if="a.description" class="truncate text-[11px] text-muted-foreground">{{ a.description }}</small>

            <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
              <Button size="sm" variant="ghost" :disabled="busy === a.id" @click="startEdit(a)">编辑</Button>
              <Button size="sm" :variant="a.enabled ? 'ghost' : 'outline'" :disabled="busy === a.id" @click="toggleEnabled(a)">
                {{ a.enabled ? '已启用' : '已停用' }}
              </Button>
              <Button size="sm" variant="destructive" :disabled="busy === a.id" @click="removeAvatar(a)">删除</Button>
            </div>
          </div>
        </article>
      </div>
    </Panel>
  </div>
</template>

<script setup lang="ts">
import {
  AVATAR_DEFAULT_SOURCE_LABEL,
  readImageAsDataUrl,
  useDigitalHumans,
  type DigitalHuman,
} from '~/composables/useDigitalHumans';

useHead({ title: `数字人 · ${useAppConfig().brand.name}` });

const workspace = useWorkspace();
const dh = useDigitalHumans();
const tts = useTtsVoices();
const { avatars, drivers, defaultAvatar, loading, error } = dh;

/** 形象图是后端相对路径（/digital-humans/...），要补上 /api 前缀才能被 nitro 代理 */
const apiUrl = (p: string) => (p.startsWith('/api') ? p : `/api${p}`);

const reload = () => dh.load(workspace.value?.id ?? '');
onMounted(async () => {
  await Promise.all([dh.load(workspace.value?.id ?? ''), tts.load(workspace.value?.id ?? '')]);
});

const usableAvatars = computed(() => avatars.value.filter((a) => a.enabled && a.consent));
const globalCount = computed(() => avatars.value.filter((a) => !a.workspace_id).length);
const localCount = computed(() => avatars.value.filter((a) => !!a.workspace_id).length);
const unavailableDrivers = computed(() => drivers.value.filter((d) => !d.available));

/** 音色下拉：走音色中心，和成片页同源 */
const voiceOptions = computed(() => tts.selectable.value.map((v) => ({ key: v.key, label: v.label })));
const voiceLabel = tts.voiceLabel;
const driverLabel = dh.driverLabel;

/* ---------------- 默认形象 ---------------- */
const defaultPick = ref('');
const defaultSaving = ref(false);
watch(defaultAvatar, (d) => {
  defaultPick.value = d.source === 'workspace' ? d.id : '';
}, { immediate: true });

const applyDefault = async () => {
  defaultSaving.value = true;
  try {
    await dh.setDefault(workspace.value?.id ?? '', defaultPick.value);
    notify(defaultPick.value ? '默认形象已更新' : '已改为跟随全局默认');
  } catch (e: any) {
    notify(e?.message ?? '保存失败');
  } finally {
    defaultSaving.value = false;
  }
};

/* ---------------- 新增 / 编辑 ---------------- */
const blank = () => ({
  name: '',
  gender: '',
  description: '',
  voice_key: '',
  driver: 'local',
  consent: false,
  consent_note: '',
});
const form = reactive(blank());
const formImage = ref('');       // 新选的图（base64 data url），空 = 不改图
const formImageW = ref(0);
const formImageH = ref(0);
const formPreview = ref('');     // 预览：新图优先，编辑时回落到已有图
const editing = ref<DigitalHuman | null>(null);
const formOpen = ref(false);
const saving = ref(false);
const busy = ref('');

const currentDriverSummary = computed(() => drivers.value.find((d) => d.key === form.driver)?.summary ?? '');

const canSubmit = computed(() => {
  if (!form.name.trim()) return false;
  // 新增必须带图；编辑不换图可以，但记录本身得有图
  if (!editing.value && !formImage.value) return false;
  if (!form.consent) return false;
  const d = drivers.value.find((x) => x.key === form.driver);
  return Boolean(d?.available);
});

const resetImage = () => {
  formImage.value = '';
  formImageW.value = 0;
  formImageH.value = 0;
  const el = fileInput.value;
  if (el) el.value = '';
};

const startCreate = () => {
  Object.assign(form, blank());
  // 默认选第一个可用驱动，省得用户先撞一次「不可用」
  form.driver = drivers.value.find((d) => d.available)?.key ?? 'local';
  editing.value = null;
  resetImage();
  formPreview.value = '';
  formOpen.value = true;
};

const startEdit = (a: DigitalHuman) => {
  Object.assign(form, {
    name: a.name,
    gender: a.gender,
    description: a.description,
    voice_key: a.voice_key,
    driver: a.driver,
    consent: a.consent,
    consent_note: a.consent_note,
  });
  editing.value = a;
  resetImage();
  formPreview.value = a.image_url ? apiUrl(a.image_url) : '';
  formOpen.value = true;
};

const closeForm = () => { formOpen.value = false; };

const fileInput = ref<HTMLInputElement | null>(null);
const formImageSize = ref('');

const onPickFile = async (ev: Event) => {
  const file = (ev.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const { dataUrl, width, height } = await readImageAsDataUrl(file);
    formImage.value = dataUrl;
    formImageW.value = width;
    formImageH.value = height;
    formPreview.value = dataUrl;
    formImageSize.value = `${width}×${height} · ${(file.size / 1024).toFixed(0)}KB`;
  } catch (e: any) {
    resetImage();
    notify(e?.message ?? '图片读取失败');
  }
};

const submit = async () => {
  const name = form.name.trim();
  if (!name) { notify('名字不能为空'); return; }
  saving.value = true;
  try {
    const body: Record<string, any> = {
      name,
      gender: form.gender,
      description: form.description.trim(),
      voice_key: form.voice_key,
      driver: form.driver,
      consent: form.consent,
      consent_note: form.consent_note.trim(),
    };
    if (formImage.value) {
      body.image_base64 = formImage.value;
      body.image_w = formImageW.value;
      body.image_h = formImageH.value;
    }
    if (editing.value) {
      await dh.update(editing.value.id, body);
      notify('数字人已更新');
    } else {
      await dh.create({ ...body, workspace_id: workspace.value?.id ?? '' });
      notify('数字人已新增');
    }
    // 成功才关抽屉；失败保持打开，别把用户输入和已选的图丢掉
    formOpen.value = false;
  } catch (e: any) {
    notify(e?.message ?? '保存失败');
  } finally {
    saving.value = false;
  }
};

/* ---------------- 启停 / 删除 ---------------- */
const toggleEnabled = async (a: DigitalHuman) => {
  busy.value = a.id;
  try {
    await dh.update(a.id, { enabled: !a.enabled });
    notify(a.enabled ? '已停用' : '已启用');
  } catch (e: any) {
    notify(e?.message ?? '操作失败');
  } finally {
    busy.value = '';
  }
};

const removeAvatar = async (a: DigitalHuman) => {
  busy.value = a.id;
  try {
    await dh.remove(a.id);
    if (editing.value?.id === a.id) { formOpen.value = false; editing.value = null; }
    notify('已删除');
  } catch (e: any) {
    notify(e?.message ?? '删除失败');
  } finally {
    busy.value = '';
  }
};
</script>
