'use strict';
/**
 * 极简 MP3 工具：去掉 ID3 标签、解析帧、拼接、计算时长
 * 目的：在没有任何第三方库 / ffmpeg 的情况下合并多段音频并统计时长
 */

const BITRATE_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATE_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES = {
  1: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  25: [11025, 12000, 8000]
};

function stripId3(buf) {
  let start = 0;
  let end = buf.length;
  if (buf.length > 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    const size =
      ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
    const footer = buf[5] & 0x10 ? 10 : 0;
    start = 10 + size + footer;
    if (start > buf.length) start = buf.length;
  }
  if (end - start >= 128 && buf.toString('ascii', end - 128, end - 125) === 'TAG') end -= 128;
  return buf.subarray(start, end);
}

function parseFrameHeader(b, off) {
  if (off + 4 > b.length) return null;
  if (b[off] !== 0xff || (b[off + 1] & 0xe0) !== 0xe0) return null;
  const verBits = (b[off + 1] >> 3) & 0x03; // 3=MPEG1 2=MPEG2 0=MPEG2.5
  const layerBits = (b[off + 1] >> 1) & 0x03; // 1 = Layer III
  if (layerBits !== 1) return null;
  const version = verBits === 3 ? 1 : verBits === 2 ? 2 : 25;
  if (verBits === 1) return null;
  const brIdx = (b[off + 2] >> 4) & 0x0f;
  const srIdx = (b[off + 2] >> 2) & 0x03;
  if (brIdx === 0 || brIdx === 15 || srIdx === 3) return null;
  const padding = (b[off + 2] >> 1) & 0x01;
  const table = version === 1 ? BITRATE_V1_L3 : BITRATE_V2_L3;
  const bitrate = table[brIdx] * 1000;
  const sampleRate = SAMPLE_RATES[version][srIdx];
  const samples = version === 1 ? 1152 : 576;
  const frameLength = Math.floor((samples / 8) * bitrate / sampleRate) + padding;
  if (frameLength < 24) return null;
  return { version, bitrate, sampleRate, samples, frameLength, padding };
}

function analyze(buf) {
  const body = stripId3(buf);
  let off = 0;
  let frames = 0;
  let duration = 0;
  let sampleRate = 0;
  let bitrate = 0;
  let cbr = true;
  let junk = 0;
  while (off + 4 <= body.length) {
    const h = parseFrameHeader(body, off);
    if (!h) {
      off += 1;
      junk += 1;
      continue;
    }
    frames += 1;
    duration += h.samples / h.sampleRate;
    if (!sampleRate) {
      sampleRate = h.sampleRate;
      bitrate = h.bitrate;
    } else if (h.bitrate !== bitrate) {
      cbr = false;
    }
    off += h.frameLength;
  }
  return {
    frames,
    durationMs: Math.round(duration * 1000),
    sampleRate,
    bitrate,
    cbr,
    bytes: body.length,
    junk
  };
}

/** 依次拼接多段 MP3（同参数下等价于连续播放） */
function concat(buffers) {
  const parts = buffers.filter(Boolean).map(stripId3);
  if (!parts.length) return Buffer.alloc(0);
  return Buffer.concat(parts);
}

module.exports = { stripId3, analyze, concat, parseFrameHeader };
