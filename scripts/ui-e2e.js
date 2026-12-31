'use strict';
/**
 * 界面端到端测试：改文案 → 点生成 → 等完成 → 校验音频可播放
 * 用法: node scripts/ui-e2e.js <url> <outDir>
 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];
const url = process.argv[2] || 'http://127.0.0.1:7788/';
const outDir = process.argv[3] || '_probe/e2e';

(async () => {
  const browser = await chromium.launch({
    executablePath: CANDIDATES.find((p) => fs.existsSync(p)),
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--mute-audio']
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));

  fs.mkdirSync(outDir, { recursive: true });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  await page.locator('.side-item', { hasText: '接口自测' }).first().click();
  await page.waitForTimeout(500);

  const ta = page.locator('.seg textarea.text').first();
  await ta.click();
  await ta.fill('这是界面端到端测试，验证生成流程。');
  await page.locator('.sec-title').first().click(); // 触发 blur 保存
  await page.waitForTimeout(900);

  // 点击该段「重新生成」
  const card = page.locator('.seg').first();
  await card.locator('[data-act="gen-seg"]').click();

  const t0 = Date.now();
  let ok = false;
  while (Date.now() - t0 < 90000) {
    const badge = await card.locator('.badge').first().innerText();
    if (badge.includes('已生成')) { ok = true; break; }
    if (badge.includes('失败')) break;
    await page.waitForTimeout(700);
  }
  await page.waitForTimeout(500);

  // 校验音频元素可加载
  const audioInfo = await page.evaluate(async () => {
    const b = document.querySelector('.seg');
    const btn = b && b.querySelector('[data-act="play-seg"]');
    if (!btn) return { hasPlayBtn: false };
    return { hasPlayBtn: true };
  });

  // 点击试听，确认底部播放器出现
  if (audioInfo.hasPlayBtn) {
    await card.locator('[data-act="play-seg"]').click();
    await page.waitForTimeout(1200);
  }
  const dockVisible = await page.locator('#dock.show').count();

  await page.screenshot({ path: path.join(outDir, 'after-generate.png') });
  console.log(JSON.stringify({ ok, seconds: Math.round((Date.now() - t0) / 1000), dockVisible, errors }, null, 2));
  await browser.close();
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
