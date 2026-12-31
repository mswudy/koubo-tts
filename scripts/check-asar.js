'use strict';
/** 校验打包后的 app.asar 内容并解包，便于验证 */
const asar = require('@electron/asar');
const path = require('path');
const fs = require('fs');

const src = path.join(__dirname, '..', 'release', '口播配音', 'resources', 'app.asar');
const out = path.join(__dirname, '..', '_probe', 'app-extract');

if (!fs.existsSync(src)) {
  console.error('找不到 app.asar: ' + src);
  process.exit(1);
}

const files = asar.listPackage(src);
console.log('entries:', files.length);
console.log(files.filter((f) => !f.includes('node_modules')).join('\n'));

fs.rmSync(out, { recursive: true, force: true });
asar.extractAll(src, out);
console.log('\nextracted ->', out);

// 检查关键文件是否齐全
const need = ['electron/main.js', 'server/server.js', 'server/engine.js', 'web/index.html', 'web/js/app.js', 'build/icon.png', 'package.json'];
for (const n of need) {
  const ok = fs.existsSync(path.join(out, n));
  console.log((ok ? 'OK  ' : 'MISS') + ' ' + n);
}
