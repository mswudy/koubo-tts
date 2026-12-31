'use strict';
/**
 * 本地 HTTP 服务：静态页面 + REST API
 * 仅监听 127.0.0.1，并用随机 token 防止其他网页跨站调用
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const crypto = require('crypto');
const { spawn } = require('child_process');

const { Store, uid } = require('./store');
const { SecretBox } = require('./secret');
const { Engine, hashText } = require('./engine');
const { MiniMaxClient, TtsError } = require('./minimax');
const { exportProject } = require('./export');
const catalog = require('./catalog');
const { countChars, estimateMs, splitText } = require('./text');
const mp3 = require('./mp3');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new TtsError('上传内容过大（上限 30MB）', { code: -1 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req, 4 * 1024 * 1024);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new TtsError('请求体不是合法 JSON', { code: -1 });
  }
}

function serveFile(res, file, req, contentType) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const type = contentType || MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    if (range && /^bytes=\d*-\d*$/.test(range)) {
      const [s, e] = range.replace('bytes=', '').split('-');
      const start = s ? parseInt(s, 10) : 0;
      const end = e ? Math.min(parseInt(e, 10), st.size - 1) : st.size - 1;
      if (start >= st.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Type': type,
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${st.size}`,
        'Accept-Ranges': 'bytes'
      });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(file).pipe(res);
  });
}

class AppServer {
  constructor({ dataDir, webDir, token, pickFolder }) {
    this.dataDir = dataDir;
    this.webDir = webDir;
    this.token = token;
    this.pickFolder = pickFolder || null;
    this.store = new Store(path.join(dataDir, 'db.json'));
    this.store.load();
    this.secrets = new SecretBox(dataDir);
    this.engine = new Engine({ store: this.store, secrets: this.secrets, dataDir });
    this.audioDir = path.join(dataDir, 'audio');
    this.sampleDir = path.join(dataDir, 'samples');
    fs.mkdirSync(this.audioDir, { recursive: true });
    fs.mkdirSync(this.sampleDir, { recursive: true });
    this._ensureProject();
  }

  _ensureProject() {
    if (!this.store.data.projects.length) {
      const p = {
        id: uid('prj_'),
        name: '未命名项目',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        segments: []
      };
      this.store.data.projects.unshift(p);
      this.store.data.activeProjectId = p.id;
      this.store.flush();
    }
    if (!this.store.data.activeProjectId) {
      this.store.data.activeProjectId = this.store.data.projects[0].id;
    }
  }

  client() {
    const key = this.secrets.get('minimax_api_key');
    return new MiniMaxClient({ apiKey: key, endpoint: this.store.settings.endpoint });
  }

  safeSettings() {
    const s = this.store.settings;
    return {
      ...s,
      hasApiKey: this.secrets.has('minimax_api_key'),
      apiKeyMask: this.secrets.mask('minimax_api_key'),
      keyStorage: this.secrets.method(),
      dataDir: this.dataDir
    };
  }

  /** 合并系统音色与本项目克隆音色 */
  async voiceList(force = false) {
    let remote = null;
    let remoteError = '';
    try {
      const c = this.client();
      remote = await c.listVoices(force);
    } catch (e) {
      remoteError = e.message;
    }
    const local = this.store.data.voices || [];
    const system = remote ? remote.system : [];
    const remoteClones = remote ? remote.cloned : [];
    const cloned = [];
    const seen = new Set();
    for (const v of local) {
      cloned.push({
        id: v.providerVoiceId,
        name: v.name,
        lang: v.lang,
        createdAt: v.createdAt,
        origin: 'local',
        demo: v.demoAudio || ''
      });
      seen.add(v.providerVoiceId);
    }
    for (const v of remoteClones) {
      if (seen.has(v.providerVoiceId)) continue;
      cloned.push({
        id: v.providerVoiceId,
        name: v.name || v.providerVoiceId,
        lang: 'zh',
        origin: 'account',
        demo: ''
      });
    }
    // 把账号里存在但本地没记录的克隆音色补进本地库，方便统一管理
    for (const v of remoteClones) {
      if (!local.find((l) => l.providerVoiceId === v.providerVoiceId)) {
        local.push({
          id: uid('v_'),
          providerVoiceId: v.providerVoiceId,
          name: v.name || v.providerVoiceId,
          lang: 'zh',
          kind: 'cloned',
          createdAt: Date.now(),
          origin: 'account'
        });
      }
    }
    if (remote) this.store.touch();
    return { system, cloned, remoteError, local };
  }

  async route(req, res, pathname, query) {
    const method = req.method.toUpperCase();

    // ---------- 基础 ----------
    if (pathname === '/api/health') return json(res, 200, { ok: true });
    if (pathname === '/api/bootstrap') {
      const withVoices = query.voices !== '0';
      const voices = withVoices ? await this.voiceList(false) : null;
      return json(res, 200, {
        settings: this.safeSettings(),
        projects: this.store.data.projects,
        activeProjectId: this.store.data.activeProjectId,
        voices,
        stats: this.store.data.stats,
        history: this.store.data.history.slice(0, 50),
        catalog: {
          languages: catalog.LANGUAGES,
          models: catalog.MODEL_LIST,
          emotions: catalog.EMOTIONS
        },
        version: require('../package.json').version
      });
    }

    // ---------- 设置 ----------
    if (pathname === '/api/settings' && (method === 'PUT' || method === 'POST')) {
      const body = await readJson(req);
      const s = this.store.settings;
      const allow = [
        'endpoint', 'model', 'defaultLanguage', 'defaultVoice', 'defaultSpeed',
        'defaultVolume', 'defaultPitch', 'exportDir', 'autoPlay', 'chunkChars'
      ];
      for (const k of allow) {
        if (body[k] !== undefined) s[k] = body[k];
      }
      if (body.apiKey !== undefined && body.apiKey !== null) {
        const v = String(body.apiKey).trim();
        if (v === '') this.secrets.set('minimax_api_key', '');
        else if (!v.includes('••')) this.secrets.set('minimax_api_key', v);
      }
      this.store.touch();
      this.store.flush();
      return json(res, 200, { ok: true, settings: this.safeSettings() });
    }

    if (pathname === '/api/settings/test' && method === 'POST') {
      const body = await readJson(req);
      const key = (body.apiKey && !String(body.apiKey).includes('••'))
        ? String(body.apiKey).trim()
        : this.secrets.get('minimax_api_key');
      const c = new MiniMaxClient({ apiKey: key, endpoint: body.endpoint || this.store.settings.endpoint });
      try {
        const t0 = Date.now();
        const v = await c.listVoices(true);
        return json(res, 200, {
          ok: true,
          success: true,
          message: `连接成功，账号下共 ${v.system.length} 个系统音色、${v.cloned.length} 个克隆音色（${Date.now() - t0}ms）`
        });
      } catch (e) {
        return json(res, 200, { ok: true, success: false, message: e.message });
      }
    }

    // ---------- 音色 ----------
    if (pathname === '/api/voices' && method === 'GET') {
      const v = await this.voiceList(query.force === '1');
      return json(res, 200, v);
    }

    if (pathname === '/api/voices/clone' && method === 'POST') {
      const name = (query.name || '').trim() || '我的音色';
      const filename = query.filename || 'sample.mp3';
      const mime = query.mime || 'audio/mpeg';
      const buf = await readBody(req, 30 * 1024 * 1024);
      if (buf.length < 1024) throw new TtsError('样本文件太小或为空', { code: -1 });
      const c = this.client();
      const demoText = '你好，这是克隆后的试听效果，希望你喜欢这个声音。';
      const r = await c.clone({ buffer: buf, filename, mime, demoText });
      const sampleName = `${r.voiceId}${path.extname(filename) || '.mp3'}`;
      fs.writeFileSync(path.join(this.sampleDir, sampleName), buf);
      const rec = {
        id: uid('v_'),
        providerVoiceId: r.voiceId,
        name,
        lang: 'zh',
        kind: 'cloned',
        createdAt: Date.now(),
        sampleFile: sampleName,
        demoAudio: r.demoAudio,
        bytes: buf.length
      };
      this.store.data.voices.push(rec);
      this.store.touch();
      return json(res, 200, { ok: true, voice: rec, demoAudio: r.demoAudio });
    }

    if (pathname.startsWith('/api/voices/') && method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/voices/'.length));
      const rec = this.store.data.voices.find((v) => v.id === id || v.providerVoiceId === id);
      if (!rec) throw new TtsError('音色不存在', { code: -1 });
      let remoteDeleted = false;
      try {
        await this.client().deleteVoice(rec.providerVoiceId);
        remoteDeleted = true;
      } catch (e) {
        // 账号里可能已经不存在了，本地照样删掉
        if (e.code === 1033 || e.code === 2013) remoteDeleted = true;
        else throw e;
      }
      this.store.data.voices = this.store.data.voices.filter((v) => v !== rec);
      this.store.touch();
      return json(res, 200, { ok: true, remoteDeleted });
    }

    if (pathname === '/api/voices/preview' && method === 'POST') {
      const body = await readJson(req);
      const text = String(body.text || '你好，这是音色试听。').slice(0, 300);
      const lang = catalog.languageById(body.language || this.store.settings.defaultLanguage);
      const c = this.client();
      const r = await c.synth({
        text,
        voiceId: body.voiceId,
        model: this.store.settings.model,
        language: lang.boost,
        speed: body.speed || 1,
        volume: 1,
        pitch: 0,
        emotion: body.emotion || '',
        withSubtitle: false
      });
      const name = `preview-${Date.now()}.mp3`;
      fs.writeFileSync(path.join(this.audioDir, name), r.audio);
      this.store.recordUsage(r.usageChars, 0, true);
      return json(res, 200, { ok: true, url: `/api/audio/${name}`, durationMs: r.durationMs });
    }

    // ---------- 项目 ----------
    if (pathname === '/api/projects' && method === 'POST') {
      const body = await readJson(req);
      const p = {
        id: uid('prj_'),
        name: (body.name || '未命名项目').slice(0, 60),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        defaultVoice: body.defaultVoice || '',
        segments: []
      };
      this.store.data.projects.unshift(p);
      this.store.touch();
      return json(res, 200, { ok: true, project: p });
    }

    const mProj = pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (mProj) {
      const p = this.store.project(mProj[1]);
      if (!p) throw new TtsError('项目不存在', { code: -1 });
      if (method === 'PATCH') {
        const body = await readJson(req);
        if (body.name !== undefined) p.name = String(body.name).slice(0, 60);
        if (body.defaultVoice !== undefined) p.defaultVoice = body.defaultVoice;
        p.updatedAt = Date.now();
        this.store.touch();
        return json(res, 200, { ok: true, project: p });
      }
      if (method === 'DELETE') {
        this.store.data.projects = this.store.data.projects.filter((x) => x !== p);
        if (this.store.data.activeProjectId === p.id) {
          this.store.data.activeProjectId = (this.store.data.projects[0] || {}).id || '';
        }
        this._ensureProject();
        this.store.touch();
        return json(res, 200, { ok: true });
      }
      if (method === 'GET') return json(res, 200, { ok: true, project: p });
    }

    // 切换当前项目
    if (pathname === '/api/active-project' && method === 'POST') {
      const body = await readJson(req);
      if (this.store.project(body.id)) {
        this.store.data.activeProjectId = body.id;
        this.store.touch();
      }
      return json(res, 200, { ok: true });
    }

    const mSeg = pathname.match(/^\/api\/projects\/([^/]+)\/segments$/);
    if (mSeg && method === 'POST') {
      const p = this.store.project(mSeg[1]);
      if (!p) throw new TtsError('项目不存在', { code: -1 });
      const body = await readJson(req);
      const seg = {
        id: uid('seg_'),
        text: String(body.text || ''),
        voiceId: body.voiceId || p.defaultVoice || this.store.settings.defaultVoice,
        language: body.language || p.language || this.store.settings.defaultLanguage,
        speed: body.speed != null ? body.speed : this.store.settings.defaultSpeed,
        volume: body.volume != null ? body.volume : this.store.settings.defaultVolume,
        pitch: body.pitch != null ? body.pitch : this.store.settings.defaultPitch,
        emotion: body.emotion || '',
        status: 'idle',
        audioFile: '',
        durationMs: 0,
        error: ''
      };
      const idx = body.index === undefined ? p.segments.length : Number(body.index);
      p.segments.splice(Math.max(0, Math.min(idx, p.segments.length)), 0, seg);
      p.updatedAt = Date.now();
      this.store.touch();
      return json(res, 200, { ok: true, segment: seg });
    }

    const mSegId = pathname.match(/^\/api\/projects\/([^/]+)\/segments\/([^/]+)$/);
    if (mSegId) {
      const p = this.store.project(mSegId[1]);
      if (!p) throw new TtsError('项目不存在', { code: -1 });
      const idx = p.segments.findIndex((s) => s.id === mSegId[2]);
      if (idx < 0) throw new TtsError('段落不存在', { code: -1 });
      const seg = p.segments[idx];
      if (method === 'PATCH') {
        const body = await readJson(req);
        const fields = ['text', 'voiceId', 'language', 'speed', 'volume', 'pitch', 'emotion'];
        for (const f of fields) {
          if (body[f] !== undefined) seg[f] = body[f];
        }
        if (body.text !== undefined && seg.textHash && seg.textHash !== hashText(seg.text)) {
          seg.status = 'stale';
        }
        p.updatedAt = Date.now();
        this.store.touch();
        return json(res, 200, { ok: true, segment: seg });
      }
      if (method === 'DELETE') {
        if (seg.audioFile) {
          try { fs.unlinkSync(path.join(this.audioDir, seg.audioFile)); } catch {}
        }
        p.segments.splice(idx, 1);
        p.updatedAt = Date.now();
        this.store.touch();
        return json(res, 200, { ok: true });
      }
    }

    if (pathname.match(/^\/api\/projects\/[^/]+\/reorder$/) && method === 'POST') {
      const pid = pathname.split('/')[3];
      const p = this.store.project(pid);
      if (!p) throw new TtsError('项目不存在', { code: -1 });
      const body = await readJson(req);
      const map = new Map(p.segments.map((s) => [s.id, s]));
      const next = (body.ids || []).map((id) => map.get(id)).filter(Boolean);
      for (const s of p.segments) if (!next.includes(s)) next.push(s);
      p.segments = next;
      this.store.touch();
      return json(res, 200, { ok: true, project: p });
    }

    // 按空行/换行拆分成多段
    if (pathname.match(/^\/api\/projects\/[^/]+\/import-text$/) && method === 'POST') {
      const pid = pathname.split('/')[3];
      const p = this.store.project(pid);
      if (!p) throw new TtsError('项目不存在', { code: -1 });
      const body = await readJson(req);
      const raw = String(body.text || '').replace(/\r/g, '');
      const mode = body.mode || 'paragraph';
      let parts = [];
      if (mode === 'paragraph') parts = raw.split(/\n\s*\n+/);
      else if (mode === 'line') parts = raw.split(/\n+/);
      else if (mode === 'sentence') parts = raw.split(/(?<=[。！？!?])/);
      else parts = [raw];
      parts = parts.map((t) => t.trim()).filter(Boolean);
      const created = parts.map((text) => ({
        id: uid('seg_'),
        text,
        voiceId: p.defaultVoice || this.store.settings.defaultVoice,
        language: p.language || this.store.settings.defaultLanguage,
        speed: this.store.settings.defaultSpeed,
        volume: this.store.settings.defaultVolume,
        pitch: this.store.settings.defaultPitch,
        emotion: '',
        status: 'idle',
        audioFile: '',
        durationMs: 0,
        error: ''
      }));
      p.segments = p.segments.concat(created);
      p.updatedAt = Date.now();
      this.store.touch();
      return json(res, 200, { ok: true, added: created.length, project: p });
    }

    // ---------- 生成 ----------
    if (pathname.match(/^\/api\/projects\/[^/]+\/generate$/) && method === 'POST') {
      const pid = pathname.split('/')[3];
      const body = await readJson(req);
      const job = this.engine.createJob(pid, body.segmentIds || null);
      return json(res, 200, { ok: true, job });
    }

    if (pathname.match(/^\/api\/jobs\/[^/]+\/cancel$/) && method === 'POST') {
      const id = pathname.split('/')[3];
      const ok = this.engine.cancelJob(id);
      return json(res, 200, { ok });
    }

    const mJob = pathname.match(/^\/api\/jobs\/([^/]+)$/);
    if (mJob && method === 'GET') {
      const j = this.engine.getJob(mJob[1]);
      if (!j) throw new TtsError('任务不存在或已结束太久', { code: -1 });
      return json(res, 200, { ok: true, job: j });
    }

    // ---------- 导出 ----------
    if (pathname.match(/^\/api\/projects\/[^/]+\/export$/) && method === 'POST') {
      const pid = pathname.split('/')[3];
      const p = this.store.project(pid);
      if (!p) throw new TtsError('项目不存在', { code: -1 });
      const body = await readJson(req);
      let dir = body.dir || this.store.settings.exportDir || path.join(this.dataDir, 'export');
      const r = exportProject({
        project: p,
        audioDir: this.audioDir,
        exportDir: dir,
        mode: body.mode || 'merged'
      });
      return json(res, 200, { ok: true, ...r });
    }

    if (pathname === '/api/pick-folder' && method === 'POST') {
      if (!this.pickFolder) throw new TtsError('当前环境不支持选择文件夹', { code: -1 });
      const dir = await this.pickFolder();
      if (dir) {
        this.store.settings.exportDir = dir;
        this.store.flush();
      }
      return json(res, 200, { ok: true, dir: dir || '' });
    }

    if (pathname === '/api/open-folder' && method === 'POST') {
      const body = await readJson(req);
      const dir = String(body.dir || this.dataDir);
      const resolved = path.resolve(dir);
      const allowed =
        resolved.startsWith(path.resolve(this.dataDir)) ||
        resolved.startsWith(path.resolve(this.store.settings.exportDir || this.dataDir));
      if (!allowed) throw new TtsError('不允许打开该目录', { code: -1 });
      spawn('explorer.exe', [resolved], { detached: true, stdio: 'ignore' }).unref();
      return json(res, 200, { ok: true });
    }

    // ---------- 音频 / 统计 ----------
    const mAudio = pathname.match(/^\/api\/audio\/([^/]+)$/);
    if (mAudio && method === 'GET') {
      const name = path.basename(decodeURIComponent(mAudio[1]));
      if (name.startsWith('preview-')) {
        return serveFile(res, path.join(this.audioDir, name), req, 'audio/mpeg');
      }
      return serveFile(res, path.join(this.audioDir, name), req, 'audio/mpeg');
    }

    if (pathname === '/api/stats' && method === 'GET') {
      return json(res, 200, {
        ok: true,
        stats: this.store.data.stats,
        history: this.store.data.history.slice(0, 100),
        audioCount: fs.readdirSync(this.audioDir).length
      });
    }

    if (pathname === '/api/mp3-info' && method === 'POST') {
      const body = await readJson(req);
      const name = path.basename(body.file || '');
      const info = mp3.analyze(fs.readFileSync(path.join(this.audioDir, name)));
      return json(res, 200, { ok: true, info });
    }

    throw new TtsError(`未知接口 ${pathname}`, { code: 404 });
  }

  handler() {
    return async (req, res) => {
      let parsed;
      try {
        parsed = url.parse(req.url, true);
        const pathname = decodeURIComponent(parsed.pathname);
        if (pathname.startsWith('/api/')) {
          const isAudio = pathname.startsWith('/api/audio/');
          const token = req.headers['x-token'] || parsed.query.t;
          if (!isAudio && token !== this.token) {
            return json(res, 401, { ok: false, error: 'unauthorized' });
          }
          await this.route(req, res, pathname, parsed.query);
          return;
        }
        // 静态文件
        let rel = pathname === '/' ? '/index.html' : pathname;
        const file = path.join(this.webDir, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
        if (!path.resolve(file).startsWith(path.resolve(this.webDir))) {
          res.writeHead(403);
          return res.end('Forbidden');
        }
        if (rel === '/index.html') {
          let html = fs.readFileSync(file, 'utf8');
          html = html.replace(
            '</head>',
            `<script>window.__TOKEN__=${JSON.stringify(this.token)};</script></head>`
          );
          res.writeHead(200, { 'Content-Type': MIME['.html'] });
          res.end(html);
          return;
        }
        serveFile(res, file, req);
      } catch (e) {
        const code = e instanceof TtsError && e.code === 404 ? 404 : 400;
        json(res, code, {
          ok: false,
          error: e.message || String(e),
          code: e.code || -1,
          hint: e.hint || '',
          retryable: !!e.retryable
        });
      }
    };
  }

  listen(port = 0) {
    const server = http.createServer(this.handler());
    server.keepAliveTimeout = 65000;
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        resolve({ server, port: addr.port });
      });
    });
  }
}

function newToken() {
  return crypto.randomBytes(16).toString('hex');
}

module.exports = { AppServer, newToken };
