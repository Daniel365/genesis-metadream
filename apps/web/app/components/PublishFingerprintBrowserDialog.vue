<template>
  <Dialog
    :model-value="modelValue"
    title="指纹浏览器环境与使用指引"
    description="多账号矩阵发布时，用指纹浏览器给每个账号一个独立的浏览器环境；已接入 AdsPower / 比特浏览器 / MoreLogin 本地 API，可直接在下方切换品牌并打开本机环境。"
    class="sm:max-w-3xl"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="grid gap-3" data-fp-guide>
      <!-- 三家本地 API：真实环境列表 / 一键打开 / 关闭 -->
      <PublishFingerprintProfiles />

      <section class="grid gap-1.5 rounded-[10px] border border-border bg-secondary/30 px-3 py-2.5 text-[12px] leading-relaxed">
        <h3 class="text-[13px] font-semibold">为什么发布要多这一环</h3>
        <p class="text-muted">
          我们的发布动作发生在你的浏览器里：MultiPost 扩展打开各平台发布页，用浏览器当前已登录的账号填内容并提交。
          普通浏览器同时登录多个平台 / 多个账号，cookie 会互相挤掉，而且同一设备指纹和出口 IP 很容易被平台关联成同一个运营者。
        </p>
        <p class="text-muted">
          指纹浏览器为每个环境隔离 cookie、localStorage、UA、Canvas / WebGL、时区与代理 IP。
          <strong class="text-ink">一个环境只登一个平台账号</strong>，扩展也装在这个环境里，发布时就从该环境发起，账号之间互不串味。
        </p>
      </section>

      <section class="grid gap-1.5">
        <h3 class="text-[12.5px] font-semibold">常见可选（未逐一实测，按需选择）</h3>
        <div class="flex flex-wrap gap-1.5">
          <Badge v-for="b in browsers" :key="b" :tone="b.integrated ? 'success' : 'outline'">{{ b.label }}{{ b.integrated ? ' · 已接入' : '' }}</Badge>
        </div>
        <p class="text-[11.5px] leading-relaxed text-muted">
          AdsPower / 比特浏览器 / MoreLogin 已接入本地 API，可在上方直接管理环境；其余品牌按下面的操作顺序手动使用。
          只要基于 Chromium 内核、支持安装 Chrome 扩展（MV3）且能设置代理 IP 的指纹浏览器都可以；
          移动端 / 非 Chromium 内核的指纹浏览器装不了扩展，不能用于本站发布。
        </p>
      </section>

      <section class="grid gap-2 rounded-[10px] border border-border p-3">
        <h3 class="text-[12.5px] font-semibold">推荐操作顺序</h3>
        <ol class="grid list-decimal gap-1.5 pl-4 text-[12px] leading-relaxed text-muted">
          <li><strong class="text-ink">每个发布账号新建一个环境</strong>：在指纹浏览器客户端里新建环境，按需要配好代理 IP、时区、语言、UA；AdsPower / 比特浏览器 / MoreLogin 可直接在下方「指纹浏览器环境」里切换品牌并点「打开环境」。</li>
          <li><strong class="text-ink">在该环境里安装 MultiPost 扩展</strong>：从 Chrome 商店安装，或把离线包解压后「加载已解压的扩展程序」——装在环境里，不是装在系统 Chrome 里。</li>
          <li><strong class="text-ink">在该环境打开本站并授权</strong>：登录工作台 → 点「授权本站点」在扩展弹窗里点信任。</li>
          <li><strong class="text-ink">在该环境登录要发布的平台账号</strong>：抖音 / 小红书 / 公众号等按正常流程登录，并保持登录状态。</li>
          <li><strong class="text-ink">回到「发布 → 绑定账号」</strong>：点「检测浏览器账号」，确认绑定的是这个环境里的账号。</li>
          <li><strong class="text-ink">从这个环境发起发布</strong>：以后打开本站 → 选内容 → 一键发布；扩展会在这个环境里打开平台标签页并填内容。</li>
          <li><strong class="text-ink">换下一个账号</strong>：换另一个环境重复以上步骤，不要把两个平台的账号登在同一个环境里。</li>
        </ol>
      </section>

      <section class="grid gap-1.5 rounded-[10px] border border-warning/40 bg-warning/10 px-3 py-2.5 text-[11.5px] leading-relaxed text-muted">
        <h3 class="text-[12.5px] font-semibold text-ink">注意事项</h3>
        <ul class="grid list-disc gap-1 pl-4">
          <li>扩展、本站登录态、平台登录态必须在<strong class="text-ink">同一个指纹浏览器环境</strong>里；在 A 环境绑定、却从 B 环境发起发布会读不到账号。</li>
          <li>本系统只保存昵称 / 账号 ID 用于发布前比对，不保存平台密码和 cookie；指纹浏览器里的登录态由你自行管理。</li>
          <li>指纹浏览器只负责环境隔离，不绕过平台自身风控；「自动提交」遇到验证码或短信确认仍需要你人工完成，稳妥起见先用「只填写不提交」。</li>
          <li>当前工作台每个平台只保留 1 个绑定账号；多账号矩阵请按账号拆分工作台，或等待多账号绑定支持。</li>
        </ul>
      </section>
    </div>

    <template #footer>
      <Button size="sm" variant="primary" @click="emit('update:modelValue', false)">知道了</Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
/**
 * 指纹浏览器使用指引弹窗（可复用）：说明为什么发布要配合指纹浏览器、常见工具与操作顺序、注意事项。
 */
defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const browsers = [
  { label: 'AdsPower', integrated: true },
  { label: 'BitBrowser 比特浏览器', integrated: true },
  { label: 'MoreLogin', integrated: true },
  { label: 'Hubstudio', integrated: false },
  { label: 'Octo Browser', integrated: false },
  { label: 'Multilogin', integrated: false },
];
</script>
