'use strict';
/**
 * 打包产物自检：
 *  1. 解包 app.asar 到临时目录
 *  2. 用解包出来的服务端代码起服务
 *  3. 检查页面、token 注入、接口、音色库连通性
 * 用法: node scripts/verify-build.js
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const asar = require('@electron/asar');

const ROOT = path.join(__dirname, '..');
const ASAR = path.join(ROOT, 'release', '口播配音', 'resources', 'app.asar');
const OUT = path.join(os.tmpdir(), 'koubo-verify-' + Date.now());
const DATA = path.join(OUT, 'data');

const report = { steps: [], ok: true, problems: [] };

function step(name, ok, detail) {
  report.steps.push({ name, ok, detail: detail || '' });
  if (!ok) {
    report.ok = false;
    report.problems.push(name + (detail ? ': ' + detail : ''));
  }
}

(async () => {
  step('app.asar 存在', fs.existsSync(ASAR), ASAR);
  if (!fs.existsSync(ASAR)) return finish();

  const files = asar.listPackage(ASAR);
  step('asar 条目数', files.length > 15, String(files.length));
  asar.extractAll(ASAR, OUT);

  for (const f of ['electron/main.js', 'server/server.js', 'web/index.html', 'web/js/app.js', 'build/icon.png']) {
    step('包含 ' + f, fs.existsSync(path.join(OUT, f)));
  }

  const { AppServer } = require(path.join(OUT, 'server', 'server.js'));
  fs.mkdirSync(DATA, { recursive: true });
  const app = new AppServer({ dataDir: DATA, webDir: path.join(OUT, 'web'), token: 'verify' });
  const { port } = await app.listen(7809);
  const base = 'http://127.0.0.1:' + port;

  const html = await (await fetch(base + '/')).text();
  step('首页可访问', html.includes('<title>口播配音</title>'));
  step('token 已注入', html.includes('window.__TOKEN__="verify"'));
  step('样式表可访问', (await fetch(base + '/styles.css')).status === 200);

  const h = await (await fetch(base + '/api/health', { headers: { 'X-Token': 'verify' } })).json();
  step('健康检查', h.ok === true);

  const noauth = await fetch(base + '/api/bootstrap');
  step('未授权被拒绝', noauth.status === 401);

  const boot = await (await fetch(base + '/api/bootstrap', { headers: { 'X-Token': 'verify' } })).json();
  step('bootstrap 结构', !!boot.settings && Array.isArray(boot.projects) && boot.catalog.languages.length === 25);
  step('默认项目已建', boot.projects.length >= 1);

  // 音色库（不带 Key 时应返回可读错误而不是崩溃）
  const voices = await (await fetch(base + '/api/voices', { headers: { 'X-Token': 'verify' } })).json();
  step('无 Key 时音色接口不崩溃', Array.isArray(voices.cloned), voices.remoteError || 'no-error');

  // 空段生成应给出可读错误
  const prj = await (await fetch(base + '/api/projects', {
    method: 'POST',
    headers: { 'X-Token': 'verify', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '自检' })
  })).json();
  const seg = await (await fetch(base + `/api/projects/${prj.project.id}/segments`, {
    method: 'POST',
    headers: { 'X-Token': 'verify', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '   ' })
  })).json();
  const gen = await (await fetch(base + `/api/projects/${prj.project.id}/generate`, {
    method: 'POST',
    headers: { 'X-Token': 'verify', 'Content-Type': 'application/json' },
    body: '{}'
  })).json();
  let job = null;
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 300));
    job = (await (await fetch(base + '/api/jobs/' + gen.job.id, { headers: { 'X-Token': 'verify' } })).json()).job;
    if (job.status !== 'running') break;
  }
  step('空段落有可读错误', job && job.items[0].error.includes('没有文字'), job && job.items[0].error);

  // 无 Key 时的报错提示
  const { MiniMaxClient } = require(path.join(OUT, 'server', 'minimax.js'));
  let keyErr = '';
  try {
    new MiniMaxClient({ apiKey: '' });
  } catch (e) {
    keyErr = e.message;
  }
  step('无 Key 提示清晰', keyErr.includes('API Key'), keyErr);

  finish();
})()
  .catch((e) => {
    report.ok = false;
    report.problems.push('异常: ' + e.message);
    finish();
  })
  .finally(() => {
    setTimeout(() => process.exit(report.ok ? 0 : 1), 100);
  });

function finish() {
  console.log(JSON.stringify(report, null, 2));
  try {
    fs.rmSync(OUT, { recursive: true, force: true });
  } catch {}
}
