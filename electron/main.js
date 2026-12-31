'use strict';
/**
 * Electron 主进程
 *
 * 启动流程：写日志 → 起本地服务 → 开窗口 → 加载界面
 * 每一步都会写进 %APPDATA%\口播配音\boot.log，出问题时有据可查
 *
 * 特殊模式：
 *   --server-only [--port N]  只起服务不开窗口（自动化自检用）
 */
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const appDataDir = path.join(app.getPath('appData'), '口播配音');
const LOG_FILE = path.join(appDataDir, 'boot.log');
let logStarted = false;

function log(msg) {
  try {
    fs.mkdirSync(appDataDir, { recursive: true });
    if (!logStarted) {
      logStarted = true;
      fs.writeFileSync(
        LOG_FILE,
        `===== ${new Date().toISOString()} 启动 =====\n` +
          `exe: ${process.execPath}\n` +
          `electron: ${process.versions.electron}  chrome: ${process.versions.chrome}\n` +
          `platform: ${process.platform} ${process.arch}  win: ${os.release()}\n` +
          `args: ${JSON.stringify(process.argv.slice(1))}\n`
      );
    }
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`);
    if (process.env.KOUBO_VERBOSE) console.log(msg);
  } catch {}
}

log('main.js 已加载');

const serverOnly = process.argv.includes('--server-only');
const argPort = (() => {
  const i = process.argv.indexOf('--port');
  return i >= 0 ? Number(process.argv[i + 1]) || 0 : 0;
})();

let mainWindow = null;
let appServer = null;
let serverPort = 0;
const token = require('crypto').randomBytes(16).toString('hex');

app.setName('口播配音');
app.setPath('userData', appDataDir);
log('userData = ' + appDataDir);

function dataDir() {
  const dir = path.join(appDataDir, 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const { AppServer } = require('../server/server');
log('server 模块已加载');

function fail(title, err) {
  const text = err && err.stack ? err.stack : String(err);
  log('致命错误: ' + text);
  try {
    dialog.showErrorBox(title, text);
  } catch {}
}

async function startServer() {
  appServer = new AppServer({
    dataDir: dataDir(),
    webDir: path.join(__dirname, '..', 'web'),
    token,
    pickFolder: async () => {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '选择导出文件夹',
        properties: ['openDirectory', 'createDirectory']
      });
      if (r.canceled || !r.filePaths.length) return '';
      return r.filePaths[0];
    }
  });
  log('AppServer 已创建');
  const { port } = await appServer.listen(argPort);
  serverPort = port;
  log('本地服务已启动 127.0.0.1:' + port);
  return port;
}

function buildMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        {
          label: '打开导出目录',
          click: () => {
            const dir =
              (appServer && appServer.store.settings.exportDir) ||
              path.join(appDataDir, 'data', 'export');
            fs.mkdirSync(dir, { recursive: true });
            shell.openPath(dir);
          }
        },
        { label: '打开日志文件', click: () => shell.openPath(LOG_FILE) },
        { type: 'separator' },
        { role: 'quit', label: '退出' }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '刷新' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' }
      ]
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '关于 口播配音',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: '关于',
              message: '口播配音 v' + app.getVersion(),
              detail:
                `基于 MiniMax 语音大模型\n` +
                `数据目录：${dataDir()}\n` +
                `本地服务端口：${serverPort}\n` +
                `日志文件：${LOG_FILE}\n\n` +
                `API Key 使用 Windows 数据保护接口加密保存在本机。`
            });
          }
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  const port = await startServer();

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#0d0f14',
    title: '口播配音',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  log('窗口已创建');

  mainWindow.once('ready-to-show', () => {
    log('ready-to-show，显示窗口');
    mainWindow.show();
  });

  // 兜底：某些机器上 ready-to-show 可能永远不触发（页面没画出来），
  // 那就强制把窗口显示出来，至少让用户看到界面/错误，而不是"双击没反应"
  const forceShow = setTimeout(() => {
    if (mainWindow && !mainWindow.isVisible()) {
      log('ready-to-show 超时，强制显示窗口');
      try {
        mainWindow.show();
      } catch (e) {
        log('强制显示失败: ' + e.message);
      }
    }
  }, 6000);
  mainWindow.on('closed', () => clearTimeout(forceShow));

  mainWindow.webContents.on('did-finish-load', () => log('页面加载完成'));
  mainWindow.webContents.on('did-fail-load', (e, code, desc, url) => {
    log(`页面加载失败 ${code} ${desc} ${url}`);
    dialog.showErrorBox('界面加载失败', `无法打开 http://127.0.0.1:${port}/\n\n${code} ${desc}`);
  });
  mainWindow.webContents.on('render-process-gone', (e, d) => log('渲染进程结束: ' + JSON.stringify(d)));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}/`);
  log('开始加载界面 http://127.0.0.1:' + port + '/');

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  buildMenu();
}

const gotLock = serverOnly ? true : app.requestSingleInstanceLock();
log('单实例锁: ' + gotLock);
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    log('app ready');
    try {
      if (serverOnly) {
        const port = await startServer();
        fs.writeFileSync(
          path.join(os.tmpdir(), 'koubo-server.json'),
          JSON.stringify({ port, token, dataDir: dataDir(), pid: process.pid })
        );
        setInterval(() => {}, 1 << 30);
        return;
      }
      await createWindow();
    } catch (e) {
      fail('启动失败', e);
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    if (serverOnly) return;
    if (appServer && appServer.store) appServer.store.flush();
    app.quit();
  });
}

app.on('before-quit', () => {
  if (appServer && appServer.store) appServer.store.flush();
  log('退出');
});

process.on('uncaughtException', (e) => {
  log('uncaughtException: ' + (e && e.stack ? e.stack : e));
  try {
    fs.appendFileSync(
      path.join(os.tmpdir(), 'koubo-error.log'),
      `[${new Date().toISOString()}] ${e && e.stack}\n`
    );
  } catch {}
});
