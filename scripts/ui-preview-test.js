'use strict';
/** 测试音色库的试听按钮是否可用 */
const { chromium } = require('playwright-core');
const fs = require('fs');

const CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];
const url = process.argv[2] || 'http://127.0.0.1:7788/';
const outDir = process.argv[3] || '_test/shots';

(async () => {
  const browser = await chromium.launch({
    executablePath: CANDIDATES.find((p) => fs.existsSync(p)),
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio']
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  const reqs = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  page.on('request', (r) => { if (r.url().includes('/api/')) reqs.push(r.method() + ' ' + r.url().replace(url, '')); });
  page.on('response', async (r) => {
    if (r.url().includes('/api/voices/preview')) {
      const t = await r.text().catch(() => '');
      reqs.push('PREVIEW-RESP ' + r.status() + ' ' + t.slice(0, 160));
    }
  });

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  fs.mkdirSync(outDir, { recursive: true });

  // 进入音色页
  await page.click('.rail-btn[data-tab="voices"]');
  await page.waitForTimeout(1200);

  const sysBtn = page.locator('#sys-grid [data-act="preview-sys"]').first();
  console.log('系统音色试听按钮数量:', await page.locator('#sys-grid [data-act="preview-sys"]').count());
  console.log('克隆音色试听按钮数量:', await page.locator('#cloned-grid [data-act="preview-voice"]').count());

  if (await sysBtn.count()) {
    await sysBtn.click();
    await page.waitForTimeout(6000);
  }

  // 检查播放器状态
  const audioState = await page.evaluate(() => {
    const a = document.querySelector('audio');
    return a ? { src: a.src.slice(0, 90), paused: a.paused, dur: a.duration } : 'no <audio> element in DOM';
  });

  await page.screenshot({ path: outDir + '/voices-preview.png' });
  console.log(JSON.stringify({ errors, requests: reqs.slice(-8), audioState }, null, 2));
  await browser.close();
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
