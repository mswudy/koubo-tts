'use strict';
/** 文本工具：字数统计、长文切分、时长估算 */

const SENTENCE_END = /([。！？!?；;\n]|\.(?=\s|$))/;

function countChars(text) {
  return Array.from(String(text || '').replace(/\s/g, '')).length;
}

/** 中文口播大约每分钟 240～300 字，这里取 250 字/分钟 */
function estimateMs(text, speed = 1) {
  const chars = countChars(text) || 0;
  const rate = 250 * (Number(speed) || 1);
  return Math.round((chars / rate) * 60000);
}

/**
 * 把长文本切成不超过 max 个字符的小块，优先在句末切
 * 单句超长时退化为按逗号切，再不行硬切
 */
function splitText(text, max = 1800) {
  const src = String(text || '').trim();
  if (!src) return [];
  if (countChars(src) <= max) return [src];

  const out = [];
  // 先按句末标点切
  const sentences = [];
  let buf = '';
  for (const ch of src) {
    buf += ch;
    if (SENTENCE_END.test(ch)) {
      sentences.push(buf);
      buf = '';
    }
  }
  if (buf) sentences.push(buf);

  let cur = '';
  const flush = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = '';
  };
  for (let s of sentences) {
    if (countChars(s) > max) {
      // 单句过长，按逗号继续拆
      flush();
      const clauses = s.split(/(?<=[，,、])/);
      let c = '';
      for (const cl of clauses) {
        if (countChars(c + cl) > max && c) {
          out.push(c.trim());
          c = '';
        }
        if (countChars(cl) > max) {
          // 极端情况：硬切
          const chars = Array.from(cl);
          for (let i = 0; i < chars.length; i += max) {
            out.push(chars.slice(i, i + max).join('').trim());
          }
        } else {
          c += cl;
        }
      }
      if (c.trim()) out.push(c.trim());
      continue;
    }
    if (countChars(cur + s) > max) {
      flush();
      cur = s;
    } else {
      cur += s;
    }
  }
  flush();
  return out.filter(Boolean);
}

module.exports = { countChars, estimateMs, splitText };
