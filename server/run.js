'use strict';
/**
 * 独立运行入口（不依赖 Electron）
 * 起本地服务，浏览器以「应用窗口」方式打开
 * - 端口被占用 → 视为已在运行，直接退出 0
 * - 数据目录不可写 → 自动退回到程序目录下的 data
 */
const path = require('path');
const fs = require('fs');
const { AppServer } = require('./server');

function usable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.write-test');
    fs.writeFileSync(probe, '1');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

const home = path.join(__dirname, '..');
let dataDir = process.env.KOUBO_DATA_DIR || path.join(home, 'data');
if (!usable(dataDir)) {
  const fallback = path.join(home, 'data');
  if (usable(fallback)) {
    console.log('数据目录不可写，改用程序目录：' + fallback);
    dataDir = fallback;
  }
}

const port = Number(process.env.PORT || 7788);
const metaFile = process.env.KOUBO_META || path.join(require('os').tmpdir(), 'koubo-server.json');

let app;
try {
  app = new AppServer({
    dataDir,
    webDir: path.join(home, 'web'),
    token: process.env.KOUBO_TOKEN || require('crypto').randomBytes(16).toString('hex')
  });
} catch (e) {
  console.error('初始化失败:', e && e.message);
  process.exit(1);
}

app
  .listen(port)
  .then(({ port }) => {
    try {
      fs.writeFileSync(metaFile, JSON.stringify({ port, token: app.token, pid: process.pid, dataDir }));
    } catch {}
    console.log(`口播配音 已启动: http://127.0.0.1:${port}/`);
    console.log(`数据目录: ${dataDir}`);
  })
  .catch((e) => {
    if (e && (e.code === 'EADDRINUSE' || String(e.message).includes('EADDRINUSE'))) {
      process.exit(0);
    }
    console.error('启动失败:', e && e.message);
    process.exit(1);
  });
