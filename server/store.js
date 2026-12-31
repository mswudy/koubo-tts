'use strict';
const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  endpoint: 'https://api.minimaxi.com',
  model: 'speech-2.6-hd',
  defaultLanguage: 'zh',
  defaultVoice: 'male-qn-qingse',
  defaultSpeed: 1,
  defaultVolume: 1,
  defaultPitch: 0,
  exportDir: '',
  autoPlay: true,
  chunkChars: 1800
};

function uid(prefix = '') {
  const s = Math.random().toString(36).slice(2, 8) + Date.now().toString(36);
  return prefix + s;
}

class Store {
  constructor(file) {
    this.file = file;
    this.data = null;
    this._timer = null;
    this._dirty = false;
  }

  load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      this.data = JSON.parse(raw);
    } catch {
      this.data = null;
    }
    if (!this.data || typeof this.data !== 'object') this.data = {};
    const d = this.data;
    d.version = 1;
    d.settings = Object.assign({}, DEFAULT_SETTINGS, d.settings || {});
    d.projects = Array.isArray(d.projects) ? d.projects : [];
    d.voices = Array.isArray(d.voices) ? d.voices : [];
    d.history = Array.isArray(d.history) ? d.history : [];
    d.stats = Object.assign({ totalChars: 0, totalRequests: 0, byDay: {} }, d.stats || {});
    for (const p of d.projects) {
      p.segments = Array.isArray(p.segments) ? p.segments : [];
      for (const s of p.segments) {
        if (!s.id) s.id = uid('seg_');
        if (!s.status) s.status = 'idle';
      }
    }
    return d;
  }

  /** 合并式保存，100ms 内多次修改只落盘一次 */
  touch() {
    this._dirty = true;
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this.flush();
    }, 120);
  }

  flush() {
    if (!this._dirty) return;
    this._dirty = false;
    const dir = path.dirname(this.file);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1), 'utf8');
    try {
      fs.renameSync(tmp, this.file);
    } catch {
      fs.copyFileSync(tmp, this.file);
      try { fs.unlinkSync(tmp); } catch {}
    }
  }

  get settings() {
    return this.data.settings;
  }

  project(id) {
    return this.data.projects.find((p) => p.id === id) || null;
  }

  segment(projectId, segmentId) {
    const p = this.project(projectId);
    if (!p) return null;
    return p.segments.find((s) => s.id === segmentId) || null;
  }

  recordUsage(chars, ms, ok) {
    const st = this.data.stats;
    st.totalChars += chars || 0;
    st.totalRequests += 1;
    const day = new Date().toISOString().slice(0, 10);
    if (!st.byDay[day]) st.byDay[day] = { chars: 0, requests: 0, ms: 0 };
    st.byDay[day].chars += chars || 0;
    st.byDay[day].requests += 1;
    st.byDay[day].ms += ms || 0;
    this.touch();
  }
}

module.exports = { Store, DEFAULT_SETTINGS, uid };
