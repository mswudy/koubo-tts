'use strict';
/** 用打包后解出来的代码起一个服务，验证 app.asar 内容真的能跑 */
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..', '_probe', 'app-extract');
const { AppServer, newToken } = require(path.join(root, 'server', 'server.js'));

const dataDir = path.join(__dirname, '..', '_probe', 'pkgdata');
fs.mkdirSync(dataDir, { recursive: true });
const token = 'pkgtest';

const app = new AppServer({
  dataDir,
  webDir: path.join(root, 'web'),
  token
});

app
  .listen(7801)
  .then(async ({ port }) => {
    const base = `http://127.0.0.1:${port}`;
    const html = await (await fetch(base + '/')).text();
    const health = await (await fetch(base + '/api/health', { headers: { 'X-Token': token } })).json();
    const boot = await (
      await fetch(base + '/api/bootstrap', { headers: { 'X-Token': token } })
    ).json();
    console.log(
      JSON.stringify(
        {
          port,
          htmlHasTitle: html.includes('<title>口播配音</title>'),
          tokenInjected: html.includes('window.__TOKEN__="pkgtest"'),
          health,
          projectCount: boot.projects.length,
          languageCount: boot.catalog.languages.length,
          voiceCount: boot.voices ? boot.voices.system.length : -1,
          settingsOk: typeof boot.settings.model === 'string'
        },
        null,
        2
      )
    );
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
