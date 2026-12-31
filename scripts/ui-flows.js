'use strict';
/** 界面流程测试：新建项目 / 重命名 / 删除 / 帮助弹窗 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];
const url = process.argv[2] || 'http://127.0.0.1:7788/';
const outDir = process.argv[3] || '_probe/flows';

(async () => {
  const browser = await chromium.launch({
    executablePath: CANDIDATES.find((p) => fs.existsSync(p)),
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--mute-audio']
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  const results = {};
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  fs.mkdirSync(outDir, { recursive: true });

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // 1. 新建项目
  await page.click('[data-act="new-project"]');
  await page.waitForTimeout(300);
  await page.fill('#pm-input', '流程测试项目');
  await page.click('.modal-foot .btn-primary');
  await page.waitForTimeout(1200);
  results.created = (await page.locator('.side-item', { hasText: '流程测试项目' }).count()) > 0;

  // 2. 重命名（⋯ 菜单）
  await page.click('[data-act="project-menu"]');
  await page.waitForTimeout(300);
  await page.click('[data-m="rename"]');
  await page.waitForTimeout(300);
  await page.fill('#pm-input', '改名后的项目');
  await page.click('.modal-foot .btn-primary');
  await page.waitForTimeout(1200);
  results.renamed = (await page.locator('.side-item', { hasText: '改名后的项目' }).count()) > 0;

  // 3. 帮助弹窗
  await page.click('#btn-help');
  await page.waitForTimeout(400);
  results.helpOpened = (await page.locator('.modal').count()) > 0;
  await page.screenshot({ path: path.join(outDir, 'help.png') });
  await page.keyboard.press('Escape');

  // 4. 删除项目
  await page.waitForTimeout(300);
  await page.click('[data-act="project-menu"]');
  await page.waitForTimeout(300);
  await page.click('[data-m="del"]');
  await page.waitForTimeout(300);
  await page.click('.modal-foot .btn-primary'); // 删除
  await page.waitForTimeout(1200);
  results.deleted = (await page.locator('.side-item', { hasText: '改名后的项目' }).count()) === 0;

  await page.screenshot({ path: path.join(outDir, 'flows.png') });
  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
