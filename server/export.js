'use strict';
/** 导出：合并整篇 MP3 + SRT 字幕 + 分段文件 */
const fs = require('fs');
const path = require('path');
const mp3 = require('./mp3');

function sanitize(name) {
  const s = String(name || '未命名')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\r?\n/g, ' ')
    .trim()
    .slice(0, 60);
  return s || '未命名';
}

function pad(n, w = 2) {
  return String(n).padStart(w, '0');
}

function srtTime(ms) {
  const total = Math.max(0, Math.round(ms));
  const h = Math.floor(total / 3600000);
  const m = Math.floor((total % 3600000) / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const z = total % 1000;
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(z, 3)}`;
}

/** 段落时间轴 → SRT 文本 */
function buildSrt(items) {
  const lines = [];
  let idx = 1;
  for (const { segment, offsetMs } of items) {
    const cues =
      segment.cues && segment.cues.length
        ? segment.cues
        : [{ text: segment.text, startMs: 0, endMs: segment.durationMs || 0 }];
    for (const c of cues) {
      const text = String(c.text || '')
        .replace(/\r/g, '')
        .split('\n')
        .filter(Boolean)
        .join('\n');
      if (!text.trim()) continue;
      lines.push(String(idx++));
      lines.push(`${srtTime(offsetMs + (c.startMs || 0))} --> ${srtTime(offsetMs + (c.endMs || 0))}`);
      lines.push(text);
      lines.push('');
    }
  }
  return lines.join('\r\n');
}

/**
 * @param {object} o
 * @param {object} o.project
 * @param {string} o.audioDir   段落音频所在目录
 * @param {string} o.exportDir  导出目录
 * @param {'merged'|'split'|'both'} o.mode
 */
function exportProject({ project, audioDir, exportDir, mode = 'merged' }) {
  const all = project.segments || [];
  const items = [];
  let offset = 0;
  for (const s of all) {
    if (s.audioFile && s.status === 'done') {
      items.push({ segment: s, offsetMs: offset });
      offset += s.durationMs || 0;
    }
  }
  if (!items.length) throw new Error('还没有生成任何音频，无法导出');

  fs.mkdirSync(exportDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const base = `${sanitize(project.name)}-${stamp}`;
  const files = [];
  const warnings = [];

  const readAudio = (seg) => {
    const p = path.join(audioDir, seg.audioFile);
    try {
      return fs.readFileSync(p);
    } catch {
      warnings.push(`音频文件缺失：${seg.audioFile}`);
      return null;
    }
  };

  if (mode === 'merged' || mode === 'both') {
    const buffers = items.map((it) => readAudio(it.segment)).filter(Boolean);
    if (buffers.length) {
      const merged = mp3.concat(buffers);
      const out = path.join(exportDir, `${base}.mp3`);
      fs.writeFileSync(out, merged);
      files.push(out);
      const info = mp3.analyze(merged);
      if (!info.frames) warnings.push('合并后的 MP3 结构异常，部分播放器可能无法播放');
      const expect = Math.round(offset / 1000);
      const actual = Math.round(info.durationMs / 1000);
      if (Math.abs(expect - actual) > 2) warnings.push(`时长核对偏差：预期 ${expect}s，实际 ${actual}s`);
    }
  }

  if (mode === 'merged' || mode === 'both') {
    const srt = buildSrt(items);
    if (srt.trim()) {
      const out = path.join(exportDir, `${base}.srt`);
      fs.writeFileSync(out, srt, 'utf8');
      files.push(out);
    }
  }

  if (mode === 'split' || mode === 'both') {
    const sub = path.join(exportDir, base);
    fs.mkdirSync(sub, { recursive: true });
    let i = 1;
    for (const it of items) {
      const src = path.join(audioDir, it.segment.audioFile);
      const dst = path.join(sub, `${pad(i++)}-${sanitize(it.segment.text.slice(0, 12))}.mp3`);
      try {
        fs.copyFileSync(src, dst);
        files.push(dst);
      } catch {
        warnings.push(`复制失败：${it.segment.audioFile}`);
      }
    }
  }

  return { dir: exportDir, files, durationMs: offset, warnings };
}

module.exports = { exportProject, buildSrt, srtTime, sanitize };
