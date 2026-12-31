'use strict';
/**
 * 给已打包的 Electron exe 写入图标与版本信息（使用 resedit，纯 JS，无需签名工具）
 * 用法: node scripts/apply-icon.js <exe> <ico>
 */
const fs = require('fs');
const path = require('path');
const { NtExecutable, NtExecutableResource, Resource, Data } = require('resedit');

const exePath = process.argv[2];
const icoPath = process.argv[3];
const version = '1.0.0';

if (!exePath || !fs.existsSync(exePath)) {
  console.error('exe 不存在: ' + exePath);
  process.exit(1);
}

const backup = exePath + '.bak';
if (!fs.existsSync(backup)) fs.copyFileSync(exePath, backup);

const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = NtExecutableResource.from(exe);

// 图标
const iconFile = Data.IconFile.from(fs.readFileSync(icoPath));
Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  1,
  1033,
  iconFile.icons.map((i) => i.data)
);

// 版本信息（可选，接口随版本变化，失败不影响图标）
try {
  const viList = Resource.VersionInfo.fromEntries(res.entries);
  if (viList.length) {
    const vi = viList[0];
    vi.setStringValues({ lang: 1033, codepage: 1200 }, {
      CompanyName: '口播配音',
      FileDescription: '口播配音 - 文字转语音工作台',
      FileVersion: version,
      InternalName: 'koubo-tts',
      OriginalFilename: path.basename(exePath),
      ProductName: '口播配音',
      ProductVersion: version
    });
    vi.setFileVersion(version);
    vi.setProductVersion(version);
    vi.outputToResourceEntries(res.entries);
  }
} catch (e) {
  console.warn('版本信息写入跳过:', e.message);
}

res.outputResource(exe);
const out = Buffer.from(exe.generate());
fs.writeFileSync(exePath, out);

// 复核：重新读取，确认结构与图标存在
const check = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const checkRes = NtExecutableResource.from(check);
const groups = Resource.IconGroupEntry.fromEntries(checkRes.entries);
const vis = Resource.VersionInfo.fromEntries(checkRes.entries);
console.log(
  JSON.stringify({
    size: out.length,
    iconGroups: groups.length,
    iconsInGroup: groups[0] ? groups[0].icons.length : 0,
    versionStrings: vis[0] ? vis[0].getStringValues({ lang: 1033, codepage: 1200 }) : null
  })
);
