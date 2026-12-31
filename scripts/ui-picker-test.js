'use strict';
/** 测试音色弹层里的试听按钮 */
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
  const seen = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  page.on('response', async (r) => {
    if (r.url().includes('/api/voices/preview') || r.url().includes('/api/audio/preview')) {
      seen.push(r.status() + ' ' + r.url().replace(url, '').slice(0, 80));
    }
  });

  fs.mkdirSync(outDir, { recursive: true });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // 打开弹层
  await page.locator('.seg .voice-btn').first().click();
  await page.waitForTimeout(500);
  const plays = await page.locator('.pk-play').count();
  console.log('弹层内试听按钮数量:', plays);

  await page.screenshot({ path: outDir + '/picker-play.png' });

  // 点第一个试听
  if (plays) {
    await page.locator('.pk-play').first().click();
    await page.waitForTimeout(6000);
  }
  const playing = await page.locator('.pk-play.playing').count();
  await page.screenshot({ path: outDir + '/picker-playing.png' });
  console.log(JSON.stringify({ plays, playingIndicator: playing, requests: seen, errors }, null, 2));
  await browser.close();
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
