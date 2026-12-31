'use strict';
/**
 * MiniMax 语音合成 / 声音克隆客户端
 * 文档：https://platform.minimaxi.com/document
 */
const { detectVoiceLang } = require('./catalog');

class TtsError extends Error {
  constructor(message, opts = {}) {
    super(message);
    this.name = 'TtsError';
    this.code = opts.code || 0;
    this.raw = opts.raw || '';
    this.retryable = !!opts.retryable;
    this.hint = opts.hint || '';
  }
}

const CODE_MESSAGE = {
  1000: '服务端未知错误',
  1001: '请求超时，请稍后重试',
  1002: '触发限流，请稍后重试',
  1004: 'API Key 无效或已过期，请到「设置」重新填写',
  1008: '账户余额不足，请到 MiniMax 控制台充值后重试',
  1013: '服务内部错误，请稍后重试',
  1026: '文本包含敏感内容，已被拦截',
  1027: '文本包含敏感内容，已被拦截',
  1033: '该音色暂不可用',
  2013: '请求参数不合法',
  2014: '音色 id 不合法',
  2037: '当前模型不支持该音色',
  2042: '请求频率超限',
  2049: 'API Key 鉴权失败'
};

const RETRYABLE = new Set([1000, 1001, 1002, 1013, 2042]);

function friendly(code, msg) {
  const base = CODE_MESSAGE[code];
  if (base) return base;
  return msg || `请求失败（错误码 ${code}）`;
}

function genVoiceId() {
  const t = Date.now().toString(36);
  const r = Math.random().toString(36).slice(2, 8);
  return `kv${t}${r}`.replace(/[^a-zA-Z0-9]/g, '').slice(0, 40);
}

class MiniMaxClient {
  constructor({ apiKey, endpoint = 'https://api.minimaxi.com', timeout = 180000 }) {
    if (!apiKey) {
      throw new TtsError('还没有填写 MiniMax API Key，请先到「设置」里填写', { code: 1004 });
    }
    this.apiKey = apiKey;
    this.endpoint = (endpoint || 'https://api.minimaxi.com').replace(/\/+$/, '');
    this.timeout = timeout;
    this._voicesCache = null;
    this._voicesAt = 0;
  }

  async _fetch(url, init = {}, timeout = this.timeout, retried = 0) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      if (res.status >= 500 && retried < 2) {
        clearTimeout(timer);
        await new Promise((r) => setTimeout(r, 800 * (retried + 1)));
        return this._fetch(url, init, timeout, retried + 1);
      }
      return res;
    } catch (e) {
      clearTimeout(timer);
      if (retried < 2) {
        await new Promise((r) => setTimeout(r, 800 * (retried + 1)));
        return this._fetch(url, init, timeout, retried + 1);
      }
      if (e.name === 'AbortError') {
        throw new TtsError('请求超时（服务器长时间无响应）', { code: 1001, retryable: true });
      }
      throw new TtsError(`网络连接失败：${e.message}`, { code: -1, retryable: true });
    } finally {
      clearTimeout(timer);
    }
  }

  async _postJson(path, body, timeout) {
    const res = await this._fetch(
      this.endpoint + path,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      },
      timeout
    );
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new TtsError(`服务返回了无法解析的内容（HTTP ${res.status}）`, {
        raw: text.slice(0, 300),
        code: res.status
      });
    }
    const br = json.base_resp || {};
    const code = br.status_code === undefined ? 0 : br.status_code;
    if (res.status === 401 || res.status === 403) {
      throw new TtsError('API Key 鉴权失败，请检查 Key 是否正确', { code: 1004, raw: text.slice(0, 300) });
    }
    if (code !== 0) {
      throw new TtsError(friendly(code, br.status_msg), {
        code,
        raw: text.slice(0, 300),
        retryable: RETRYABLE.has(code)
      });
    }
    return json;
  }

  /** 上传音频样本，返回 file_id */
  async uploadSample(buffer, filename, mime) {
    const form = new FormData();
    form.append('purpose', 'voice_clone');
    form.append('file', new Blob([buffer], { type: mime || 'audio/mpeg' }), filename || 'sample.mp3');
    const res = await this._fetch(this.endpoint + '/v1/files/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: form
    });
    const json = await res.json().catch(() => ({}));
    const code = json.base_resp ? json.base_resp.status_code : 0;
    if (code !== 0) {
      throw new TtsError(friendly(code, json.base_resp && json.base_resp.status_msg), {
        code,
        raw: JSON.stringify(json).slice(0, 300)
      });
    }
    if (!json.file || !json.file.file_id) {
      throw new TtsError('上传样本失败：未拿到 file_id', { raw: JSON.stringify(json).slice(0, 300) });
    }
    return json.file.file_id;
  }

  /**
   * 克隆音色
   * @returns {{voiceId, demoAudio, fileId}}
   */
  async clone({ buffer, filename, mime, demoText, model }) {
    const fileId = await this.uploadSample(buffer, filename, mime);
    const voiceId = genVoiceId();
    const json = await this._postJson('/v1/voice_clone', {
      file_id: fileId,
      voice_id: voiceId,
      text: (demoText || '你好，这是我的克隆音色，很高兴认识你。').slice(0, 200),
      model: model || 'speech-2.6-hd'
    });
    if (json.input_sensitive) {
      throw new TtsError('样本音频未通过合规检测，请更换一段清晰的人声录音', { code: 1026 });
    }
    return { voiceId, demoAudio: json.demo_audio || '', fileId };
  }

  /** 删除克隆音色 */
  async deleteVoice(voiceId) {
    const json = await this._postJson('/v1/delete_voice', {
      voice_type: 'voice_cloning',
      voice_id: voiceId
    });
    return json;
  }

  /** 账号下的全部音色（系统 + 克隆） */
  async listVoices(force = false) {
    if (!force && this._voicesCache && Date.now() - this._voicesAt < 10 * 60 * 1000) {
      return this._voicesCache;
    }
    const json = await this._postJson('/v1/get_voice', { voice_type: 'all' }, 30000);
    const systems = (json.system_voice || []).map((v) => ({
      providerVoiceId: v.voice_id,
      name: v.voice_name || v.voice_id,
      lang: detectVoiceLang(v.voice_id),
      kind: 'system'
    }));
    const clones = (json.voice_cloning || []).map((v) => ({
      providerVoiceId: v.voice_id,
      name: v.voice_name || v.voice_id,
      lang: 'zh',
      kind: 'cloned'
    }));
    this._voicesCache = { system: systems, cloned: clones };
    this._voicesAt = Date.now();
    return this._voicesCache;
  }

  /** 拉取字幕文件（句级时间轴） */
  async fetchSubtitle(url) {
    if (!url) return null;
    try {
      const res = await this._fetch(url, { method: 'GET' }, 30000);
      const arr = await res.json();
      if (!Array.isArray(arr)) return null;
      return arr.map((c) => ({
        text: c.text || c.pronounce_text || '',
        startMs: Math.round(c.time_begin || 0),
        endMs: Math.round(c.time_end || 0)
      }));
    } catch {
      return null;
    }
  }

  /**
   * 合成一段（不负责长文本切分）
   * @returns {{audio:Buffer, durationMs:number, usageChars:number, cues:Array|null}}
   */
  async synth({
    text,
    voiceId,
    model,
    language,
    speed = 1,
    volume = 1,
    pitch = 0,
    emotion = '',
    sampleRate = 32000,
    bitrate = 128000,
    format = 'mp3',
    withSubtitle = true
  }) {
    const voiceSetting = {
      voice_id: voiceId,
      speed: Number(speed) || 1,
      vol: Number(volume) || 1,
      pitch: Number(pitch) || 0
    };
    if (emotion) voiceSetting.emotion = emotion;

    const body = {
      model: model || 'speech-2.6-hd',
      text,
      stream: false,
      voice_setting: voiceSetting,
      audio_setting: {
        sample_rate: sampleRate,
        bitrate,
        format,
        channel: 1
      },
      language_boost: language || 'auto',
      subtitle_enable: !!withSubtitle,
      subtitle_type: 'sentence',
      output_format: 'hex'
    };

    const json = await this._postJson('/v1/t2a_v2', body);
    const hex = json.data && json.data.audio;
    if (!hex) throw new TtsError('合成失败：服务未返回音频数据', { code: -1 });
    const audio = Buffer.from(hex, 'hex');
    const info = json.extra_info || {};
    const cues = json.data.subtitle_file ? await this.fetchSubtitle(json.data.subtitle_file) : null;
    return {
      audio,
      durationMs: info.audio_length || 0,
      usageChars: info.usage_characters || text.length,
      cues,
      sampleRate: info.audio_sample_rate || sampleRate,
      raw: info
    };
  }
}

module.exports = { MiniMaxClient, TtsError, CODE_MESSAGE };
