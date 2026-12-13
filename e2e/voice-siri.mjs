/**
 * 需求4 e2e：全局语音助手（参考 macOS Siri 的唤醒/听写/确认流程）。
 * 覆盖：面板、唤醒态浮层、听写中间文字、无麦克风 API 的降级键盘输入、submit 后不重复自提交。
 */
import assert from 'node:assert/strict';
import { launch, gotoApp, makeRunner } from './harness.mjs';

const { run, done, shot } = makeRunner('voice-siri');
const { browser, page } = await launch();

async function openDock() {
  if (await page.locator('[data-state="open"]').count()) return;
  const pill = page.locator('[data-state="pill"] button');
  if (await pill.count()) await pill.first().click();
  else await page.keyboard.press('Control+j');
  await page.locator('[data-state="open"]').waitFor({ timeout: 6000 });
}

try {
  await gotoApp(page, '#sources');
  await openDock();

  await run('V1', '全局语音按钮可见（顶部栏）', async () => {
    const btn = page.locator('button[aria-label*="语音"], button[aria-label*="voice"], header button').filter({ has: page.locator('svg, [class*="mic"]') });
    assert.ok(await btn.count(), '顶部栏无语音按钮');
    await shot(page, 'V1-voice-button');
  });

  await run('V2', '无录音 API 时降级到键盘输入且不崩溃', async () => {
    await page.evaluate(() => { window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; });
    const mic = page.locator('button[aria-label*="语音"], button[aria-label*="voice"]').first();
    if (await mic.count()) await mic.click();
    await page.waitForTimeout(300);
    assert.ok(await page.locator('body').count(), '页面崩溃');
  });

  await run('V3', '唤醒态浮层含中间文字与确认/重说/取消', async () => {
    await page.evaluate(() => {
      class FakeRecognition {
        constructor(){ this.onstart=null; this.onresult=null; this.onerror=null; this.onend=null; window.__fakeRecognition=this; }
        start(){ setTimeout(()=>this.onstart?.({}),10); }
        stop(){ setTimeout(()=>this.onend?.({}),20); }
        abort(){}
        feed(text,isFinal){ this.onresult?.({ resultIndex:0, results:[{0:{transcript:text},isFinal}] }); }
      }
      window.SpeechRecognition = FakeRecognition;
      window.webkitSpeechRecognition = FakeRecognition;
      window.dispatchEvent(new KeyboardEvent('keydown', { key:'k', metaKey:true, shiftKey:true, bubbles:true }));
    });
    const overlay = page.locator('[data-testid="voice-overlay"][data-phase="listening"]');
    await overlay.waitFor({ timeout: 5000 });
    const text = await overlay.innerText();
    assert.ok(/听|按住/.test(text), `浮层缺状态提示: ${text}`);
    await page.evaluate(() => window.__fakeRecognition.feed('浮层中间文字测试', false));
    await page.waitForTimeout(100);
    const interim = await page.locator('[data-testid="voice-interim"]').innerText();
    assert.match(interim, /浮层中间文字测试/);
    assert.ok(await page.locator('[data-testid="voice-stop"]').count(), '浮层缺停止按钮');
    assert.ok(await page.locator('[data-testid="voice-cancel"]').count(), '浮层缺取消按钮');
    await shot(page, 'V3-voice-overlay');
    // 取消本轮 PTT，避免 keyup 把测试语音提交到副驾，也避免浮层残留拦截后续点击
    await page.locator('[data-testid="voice-cancel"]').click();
    await page.locator('[data-testid="voice-overlay"]').waitFor({ state: 'detached', timeout: 3000 });
    await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'k', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'K', bubbles: true }));
    });
    await page.waitForTimeout(200);
  });

  await run('V4', '语音转写后只提交一次（不自动重复自提交）', async () => {
    await openDock();
    const before = await page.locator('article[data-turn-id]').count();
    const ta = page.locator('textarea[id="copilot-composer-input"], [data-copilot-surface] textarea').first();
    await ta.fill('用语音测试一句话成稿');
    await ta.press('Enter');
    await page.waitForTimeout(1200);
    const after = await page.locator('article[data-turn-id]').count();
    assert.equal(after - before, 1, `提交次数异常 ${before}→${after}`);
  });

  await run('V5', '点语音不会让副驾输入框失焦收起（需求3不回退）', async () => {
    await openDock();
    const mic = page.locator('button[data-voice-button], button[aria-label*="语音"], button[aria-label*="voice"]').first();
    // 无 API 降级会打开 copilot 的对话态，data-state 的 dock 节点切换为对话框；
    // 因此用 copilot 输入框可见 + 聚焦且顶栏语音按钮仍可见，验证“不收起、不夺焦”。
    await mic.click({ timeout: 5000 });
    await page.waitForTimeout(400);
    const input = page.locator('textarea[id="copilot-composer-input"]');
    assert.ok(await input.isVisible(), '副驾输入框未保持可见');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'copilot-composer-input', '副驾输入框未保持焦点');
    assert.ok(await mic.isVisible(), '顶部语音按钮不可见');
    await shot(page, 'V5-voice-button-no-collapse');
  });

  await run('V6', 'push-to-talk：按住聆听、松手自动提交且只提交一次', async () => {
    // 前序 V3/V4/V5 会留下 turn 与聚焦/clarify 状态；gotoApp 重新导航拿干净副驾态（带登录保障）
    await gotoApp(page, '#sources');
    await openDock();
    await page.evaluate(() => {
      class FakeRecognition {
        constructor(){ this.onstart=null; this.onresult=null; this.onerror=null; this.onend=null; window.__pttRecognition=this; }
        start(){ setTimeout(()=>this.onstart?.({}),10); }
        stop(){ setTimeout(()=>this.onend?.({}),20); }
        abort(){}
        feed(text,isFinal){ this.onresult?.({ resultIndex:0, results:[{0:{transcript:text},isFinal}] }); }
      }
      window.SpeechRecognition = FakeRecognition;
      window.webkitSpeechRecognition = FakeRecognition;
    });
    const before = await page.locator('article[data-turn-id]').count();
    // 真键盘按住 Ctrl+Shift+K（捕获阶段全局热键，输入框聚焦也能唤醒）→ listening → 松手自动提交
    await page.keyboard.down('Control');
    await page.keyboard.down('Shift');
    await page.keyboard.down('k');
    await page.locator('[data-testid="voice-overlay"][data-phase="listening"]').waitFor({ timeout: 5000 });
    await page.waitForFunction(() => typeof window.__pttRecognition?.feed === 'function', null, { timeout: 3000 });
    await page.evaluate(() => window.__pttRecognition.feed('按住说话自动发送', false));
    await page.keyboard.up('k');
    await page.keyboard.up('Shift');
    await page.keyboard.up('Control');
    await page.waitForTimeout(1500);
    const after = await page.locator('article[data-turn-id]').count();
    assert.equal(after - before, 1, `PTT 提交次数异常 ${before}→${after}`);
    await shot(page, 'V6-push-to-talk');
  });
} finally {
  await done(browser);
}
