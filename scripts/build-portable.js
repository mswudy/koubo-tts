'use strict';
/**
 * 组装「浏览器窗口版」绿色包（不依赖 Electron，不包含任何密钥/数据）
 *
 *   node scripts/build-portable.js            只组装目录 release/口播配音-浏览器版
 *   node scripts/build-portable.js --zip      同时打成 release/口播配音-<版本>-win64.zip
 *
 * 内置运行时默认取当前执行脚本的 node.exe，可用环境变量 KOUBO_NODE 指定其它路径。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'release', '口播配音-浏览器版');
const APP = path.join(OUT, 'resources', 'app');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function copyDir(src, dst, skip = []) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (skip.includes(name)) continue;
    const s = path.join(src, name);
    const d = path.join(dst, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d, skip);
    else fs.copyFileSync(s, d);
  }
}

console.log('清理输出目录…');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(APP, { recursive: true });
fs.mkdirSync(path.join(OUT, 'runtime'), { recursive: true });

console.log('复制 server / web / build …');
copyDir(path.join(ROOT, 'server'), path.join(APP, 'server'));
copyDir(path.join(ROOT, 'web'), path.join(APP, 'web'));
copyDir(path.join(ROOT, 'build'), path.join(APP, 'build'), ['launchers']);
fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(APP, 'package.json'));

console.log('复制启动器与图标 …');
for (const f of fs.readdirSync(path.join(ROOT, 'build', 'launchers'))) {
  fs.copyFileSync(path.join(ROOT, 'build', 'launchers', f), path.join(OUT, f));
}
fs.copyFileSync(path.join(ROOT, 'build', 'logo.ico'), path.join(OUT, 'logo.ico'));

const nodeExe = process.env.KOUBO_NODE || process.execPath;
if (!/node\.exe$/i.test(nodeExe)) {
  console.error('内置运行时不是 node.exe：' + nodeExe + '\n请用 node 运行本脚本，或设置 KOUBO_NODE 指向 node.exe');
  process.exit(1);
}
fs.copyFileSync(nodeExe, path.join(OUT, 'runtime', 'node.exe'));
console.log('内置 Node 运行时：' + nodeExe);

// 安全兜底：包里绝不能带任何数据/密钥
const dataDir = path.join(APP, 'data');
if (fs.existsSync(dataDir)) fs.rmSync(dataDir, { recursive: true, force: true });

console.log('完成：' + OUT);

if (process.argv.includes('--zip')) {
  const zip = path.join(ROOT, 'release', `koubo-tts-${pkg.version}-win64.zip`);
  fs.rmSync(zip, { force: true });
  const ps = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${OUT}', '${zip}', [System.IO.Compression.CompressionLevel]::Optimal, $true)`;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'inherit' });
  console.log('已打包：' + zip + '（' + (fs.statSync(zip).size / 1048576).toFixed(1) + ' MB）');
}
