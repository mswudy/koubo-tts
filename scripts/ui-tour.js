'use strict';
/**
 * 界面巡检：依次打开各页面并截图，同时收集控制台错误
 * 用法: node scripts/ui-tour.js <url> <outDir>
 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];

const url = process.argv[2] || 'http://127.0.0.1:7788/';
const outDir = process.argv[3] || '_probe/shots';

(async () => {
  const exe = CANDIDATES.find((p) => fs.existsSync(p));
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--mute-audio']
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  page.on('requestfailed', (r) => errors.push('REQFAIL: ' + r.url()));

  fs.mkdirSync(outDir, { recursive: true });
  await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(800);

  const shot = async (name) => {
    await page.screenshot({ path: path.join(outDir, name + '.png') });
    console.log('shot', name);
  };

  // 1. 打开有内容项目
  const proj = page.locator('.side-item', { hasText: '接口自测' }).first();
  if (await proj.count()) {
    await proj.click();
    await page.waitForTimeout(600);
  }
  await shot('editor');

  // 2. 音色库
  await page.click('.rail-btn[data-tab="voices"]');
  await page.waitForTimeout(900);
  await shot('voices');

  // 3. 设置
  await page.click('.rail-btn[data-tab="settings"]');
  await page.waitForTimeout(500);
  await shot('settings');

  // 4. 导入弹窗
  await page.click('.rail-btn[data-tab="editor"]');
  await page.waitForTimeout(400);
  await page.click('[data-act="import-text"]');
  await page.waitForTimeout(400);
  await shot('import');
  await page.keyboard.press('Escape');

  // 5. 音色选择弹层
  await page.waitForTimeout(300);
  const vb = page.locator('.seg .voice-btn').first();
  if (await vb.count()) {
    await vb.click();
    await page.waitForTimeout(400);
    await shot('picker');
    await page.keyboard.press('Escape');
    await page.mouse.click(700, 500);
  }

  console.log(JSON.stringify({ errors }, null, 2));
  await browser.close();
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
