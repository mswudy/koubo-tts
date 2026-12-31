'use strict';
/**
 * 首次运行预置：把 API Key 写进正式数据目录（%APPDATA%\口播配音\data），并建一个示例项目
 * 仅在本机执行一次，方便打包后直接可用
 */
const path = require('path');
const fs = require('fs');
const os = require('os');

const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const dataDir = path.join(appData, '口播配音', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const { Store, uid } = require('../server/store');
const { SecretBox } = require('../server/secret');

const store = new Store(path.join(dataDir, 'db.json'));
store.load();
const box = new SecretBox(dataDir);

const key = process.argv[2];
if (!key) {
  console.error('用法: node scripts/seed-profile.js <api-key>');
  process.exit(1);
}
box.set('minimax_api_key', key);
console.log('key storage:', box.method(), 'readback ok:', box.get('minimax_api_key') === key);

if (!store.data.projects.length) {
  const seg = (text, lang) => ({
    id: uid('seg_'),
    text,
    voiceId: store.settings.defaultVoice,
    language: lang || 'zh',
    speed: 1,
    volume: 1,
    pitch: 0,
    emotion: '',
    status: 'idle',
    audioFile: '',
    durationMs: 0,
    error: ''
  });
  store.data.projects.unshift({
    id: uid('prj_'),
    name: '示例项目',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    segments: [
      seg('大家好，欢迎使用口播配音。这是一个示例段落，你可以直接改成自己的文案。'),
      seg('每一段都可以单独选择音色、语言和语速，改完点生成就行。'),
      seg('全部生成完之后，点右上角导出，就能拿到合并好的 MP3 和字幕文件。')
    ]
  });
  store.data.activeProjectId = store.data.projects[0].id;
}
store.touch();
store.flush();
console.log('data dir:', dataDir);
console.log('projects:', store.data.projects.map((p) => p.name).join(', '));
