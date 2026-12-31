'use strict';
/**
 * 合成引擎：单个段落 / 批量任务
 * 负责长文本切分、逐块合成、音频拼接、字幕时间轴合并、落盘与状态更新
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MiniMaxClient, TtsError } = require('./minimax');
const { splitText, countChars } = require('./text');
const mp3 = require('./mp3');
const { languageById } = require('./catalog');

const jobs = new Map();

function hashText(t) {
  return crypto.createHash('sha1').update(String(t || '')).digest('hex').slice(0, 16);
}

function uid(p = 'job_') {
  return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

class Engine {
  constructor({ store, secrets, dataDir }) {
    this.store = store;
    this.secrets = secrets;
    this.dataDir = dataDir;
    this.audioDir = path.join(dataDir, 'audio');
    fs.mkdirSync(this.audioDir, { recursive: true });
  }

  client() {
    const apiKey = this.secrets.get('minimax_api_key');
    return new MiniMaxClient({ apiKey, endpoint: this.store.settings.endpoint });
  }

  audioPath(name) {
    return path.join(this.audioDir, name);
  }

  /** 合成一个段落（含长文切分） */
  async generateSegment(project, segment, onProgress) {
    const st = this.store.settings;
    const lang = languageById(segment.language || st.defaultLanguage);
    const chunks = splitText(segment.text, Math.max(200, Number(st.chunkChars) || 1800));
    if (!chunks.length) throw new TtsError('这一段还没有文字', { code: -1 });
    const client = this.client();

    const buffers = [];
    let durationMs = 0;
    let chars = 0;
    const cues = [];

    for (let i = 0; i < chunks.length; i++) {
      if (onProgress) onProgress({ chunk: i + 1, chunks: chunks.length });
      const r = await client.synth({
        text: chunks[i],
        voiceId: segment.voiceId || st.defaultVoice,
        model: st.model,
        language: lang.boost,
        speed: segment.speed,
        volume: segment.volume,
        pitch: segment.pitch,
        emotion: segment.emotion,
        withSubtitle: true
      });
      buffers.push(r.audio);
      chars += r.usageChars;
      if (r.cues && r.cues.length) {
        for (const c of r.cues) {
          cues.push({ text: c.text, startMs: c.startMs + durationMs, endMs: c.endMs + durationMs });
        }
      }
      // 优先用帧解析出的真实时长，服务返回的长度作为兜底
      const parsed = mp3.analyze(r.audio);
      durationMs += parsed.durationMs || r.durationMs || 0;
    }

    const merged = buffers.length === 1 ? buffers[0] : mp3.concat(buffers);
    const name = `${segment.id}-${Date.now()}.mp3`;
    fs.writeFileSync(this.audioPath(name), merged);

    // 删掉旧文件
    if (segment.audioFile && segment.audioFile !== name) {
      try {
        fs.unlinkSync(this.audioPath(segment.audioFile));
      } catch {}
    }

    segment.audioFile = name;
    segment.durationMs = durationMs;
    segment.cues = cues.length ? cues : null;
    segment.chars = chars;
    segment.textHash = hashText(segment.text);
    segment.status = 'done';
    segment.error = '';
    segment.generatedAt = Date.now();
    segment.chunks = chunks.length;
    this.store.touch();
    return { durationMs, chars, cues: cues.length };
  }

  createJob(projectId, segmentIds) {
    const project = this.store.project(projectId);
    if (!project) throw new TtsError('项目不存在', { code: -1 });
    let targets = segmentIds && segmentIds.length
      ? segmentIds.map((id) => project.segments.find((s) => s.id === id)).filter(Boolean)
      : project.segments.slice();
    if (!targets.length) throw new TtsError('没有需要生成的段落', { code: -1 });

    const job = {
      id: uid(),
      projectId,
      status: 'running',
      total: targets.length,
      done: 0,
      failed: 0,
      current: '',
      chunk: 0,
      chunks: 0,
      startedAt: Date.now(),
      finishedAt: 0,
      error: '',
      cancelled: false,
      items: targets.map((s) => ({ segmentId: s.id, status: 'pending', error: '' }))
    };
    jobs.set(job.id, job);
    this._run(job, project, targets).catch((e) => {
      job.status = 'error';
      job.error = e.message;
      job.finishedAt = Date.now();
    });
    return job;
  }

  async _run(job, project, targets) {
    for (let i = 0; i < targets.length; i++) {
      if (job.cancelled) {
        job.status = 'cancelled';
        job.finishedAt = Date.now();
        return;
      }
      const seg = targets[i];
      const item = job.items[i];
      job.current = seg.id;
      item.status = 'running';
      seg.status = 'generating';
      seg.error = '';
      this.store.touch();
      const t0 = Date.now();
      try {
        await this.generateSegment(project, seg, ({ chunk, chunks }) => {
          job.chunk = chunk;
          job.chunks = chunks;
        });
        item.status = 'done';
        this.store.recordUsage(seg.chars || countChars(seg.text), Date.now() - t0, true);
        this.store.data.history.unshift({
          id: uid('h_'),
          at: Date.now(),
          projectId: project.id,
          segmentId: seg.id,
          chars: seg.chars,
          durationMs: seg.durationMs,
          model: this.store.settings.model,
          voiceId: seg.voiceId,
          ok: true
        });
      } catch (e) {
        seg.status = 'error';
        seg.error = e.message || String(e);
        item.status = 'error';
        item.error = seg.error;
        job.failed += 1;
        this.store.recordUsage(0, Date.now() - t0, false);
        this.store.data.history.unshift({
          id: uid('h_'),
          at: Date.now(),
          projectId: project.id,
          segmentId: seg.id,
          chars: 0,
          ok: false,
          error: seg.error
        });
        // 鉴权/余额这类错误，后面的段落也没必要继续
        if (e instanceof TtsError && [1004, 1008, 2049].includes(e.code)) {
          job.status = 'error';
          job.error = e.message;
          job.finishedAt = Date.now();
          this.store.touch();
          return;
        }
      }
      job.done += 1;
      this.store.touch();
    }
    if (this.store.data.history.length > 500) this.store.data.history.length = 500;
    job.status = job.failed === job.total ? 'error' : 'done';
    if (job.status === 'error') job.error = '全部段落生成失败';
    job.finishedAt = Date.now();
    this.store.touch();
  }

  cancelJob(id) {
    const j = jobs.get(id);
    if (!j) return false;
    j.cancelled = true;
    return true;
  }

  getJob(id) {
    return jobs.get(id) || null;
  }

  /** 清理一小时前结束的任务 */
  cleanup() {
    const now = Date.now();
    for (const [id, j] of jobs) {
      if (j.finishedAt && now - j.finishedAt > 3600 * 1000) jobs.delete(id);
    }
  }
}

module.exports = { Engine, hashText, jobs };
