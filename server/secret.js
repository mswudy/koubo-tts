'use strict';
/**
 * 密钥本地保护
 * 首选 Windows DPAPI（CurrentUser 作用域，只有当前 Windows 用户能解开）
 * 环境不支持时退化为 AES-256-GCM + 本机随机密钥文件
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

let dpapiOk = null;

function psEncoded(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function runPs(script) {
  const r = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', psEncoded(script)],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 }
  );
  if (r.status !== 0) throw new Error((r.stderr || 'powershell failed').trim());
  return (r.stdout || '').trim();
}

function dpapiEncrypt(text) {
  const b64 = Buffer.from(text, 'utf8').toString('base64');
  const out = runPs(
    `Add-Type -AssemblyName System.Security;` +
      `$b=[Convert]::FromBase64String('${b64}');` +
      `$p=[Security.Cryptography.ProtectedData]::Protect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);` +
      `[Convert]::ToBase64String($p)`
  );
  if (!out) throw new Error('empty dpapi output');
  return out;
}

function dpapiDecrypt(b64) {
  const out = runPs(
    `Add-Type -AssemblyName System.Security;` +
      `$p=[Convert]::FromBase64String('${b64}');` +
      `$d=[Security.Cryptography.ProtectedData]::Unprotect($p,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);` +
      `[Convert]::ToBase64String($d)`
  );
  if (!out) throw new Error('empty dpapi output');
  return Buffer.from(out, 'base64').toString('utf8');
}

function canUseDpapi() {
  if (dpapiOk !== null) return dpapiOk;
  if (process.platform !== 'win32') return (dpapiOk = false);
  try {
    dpapiOk = dpapiDecrypt(dpapiEncrypt('ping')) === 'ping';
  } catch {
    dpapiOk = false;
  }
  return dpapiOk;
}

function aesKeyPath(dir) {
  return path.join(dir, 'device.key');
}

function aesKey(dir) {
  const p = aesKeyPath(dir);
  try {
    return fs.readFileSync(p);
  } catch {
    const k = crypto
      .createHash('sha256')
      .update(crypto.randomBytes(32))
      .update(os.hostname())
      .update(os.userInfo().username)
      .digest();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(p, k);
    return k;
  }
}

function aesEncrypt(dir, text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', aesKey(dir), iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}

function aesDecrypt(dir, b64) {
  const raw = Buffer.from(b64, 'base64');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const enc = raw.subarray(28);
  const d = crypto.createDecipheriv('aes-256-gcm', aesKey(dir), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

class SecretBox {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'secrets.json');
    this.cache = {};
    try {
      this.cache = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {};
    } catch {
      this.cache = {};
    }
  }

  get(name) {
    const rec = this.cache[name];
    if (!rec || !rec.data) return '';
    try {
      if (rec.kind === 'dpapi') return dpapiDecrypt(rec.data);
      return aesDecrypt(this.dir, rec.data);
    } catch {
      return '';
    }
  }

  set(name, value) {
    if (!value) {
      delete this.cache[name];
    } else if (canUseDpapi()) {
      this.cache[name] = { kind: 'dpapi', data: dpapiEncrypt(value) };
    } else {
      this.cache[name] = { kind: 'aes', data: aesEncrypt(this.dir, value) };
    }
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.cache, null, 1), 'utf8');
  }

  has(name) {
    return !!this.get(name);
  }

  mask(name) {
    const v = this.get(name);
    if (!v) return '';
    if (v.length <= 12) return '••••';
    return v.slice(0, 8) + '••••••••' + v.slice(-4);
  }

  method() {
    return canUseDpapi() ? 'Windows DPAPI' : 'AES-256-GCM';
  }
}

module.exports = { SecretBox };
