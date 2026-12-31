'use strict';
/** 截图脚本：用于开发期自动检查界面渲染（日志写入文件，便于在无控制台环境排查） */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const url = process.argv[2] || 'http://127.0.0.1:7788/';
const out = process.argv[3] || 'shot.png';
const wait = Number(process.argv[4] || 3000);
const logFile = path.join(path.dirname(out), 'shot.log');

function log(msg) {
  try {
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`);
  } catch {}
}

log('start ' + url + ' -> ' + out);
app.disableHardwareAcceleration();

app.on('render-process-gone', (e, wc, details) => log('render gone ' + JSON.stringify(details)));
app.on('child-process-gone', (e, details) => log('child gone ' + JSON.stringify(details)));

app.whenReady().then(async () => {
  log('ready');
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    webPreferences: { offscreen: false, contextIsolation: true }
  });
  win.webContents.on('console-message', (e, level, message) => log('console: ' + message));
  win.webContents.on('did-fail-load', (e, code, desc) => log('fail-load ' + code + ' ' + desc));
  try {
    await win.loadURL(url);
    log('loaded');
    await new Promise((r) => setTimeout(r, wait));
    const img = await win.webContents.capturePage();
    log('captured ' + JSON.stringify(img.getSize()));
    fs.writeFileSync(out, img.toPNG());
    log('saved ' + fs.statSync(out).size + ' bytes');
  } catch (e) {
    log('ERR ' + (e && e.stack ? e.stack : e));
  }
  app.quit();
});
