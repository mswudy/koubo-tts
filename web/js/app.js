import { get, post, put, patch, del, sendFile, audioUrl, TOKEN } from './api.js';
import {
  $, $$, el, esc, fmtDur, fmtChars, fmtDate, toast, modal, confirmBox, promptBox, debounce, autoGrow, ICON
} from './util.js';

/* ============ 全局状态 ============ */
const S = {
  settings: {},
  projects: [],
  activeId: '',
  voices: { system: [], cloned: [], remoteError: '' },
  catalog: { languages: [], models: [], emotions: [] },
  stats: null,
  tab: 'editor',
  job: null,
  timer: 0,
  playingSeg: '',
  audio: new Audio(),
  currentTime: 0,
  pickerOpen: false
};

const audio = S.audio;
audio.preload = 'auto';

/* ============ 小工具 ============ */
function project() {
  return S.projects.find((p) => p.id === S.activeId) || S.projects[0] || null;
}

function voiceName(id) {
  const c = S.voices.cloned.find((v) => v.id === id);
  if (c) return c.name;
  const s = S.voices.system.find((v) => v.providerVoiceId === id);
  if (s) return s.name;
  return id || '未选择音色';
}

function langName(id) {
  const l = S.catalog.languages.find((x) => x.id === id);
  return l ? l.name.replace(/\s.*$/, '') : id || '';
}

function statusInfo(seg) {
  switch (seg.status) {
    case 'done': return { cls: 'done', text: '已生成' };
    case 'generating': return { cls: 'generating', text: '生成中…' };
    case 'error': return { cls: 'error', text: '失败' };
    case 'stale': return { cls: 'stale', text: '需重新生成' };
    default: return { cls: 'idle', text: '未生成' };
  }
}

function segChars(seg) {
  return Array.from(String(seg.text || '').replace(/\s/g, '')).length;
}

function totalChars(p) {
  return (p.segments || []).reduce((a, s) => a + segChars(s), 0);
}

function totalDuration(p) {
  return (p.segments || []).reduce((a, s) => a + (s.status === 'done' ? s.durationMs || 0 : 0), 0);
}

/* ============ 启动 ============ */
async function boot() {
  const splashSub = $('#splash-sub');
  try {
    splashSub.textContent = '正在连接服务…';
    const data = await get('/api/bootstrap');
    applyBootstrap(data);
    const splash = $('#splash');
    splash.classList.add('hide');
    setTimeout(() => splash.remove(), 320);
    renderAll();
    if (!S.settings.hasApiKey) {
      setTimeout(() => openSettingsHint(), 600);
    }
  } catch (e) {
    splashSub.innerHTML = `启动失败：${esc(e.message)}<br><br><button class="btn" onclick="location.reload()">重试</button>`;
  }
}

function applyBootstrap(d) {
  S.settings = d.settings || {};
  S.projects = d.projects || [];
  S.activeId = d.activeProjectId || (S.projects[0] && S.projects[0].id) || '';
  S.catalog = d.catalog || S.catalog;
  S.stats = d.stats || null;
  if (d.voices) S.voices = d.voices;
  $('#ver').textContent = 'v' + (d.version || '1.0.0');
}

async function refresh(opts = {}) {
  const d = await get('/api/bootstrap?voices=0');
  const keep = S.tab;
  applyBootstrap(d);
  if (!opts.quiet) renderAll();
  else renderTopbar();
  S.tab = keep;
}

/* ============ 渲染入口 ============ */
function renderAll() {
  renderTopbar();
  renderSide();
  renderMain();
}

function renderTopbar() {
  const p = project();
  const meta = $('#topmeta');
  if (!p) {
    meta.innerHTML = '';
    $('#topactions').innerHTML = '';
    return;
  }
  const chars = totalChars(p);
  const dur = totalDuration(p);
  const doneCount = p.segments.filter((s) => s.status === 'done').length;
  meta.innerHTML = `
    <span>段落 <b>${p.segments.length}</b></span>
    <span>字数 <b>${fmtChars(chars)}</b></span>
    <span>音频 <b>${fmtDur(dur)}</b></span>
    <span>已完成 <b>${doneCount}/${p.segments.length}</b></span>
  `;
  $('#topactions').innerHTML = `
    <button class="btn btn-sm" data-act="import-text">${ICON.plus} 导入文案</button>
    <button class="btn btn-sm" data-act="export">${ICON.folder} 导出</button>
    <button class="btn btn-sm btn-primary" data-act="gen-all" ${S.job ? 'disabled' : ''}>
      ${S.job ? '<span class="spin"></span> 生成中' : '生成全部'}
    </button>
  `;
}

function renderSide() {
  const side = $('#side');
  side.innerHTML = `
    <div class="side-head"><span>我的项目</span>
      <button class="btn btn-ghost btn-sm" data-act="new-project" title="新建项目">${ICON.plus}</button>
    </div>
    <div class="side-list" id="proj-list"></div>
    <div class="side-foot">
      <button class="btn btn-ghost btn-sm" style="width:100%;justify-content:center" data-act="help">使用说明</button>
    </div>
  `;
  const list = $('#proj-list');
  if (!S.projects.length) {
    list.innerHTML = '<div class="empty" style="padding:30px 10px;font-size:12px">还没有项目</div>';
    return;
  }
  for (const p of S.projects) {
    const item = el('div', { class: 'side-item' + (p.id === S.activeId ? ' active' : ''), 'data-act': 'select-project', 'data-id': p.id });
    item.innerHTML = `<span class="nm" title="${esc(p.name)}">${esc(p.name)}</span><span class="cnt">${p.segments.length}</span>`;
    item.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      projectMenu(p);
    });
    list.appendChild(item);
  }
}

function projectMenu(p) {
  modal({
    title: '项目操作',
    width: 380,
    body: `<div style="display:flex;flex-direction:column;gap:8px">
      <button class="btn" data-m="rename" style="justify-content:flex-start">重命名</button>
      <button class="btn" data-m="dup" style="justify-content:flex-start">复制一份</button>
      <button class="btn btn-danger" data-m="del" style="justify-content:flex-start">删除项目</button>
    </div>`,
    foot: false
  }).el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    const m = b.dataset.m;
    document.getElementById('modal-root').classList.remove('show');
    if (m === 'rename') {
      const name = await promptBox('重命名项目', p.name, '给这个项目起个名字');
      if (name && name.trim()) {
        await patch(`/api/projects/${p.id}`, { name: name.trim() });
        await refresh();
      }
    } else if (m === 'del') {
      if (await confirmBox('删除项目', `确定删除「${p.name}」吗？该项目下已生成的音频也会无法再引用。`, '删除')) {
        await del(`/api/projects/${p.id}`);
        await refresh();
      }
    }
  });
}

/* ============ 主区域 ============ */
function renderMain() {
  if (S.tab === 'editor') renderEditor();
  else if (S.tab === 'voices') renderVoices();
  else if (S.tab === 'settings') renderSettings();
}

/* ---------- 编辑器 ---------- */
function renderEditor() {
  const main = $('#main');
  const p = project();
  if (!p) {
    main.innerHTML = `<div class="empty"><h3>还没有项目</h3><p>新建一个项目，开始做配音</p>
      <button class="btn btn-primary" data-act="new-project">新建项目</button></div>`;
    return;
  }
  const noKey = !S.settings.hasApiKey;
  main.innerHTML = `
    ${noKey ? `<div class="panel" style="border-color:rgba(240,180,85,.35);background:rgba(240,180,85,.06)">
      <div style="display:flex;align-items:center;gap:12px">
        <div style="flex:1">
          <h3 style="margin:0 0 4px;color:var(--warn)">还差一步：填写 MiniMax API Key</h3>
          <div class="hint">软件通过 MiniMax 开放平台的语音接口合成与克隆音色，需要你自己的 API Key。</div>
        </div>
        <button class="btn btn-primary" data-act="tab" data-tab="settings">去填写</button>
      </div>
    </div>` : ''}
    <div class="sec-head">
      <div>
        <div class="sec-title">${esc(p.name)} <button class="btn btn-ghost btn-sm" data-act="project-menu" title="项目操作" style="vertical-align:middle">⋯</button></div>
        <div class="sec-sub">每个段落对应一句/一段口播，可以单独设语言、音色和语速</div>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-sm" data-act="add-seg">${ICON.plus} 空白段落</button>
        <button class="btn btn-sm" data-act="gen-pending" ${S.job ? 'disabled' : ''}>只生成未完成</button>
      </div>
    </div>
    <div id="seg-list"></div>
    ${p.segments.length ? `<button class="add-seg" data-act="add-seg">${ICON.plus} 添加段落</button>` : ''}
  `;

  const list = $('#seg-list');
  if (!p.segments.length) {
    list.innerHTML = `<div class="empty" style="padding:40px 20px">
      <h3>开始吧</h3>
      <p>粘贴一段口播文案，或先添加空白段落</p>
      <button class="btn btn-primary" data-act="import-text">导入文案</button>
    </div>`;
    return;
  }
  list.innerHTML = p.segments.map((s, i) => segCardHtml(s, i)).join('');
  $$('textarea.text', list).forEach(autoGrow);
}

function segCardHtml(seg, i) {
  const st = statusInfo(seg);
  const chars = segChars(seg);
  const isPlaying = S.playingSeg === seg.id;
  const langs = S.catalog.languages
    .map((l) => `<option value="${l.id}" ${l.id === seg.language ? 'selected' : ''}>${esc(l.name)}</option>`)
    .join('');
  const emos = S.catalog.emotions
    .map((e) => `<option value="${e.id}" ${(e.id || '') === (seg.emotion || '') ? 'selected' : ''}>${esc(e.name)}</option>`)
    .join('');
  return `
  <div class="seg ${st.cls} ${isPlaying ? 'playing' : ''}" data-seg="${seg.id}">
    <div class="seg-head">
      <span class="seg-index">${String(i + 1).padStart(2, '0')}</span>
      <span class="badge ${st.cls}">${st.text}</span>
      <span class="seg-meta">
        <span>${chars} 字</span>
        ${seg.status === 'done' ? `<span>${fmtDur(seg.durationMs)}</span>` : ''}
        ${seg.status === 'done' && seg.chars ? `<span>计费 ${seg.chars} 字符</span>` : ''}
      </span>
      <div class="seg-tools">
        <button class="btn btn-ghost btn-icon" data-act="move-up" title="上移">${ICON.up}</button>
        <button class="btn btn-ghost btn-icon" data-act="move-down" title="下移">${ICON.down}</button>
        <button class="btn btn-ghost btn-icon" data-act="del-seg" title="删除段落">${ICON.trash}</button>
        <button class="btn btn-sm ${seg.status === 'done' ? '' : 'btn-primary'}" data-act="gen-seg" ${S.job ? 'disabled' : ''}>
          ${seg.status === 'done' ? '重新生成' : '生成'}
        </button>
      </div>
    </div>
    <textarea class="text" data-input="text" placeholder="在这里输入口播文案…">${esc(seg.text)}</textarea>
    <div class="seg-ctrl">
      <button class="voice-btn" data-act="pick-voice" title="选择音色">
        <span class="dot"></span><span class="nm">${esc(voiceName(seg.voiceId))}</span>
        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" style="opacity:.5"><path d="m6 9 6 6 6-6"/></svg>
      </button>
      <div class="field wide"><label>语言</label><select data-input="language">${langs}</select></div>
      <div class="range-wrap">
        <label>语速</label>
        <input type="range" min="0.5" max="2" step="0.05" value="${seg.speed || 1}" data-input="speed">
        <output>${Number(seg.speed || 1).toFixed(2).replace(/0$/, '')}x</output>
      </div>
      <div class="field"><label>情绪</label><select data-input="emotion">${emos}</select></div>
      ${seg.status === 'done' ? `
        <button class="btn btn-sm" data-act="play-seg">${ICON.play} 试听</button>
        <button class="btn btn-sm" data-act="download-seg">${ICON.dl}</button>
      ` : ''}
    </div>
    ${seg.error ? `<div class="seg-error">${esc(seg.error)}</div>` : ''}
  </div>`;
}

/* ---------- 音色库 ---------- */
function renderVoices() {
  const main = $('#main');
  const cloned = S.voices.cloned || [];
  main.innerHTML = `
    <div class="sec-head">
      <div>
        <div class="sec-title">音色库</div>
        <div class="sec-sub">克隆你的声音，或从 ${S.voices.system.length} 个系统音色里挑一个</div>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-sm" data-act="refresh-voices">刷新列表</button>
      </div>
    </div>

    <div class="upload-box" id="upload-box">
      <div class="upload-icon">${ICON.mic}</div>
      <div class="upload-main">
        <h4>克隆我的声音</h4>
        <p>上传 10 秒 ~ 5 分钟清晰人声（无背景音乐、无混响），建议 30 秒左右；支持 mp3 / wav / m4a</p>
      </div>
      <div class="upload-actions">
        <input class="input" id="clone-name" placeholder="音色名称，如：我的声音" style="width:170px">
        <button class="btn" data-act="pick-sample">选择录音</button>
        <span id="clone-file" class="hint"></span>
      </div>
    </div>

    ${S.voices.remoteError ? `<div class="panel" style="border-color:rgba(255,107,107,.3)"><div class="err-line">拉取账号音色失败：${esc(S.voices.remoteError)}</div></div>` : ''}

    <div class="sec-head" style="margin-top:10px"><div class="sec-title" style="font-size:14px">我的音色 <span class="hint">（${cloned.length}）</span></div></div>
    <div class="grid" id="cloned-grid"></div>

    <div class="sec-head" style="margin-top:26px">
      <div class="sec-title" style="font-size:14px">系统音色</div>
      <div style="display:flex;gap:8px;align-items:center">
        <select class="input" id="sys-lang" style="width:170px;padding:6px 10px">
          <option value="">全部语言</option>
          ${S.catalog.languages.filter((l) => l.id !== 'auto').map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}
        </select>
        <input class="input" id="sys-search" placeholder="搜索音色名" style="width:180px;padding:6px 10px">
      </div>
    </div>
    <div class="grid" id="sys-grid"></div>
  `;

  renderClonedGrid();
  renderSystemGrid();

  $('#sys-lang').onchange = renderSystemGrid;
  $('#sys-search').oninput = debounce(renderSystemGrid, 150);

  // 拖拽上传
  const box = $('#upload-box');
  box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('drag'); });
  box.addEventListener('dragleave', () => box.classList.remove('drag'));
  box.addEventListener('drop', (e) => {
    e.preventDefault();
    box.classList.remove('drag');
    const f = e.dataTransfer.files[0];
    if (f) cloneVoice(f);
  });
}

function renderClonedGrid() {
  const g = $('#cloned-grid');
  if (!g) return;
  const list = S.voices.cloned || [];
  if (!list.length) {
    g.innerHTML = `<div class="hint" style="padding:8px 2px">还没有克隆音色。上传一段你的录音，等 10 秒左右就能拥有自己的声音。</div>`;
    return;
  }
  g.innerHTML = list.map((v) => `
    <div class="vcard">
      <div class="vt">
        <span class="dot" style="width:7px;height:7px;border-radius:50%;background:var(--ok)"></span>
        <span class="vname" title="${esc(v.name)}">${esc(v.name)}</span>
        ${v.origin === 'account' ? '<span class="badge idle">账号已有</span>' : ''}
      </div>
      <div class="vsub">克隆音色 · ${v.createdAt ? fmtDate(v.createdAt) : '更早之前'}</div>
      <div class="acts">
        <button class="btn btn-sm" data-act="preview-voice" data-id="${esc(v.id)}">${ICON.play} 试听</button>
        <button class="btn btn-sm btn-danger" data-act="del-voice" data-id="${esc(v.id)}">删除</button>
      </div>
    </div>`).join('');
}

function renderSystemGrid() {
  const g = $('#sys-grid');
  if (!g) return;
  const lang = $('#sys-lang') ? $('#sys-lang').value : '';
  const q = ($('#sys-search') ? $('#sys-search').value : '').trim().toLowerCase();
  let list = S.voices.system || [];
  if (lang) list = list.filter((v) => v.lang === lang);
  if (q) list = list.filter((v) => v.name.toLowerCase().includes(q) || v.providerVoiceId.includes(q));
  if (!list.length) {
    g.innerHTML = '<div class="hint" style="padding:8px 2px">没有匹配的音色</div>';
    return;
  }
  g.innerHTML = list.slice(0, 120).map((v) => `
    <div class="vcard">
      <div class="vt"><span class="vname" title="${esc(v.providerVoiceId)}">${esc(v.name)}</span></div>
      <div class="vsub">${esc(langName(v.lang))}</div>
      <div class="acts">
        <button class="btn btn-sm" data-act="preview-sys" data-id="${esc(v.providerVoiceId)}" data-lang="${esc(v.lang)}">${ICON.play} 试听</button>
      </div>
    </div>`).join('');
  if (list.length > 120) {
    g.insertAdjacentHTML('beforeend', `<div class="hint" style="grid-column:1/-1">仅显示前 120 个，请用搜索或语言筛选</div>`);
  }
}

/* ---------- 设置 ---------- */
function renderSettings() {
  const s = S.settings;
  const main = $('#main');
  const stats = S.stats || { totalChars: 0, totalRequests: 0, byDay: {} };
  const today = new Date().toISOString().slice(0, 10);
  const todayStat = stats.byDay ? stats.byDay[today] || { chars: 0, requests: 0 } : { chars: 0, requests: 0 };
  main.innerHTML = `
    <div class="sec-head"><div>
      <div class="sec-title">设置</div>
      <div class="sec-sub">API Key 只保存在本机，用 ${esc(s.keyStorage || '系统加密')} 加密</div>
    </div></div>

    <div class="panel">
      <h3>MiniMax 接口 <span class="tip">Key 在 platform.minimaxi.com → 账户管理 → 接口密钥</span></h3>
      <div class="row">
        <label>API Key</label>
        <input class="input grow" id="set-key" type="password" placeholder="${s.hasApiKey ? esc(s.apiKeyMask) : '粘贴你的 API Key'}" value="">
        <button class="btn" data-act="test-key">测试连接</button>
      </div>
      <div class="row">
        <label>服务地址</label>
        <select class="input grow" id="set-endpoint">
          <option value="https://api.minimaxi.com" ${s.endpoint === 'https://api.minimaxi.com' ? 'selected' : ''}>api.minimaxi.com（国内）</option>
          <option value="https://api.minimax.chat" ${s.endpoint === 'https://api.minimax.chat' ? 'selected' : ''}>api.minimax.chat（海外）</option>
        </select>
      </div>
      <div class="row">
        <label>合成模型</label>
        <select class="input grow" id="set-model">
          ${S.catalog.models.map((m) => `<option value="${m.id}" ${m.id === s.model ? 'selected' : ''}>${esc(m.name)} · ${esc(m.desc)}</option>`).join('')}
        </select>
      </div>
      <div class="row"><label></label><div class="hint grow" id="test-result"></div></div>
    </div>

    <div class="panel">
      <h3>默认参数 <span class="tip">新建段落时使用</span></h3>
      <div class="row">
        <label>默认语言</label>
        <select class="input grow" id="set-lang">
          ${S.catalog.languages.map((l) => `<option value="${l.id}" ${l.id === s.defaultLanguage ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}
        </select>
      </div>
      <div class="row">
        <label>默认音色</label>
        <button class="voice-btn" id="set-voice" data-act="pick-default-voice"><span class="dot"></span><span class="nm">${esc(voiceName(s.defaultVoice))}</span></button>
        <div class="hint">也可以先在「配音」页给某一段选好音色</div>
      </div>
      <div class="row">
        <label>默认语速</label>
        <input class="input grow" id="set-speed" type="number" step="0.05" min="0.5" max="2" value="${s.defaultSpeed || 1}">
        <span class="hint">0.5 ～ 2.0，1.0 为原速</span>
      </div>
      <div class="row">
        <label>导出目录</label>
        <input class="input grow" id="set-export" placeholder="留空则使用数据目录下的 export 文件夹" value="${esc(s.exportDir || '')}">
        <button class="btn" data-act="pick-folder">${ICON.folder} 选择</button>
      </div>
      <div class="row"><label></label><div class="grow"></div>
        <button class="btn btn-primary" data-act="save-settings">保存设置</button>
      </div>
    </div>

    <div class="panel">
      <h3>用量统计</h3>
      <div class="stat-grid">
        <div class="stat"><div class="k">累计字符</div><div class="v">${fmtChars(stats.totalChars)}</div></div>
        <div class="stat"><div class="k">累计请求</div><div class="v">${stats.totalRequests}</div></div>
        <div class="stat"><div class="k">今日字符</div><div class="v">${fmtChars(todayStat.chars)}</div></div>
        <div class="stat"><div class="k">今日请求</div><div class="v">${todayStat.requests}</div></div>
      </div>
      <div class="hint" style="margin-top:12px">按 MiniMax 计费口径，1 分钟中文口播约 250～300 字符，费用约 ¥0.1。</div>
    </div>

    <div class="panel">
      <h3>数据与关于</h3>
      <div class="row"><label>数据目录</label><div class="hint grow" style="word-break:break-all">${esc(s.dataDir || '')}</div>
        <button class="btn btn-sm" data-act="open-data">打开</button></div>
      <div class="row"><label>版本</label><div class="hint grow">口播配音 ${esc($('#ver').textContent || '')} · 基于 MiniMax 语音大模型</div></div>
    </div>
  `;
}

/* ============ 音色选择器 ============ */
let pickerEl = null;

function ensurePicker() {
  if (pickerEl) return pickerEl;
  pickerEl = el('div', { class: 'picker' });
  pickerEl.innerHTML = `<div class="search"><input class="input" placeholder="搜索音色…" id="pk-search"></div><div class="list" id="pk-list"></div>`;
  document.body.appendChild(pickerEl);
  pickerEl.addEventListener('mousedown', (e) => e.stopPropagation());
  document.addEventListener('mousedown', (e) => {
    if (S.pickerOpen && !pickerEl.contains(e.target) && !e.target.closest('[data-act="pick-voice"]')) {
      closePicker();
    }
  });
  return pickerEl;
}

function openPicker(anchor, current, onPick, filterLang) {
  const p = ensurePicker();
  S.pickerOpen = true;
  let query = '';
  const draw = () => {
    const list = $('#pk-list');
    const q = query.trim().toLowerCase();
    const mine = (S.voices.cloned || []).filter((v) => !q || v.name.toLowerCase().includes(q));
    let sys = S.voices.system || [];
    if (q) sys = sys.filter((v) => v.name.toLowerCase().includes(q) || v.providerVoiceId.includes(q));
    else if (filterLang) {
      const inLang = sys.filter((v) => v.lang === filterLang);
      const rest = sys.filter((v) => v.lang !== filterLang).slice(0, 60);
      sys = inLang.concat(rest);
    }
    let html = '';
    if (mine.length) {
      html += '<div class="grp">我的音色</div>';
      html += mine
        .map(
          (v) =>
            `<div class="item ${v.id === current ? 'sel' : ''}" data-vid="${esc(v.id)}">` +
            `<button class="pk-play" data-pv="${esc(v.id)}" data-plang="" title="试听">▶</button>` +
            `<span>${esc(v.name)}</span><span class="lang">克隆</span></div>`
        )
        .join('');
    }
    html += '<div class="grp">系统音色</div>';
    html += sys
      .slice(0, 200)
      .map(
        (v) =>
          `<div class="item ${v.providerVoiceId === current ? 'sel' : ''}" data-vid="${esc(v.providerVoiceId)}">` +
          `<button class="pk-play" data-pv="${esc(v.providerVoiceId)}" data-plang="${esc(v.lang)}" title="试听">▶</button>` +
          `<span>${esc(v.name)}</span><span class="lang">${esc(langName(v.lang))}</span></div>`
      )
      .join('');
    list.innerHTML = html || '<div class="hint" style="padding:12px 14px">没有匹配的音色</div>';
    list.querySelectorAll('[data-pv]').forEach((n) => {
      n.onclick = (e) => {
        e.stopPropagation();
        n.textContent = '…';
        previewVoice(n.dataset.pv, n.dataset.plang || filterLang || null);
      };
    });
    markPreviewPlaying();
    list.querySelectorAll('[data-vid]').forEach((n) => {
      n.onclick = () => {
        onPick(n.dataset.vid);
        closePicker();
      };
    });
  };
  const r = anchor.getBoundingClientRect();
  p.style.left = Math.max(10, Math.min(r.left, window.innerWidth - 350)) + 'px';
  const below = r.bottom + 6;
  p.style.top = Math.min(below, window.innerHeight - 380) + 'px';
  p.classList.add('show');
  const search = $('#pk-search');
  search.value = '';
  search.oninput = () => { query = search.value; draw(); };
  draw();
  setTimeout(() => search.focus(), 30);
}

function closePicker() {
  S.pickerOpen = false;
  if (pickerEl) pickerEl.classList.remove('show');
}

/* ============ 生成 ============ */
async function generate(segmentIds) {
  if (S.job) return toast('已有任务在进行中', 'warn');
  if (!S.settings.hasApiKey) {
    toast('请先在设置里填写 API Key', 'err');
    switchTab('settings');
    return;
  }
  const p = project();
  if (!p) return;
  try {
    const r = await post(`/api/projects/${p.id}/generate`, { segmentIds });
    S.job = r.job;
    renderTopbar();
    renderMain();
    startPoll();
    toast(`开始生成 ${r.job.total} 段`, 'ok', 1600);
  } catch (e) {
    toast(e.message, 'err', 5000);
  }
}

function startPoll() {
  clearInterval(S.timer);
  S.timer = setInterval(poll, 600);
}

async function poll() {
  if (!S.job) return;
  try {
    const { job } = await get(`/api/jobs/${S.job.id}`);
    S.job = job;
    const p = project();
    if (p) {
      for (const it of job.items) {
        const seg = p.segments.find((s) => s.id === it.segmentId);
        if (!seg) continue;
        if (it.status === 'running') seg.status = 'generating';
        else if (it.status === 'done') seg.status = 'done';
        else if (it.status === 'error') { seg.status = 'error'; seg.error = it.error; }
      }
    }
    const running = job.status === 'running';
    if (running) {
      $('#topmeta') && renderTopbar();
      const cur = job.items.find((i) => i.status === 'running');
      if (cur) {
        const card = document.querySelector(`[data-seg="${cur.segmentId}"] .badge`);
        if (card) {
          card.textContent = job.chunks > 1 ? `生成中 ${job.chunk}/${job.chunks}` : '生成中…';
        }
      }
    } else {
      clearInterval(S.timer);
      S.timer = 0;
      const failed = job.failed || 0;
      if (job.status === 'error' && job.error) toast(job.error, 'err', 6000);
      else toast(`生成完成${failed ? `，${failed} 段失败` : ''}`, failed ? 'warn' : 'ok');
      S.job = null;
      await refresh();
    }
  } catch (e) {
    clearInterval(S.timer);
    S.timer = 0;
    S.job = null;
    toast(e.message, 'err');
    renderTopbar();
  }
}

/* ============ 播放 ============ */
function playSeg(seg) {
  if (!seg || !seg.audioFile) return toast('这段还没有音频', 'warn');
  S.playingSeg = seg.id;
  S.playingSegText = seg.text;
  audio.src = audioUrl(seg.audioFile);
  audio.play().catch(() => toast('播放失败', 'err'));
  updateDock();
  $$('.seg').forEach((n) => n.classList.toggle('playing', n.dataset.seg === seg.id));
}

function updateDock() {
  const dock = $('#dock');
  if (!S.playingSeg) {
    dock.classList.remove('show');
    return;
  }
  dock.classList.add('show');
  const p = project();
  const seg = p && p.segments.find((s) => s.id === S.playingSeg);
  const title = seg ? (seg.text || '（空段落）').slice(0, 40) : '音频';
  const playing = !audio.paused;
  dock.innerHTML = `
    <div class="meta">
      <div class="t">${esc(title)}</div>
      <div class="s">${esc(voiceName(seg ? seg.voiceId : ''))} · ${fmtDur(audio.duration * 1000 || (seg ? seg.durationMs : 0))}</div>
    </div>
    <button class="play-btn" data-act="toggle-play">${playing ? ICON.pause : ICON.play}</button>
    <div class="bar">
      <span class="time" id="t-cur">0:00</span>
      <div class="progress" id="prog"><div class="fill"></div><div class="knob"></div></div>
      <span class="time" id="t-dur">${fmtDur(audio.duration * 1000 || (seg ? seg.durationMs : 0))}</span>
    </div>
    <button class="btn btn-sm" data-act="download-current">${ICON.dl} 下载</button>
    <button class="btn btn-sm btn-ghost" data-act="close-dock">✕</button>
  `;
  const prog = $('#prog');
  prog.onclick = (e) => {
    const r = prog.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    if (audio.duration) audio.currentTime = pct * audio.duration;
  };
}

audio.addEventListener('timeupdate', () => {
  const fill = $('#prog .fill');
  const knob = $('#prog .knob');
  const cur = $('#t-cur');
  if (!fill) return;
  const pct = audio.duration ? audio.currentTime / audio.duration : 0;
  fill.style.width = (pct * 100).toFixed(1) + '%';
  if (knob) knob.style.left = (pct * 100).toFixed(1) + '%';
  if (cur) cur.textContent = fmtDur(audio.currentTime * 1000);
});
audio.addEventListener('play', updateDock);
audio.addEventListener('pause', updateDock);
audio.addEventListener('ended', () => {
  const t = $('#t-dur');
  if (t) t.textContent = fmtDur(audio.duration * 1000);
  updateDock();
});
audio.addEventListener('loadedmetadata', () => {
  const t = $('#t-dur');
  if (t) t.textContent = fmtDur(audio.duration * 1000);
});

/* ============ 导入 / 导出 ============ */
function openImport() {
  const p = project();
  if (!p) return toast('请先新建项目', 'warn');
  const body = el('div', {}, `
    <div class="hint" style="margin-bottom:8px">粘贴整篇文案，自动按规则拆成多段</div>
    <textarea id="imp-text" class="input" style="height:220px;resize:vertical;line-height:1.7"
      placeholder="第一段文案…&#10;&#10;第二段文案…"></textarea>
    <div style="display:flex;gap:10px;margin-top:12px;align-items:center">
      <label class="hint">拆分方式</label>
      <select class="input" id="imp-mode" style="width:180px">
        <option value="paragraph">按空行分段（推荐）</option>
        <option value="line">按换行分段</option>
        <option value="sentence">按句号分段</option>
        <option value="none">不拆分，整段</option>
      </select>
      <div class="hint" id="imp-count" style="margin-left:auto">0 段</div>
    </div>`);
  modal({
    title: '导入文案', body, width: 640,
    buttons: [
      { label: '取消' },
      {
        label: '导入', cls: 'btn-primary',
        onClick: async (close, btn) => {
          const text = $('#imp-text').value;
          const mode = $('#imp-mode').value;
          if (!text.trim()) return toast('文案是空的', 'warn');
          btn.disabled = true;
          btn.textContent = '导入中…';
          try {
            const r = await post(`/api/projects/${p.id}/import-text`, { text, mode });
            close();
            toast(`已添加 ${r.added} 段`, 'ok');
            await refresh();
          } catch (e) {
            toast(e.message, 'err');
            btn.disabled = false;
            btn.textContent = '导入';
          }
        }
      }
    ]
  });
  const ta = $('#imp-text');
  const cnt = $('#imp-count');
  const update = () => {
    const v = ta.value;
    const mode = $('#imp-mode').value;
    let n = 0;
    if (mode === 'paragraph') n = v.split(/\n\s*\n+/).filter((x) => x.trim()).length;
    else if (mode === 'line') n = v.split(/\n+/).filter((x) => x.trim()).length;
    else if (mode === 'sentence') n = v.split(/(?<=[。！？!?])/).filter((x) => x.trim()).length;
    else n = v.trim() ? 1 : 0;
    cnt.textContent = `${n} 段 · ${Array.from(v.replace(/\s/g, '')).length} 字`;
  };
  ta.addEventListener('input', update);
  $('#imp-mode').addEventListener('change', update);
  setTimeout(() => ta.focus(), 50);
}

function openExport() {
  const p = project();
  if (!p) return;
  const done = p.segments.filter((s) => s.status === 'done' && s.audioFile);
  if (!done.length) return toast('还没有生成任何音频', 'warn');
  const body = el('div', {}, `
    <div class="hint" style="margin-bottom:12px">共 ${done.length} 段可导出，总时长 ${fmtDur(totalDuration(p))}</div>
    <div style="display:flex;flex-direction:column;gap:10px">
      <label class="seg-item" style="display:flex;gap:8px;align-items:center;cursor:pointer">
        <input type="radio" name="expmode" value="merged" checked> 合并成一个 MP3 + SRT 字幕（推荐）
      </label>
      <label style="display:flex;gap:8px;align-items:center;cursor:pointer">
        <input type="radio" name="expmode" value="split"> 按段导出成多个 MP3 文件
      </label>
      <label style="display:flex;gap:8px;align-items:center;cursor:pointer">
        <input type="radio" name="expmode" value="both"> 两者都要
      </label>
    </div>
    <div style="display:flex;gap:8px;margin-top:16px;align-items:center">
      <span class="hint" style="flex:0 0 auto">导出到</span>
      <input class="input" id="exp-dir" style="flex:1" value="${esc(S.settings.exportDir || '')}" placeholder="默认：数据目录/export">
      <button class="btn btn-sm" data-act="pick-folder">选择</button>
    </div>
    <div id="exp-result" style="margin-top:14px"></div>`);
  modal({
    title: '导出配音', body, width: 600,
    buttons: [
      { label: '关闭' },
      {
        label: '开始导出', cls: 'btn-primary',
        onClick: async (close, btn) => {
          btn.disabled = true;
          btn.innerHTML = '<span class="spin"></span> 导出中';
          const mode = document.querySelector('input[name=expmode]:checked').value;
          const dir = $('#exp-dir').value.trim();
          try {
            const r = await post(`/api/projects/${p.id}/export`, { mode, dir });
            const box = $('#exp-result');
            box.innerHTML = `
              <div class="ok-line" style="margin-bottom:8px">已导出 ${r.files.length} 个文件到：</div>
              <div class="hint" style="word-break:break-all;margin-bottom:10px">${esc(r.dir)}</div>
              ${r.files.map((f) => `<div class="hint" style="word-break:break-all">· ${esc(f.split(/[\\/]/).pop())}</div>`).join('')}
              ${r.warnings.length ? `<div class="hint" style="color:var(--warn);margin-top:8px">${r.warnings.map(esc).join('<br>')}</div>` : ''}
              <button class="btn btn-sm" style="margin-top:10px" data-act="open-folder" data-dir="${esc(r.dir)}">打开文件夹</button>`;
            btn.disabled = false;
            btn.textContent = '再次导出';
          } catch (e) {
            toast(e.message, 'err', 5000);
            btn.disabled = false;
            btn.textContent = '开始导出';
          }
        }
      }
    ]
  });
}

/* ============ 克隆 ============ */
let pendingSample = null;

function pickSample() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg';
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (f) cloneVoice(f);
  };
  inp.click();
}

async function cloneVoice(file) {
  if (!S.settings.hasApiKey) {
    toast('请先填写 API Key', 'err');
    return switchTab('settings');
  }
  if (file.size > 30 * 1024 * 1024) return toast('文件超过 30MB，请压缩或剪短', 'err');
  const nameInput = $('#clone-name');
  const name = (nameInput && nameInput.value.trim()) || `我的音色 ${new Date().toLocaleDateString('zh-CN')}`;
  const cf = $('#clone-file');
  if (cf) cf.textContent = `已选择：${file.name}`;
  const t = toast(`正在上传并克隆「${name}」，大约需要 10～30 秒…`, 'info', 60000);
  try {
    const q = `?name=${encodeURIComponent(name)}&filename=${encodeURIComponent(file.name)}&mime=${encodeURIComponent(file.type || 'audio/mpeg')}`;
    const r = await sendFile('/api/voices/clone' + q, file);
    t.remove();
    toast(`克隆成功：${name}`, 'ok', 4000);
    S.voices = await get('/api/voices?force=1');
    if (S.tab === 'voices') renderVoices();
  } catch (e) {
    t.remove();
    toast('克隆失败：' + e.message, 'err', 7000);
  }
}

let previewAudio = null;
let previewVoiceId = '';
const previewCache = new Map(); // 同一音色只合成一次，重复试听不重复计费

async function previewVoice(voiceId, lang) {
  // 再点一次同一个音色 = 停止
  if (previewAudio && !previewAudio.paused && previewVoiceId === voiceId) {
    previewAudio.pause();
    previewVoiceId = '';
    markPreviewPlaying();
    return;
  }
  const useLang = lang || S.settings.defaultLanguage;
  const cacheKey = voiceId + '|' + useLang;
  try {
    let url = previewCache.get(cacheKey);
    if (!url) {
      const t = toast('正在合成试听…', 'info', 20000);
      const r = await post('/api/voices/preview', {
        voiceId,
        language: useLang,
        text: '你好，我是这个音色，你可以听听看适不适合你的口播。'
      });
      t.remove();
      url = r.url;
      previewCache.set(cacheKey, url);
    }
    if (!previewAudio) previewAudio = new Audio();
    previewVoiceId = voiceId;
    // 注意：接口返回的是不带查询串的地址，必须用 ? 追加
    previewAudio.src = url + '?x=' + Date.now();
    previewAudio.onended = () => {
      previewVoiceId = '';
      markPreviewPlaying();
    };
    await previewAudio.play();
    markPreviewPlaying();
  } catch (e) {
    toast(e.message, 'err', 5000);
  }
}

function markPreviewPlaying() {
  document.querySelectorAll('.pk-play').forEach((n) => {
    n.classList.toggle('playing', n.dataset.pv === previewVoiceId);
    n.textContent = n.dataset.pv === previewVoiceId ? '❚❚' : '▶';
  });
}

/* ============ 设置保存 ============ */
async function saveSettings() {
  const payload = {
    endpoint: $('#set-endpoint').value,
    model: $('#set-model').value,
    defaultLanguage: $('#set-lang').value,
    defaultSpeed: Number($('#set-speed').value) || 1,
    exportDir: $('#set-export').value.trim()
  };
  const key = $('#set-key').value.trim();
  if (key) payload.apiKey = key;
  try {
    const r = await put('/api/settings', payload);
    S.settings = r.settings || S.settings;
    $('#set-key').value = '';
    toast('设置已保存', 'ok');
    await refresh();
    switchTab('editor');
  } catch (e) {
    toast(e.message, 'err', 5000);
  }
}

async function testKey() {
  const box = $('#test-result');
  box.innerHTML = '<span class="spin"></span> 正在测试…';
  const key = $('#set-key').value.trim();
  const endpoint = $('#set-endpoint').value;
  try {
    const r = await post('/api/settings/test', { apiKey: key, endpoint });
    box.className = 'hint grow ' + (r.success ? 'ok-line' : 'err-line');
    box.textContent = r.message;
    if (r.success) {
      S.voices = await get('/api/voices?force=1');
    }
  } catch (e) {
    box.className = 'hint grow err-line';
    box.textContent = e.message;
  }
}

/* ============ 导航 ============ */
function switchTab(tab) {
  S.tab = tab;
  $$('.rail-btn[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  renderMain();
}

function openSettingsHint() {
  if (S.tab !== 'editor') return;
  toast('欢迎使用口播配音，先去「设置」填一下 API Key 就能开始了', 'info', 5000);
}

/* ============ 事件 ============ */
document.addEventListener('click', async (e) => {
  const target = e.target.closest('[data-act]');
  if (!target) return;
  const act = target.dataset.act;
  const id = target.dataset.id;
  const p = project();
  const seg = p && p.segments.find((s) => s.id === (target.closest('[data-seg]') || {}).dataset?.seg);

  try {
    switch (act) {
      case 'tab':
        switchTab(target.dataset.tab);
        break;
      case 'help':
        openHelp();
        break;
      case 'select-project':
        S.activeId = target.dataset.id;
        await post('/api/active-project', { id: S.activeId });
        renderAll();
        break;
      case 'new-project': {
        const name = await promptBox('新建项目', '新项目', '给项目起个名字，比如「周三直播口播」');
        if (name === null) break;
        const r = await post('/api/projects', { name: name.trim() || '新项目' });
        await post('/api/active-project', { id: r.project.id });
        await refresh();
        switchTab('editor');
        break;
      }
      case 'project-menu':
        if (p) projectMenu(p);
        break;
      case 'add-seg':
        if (!p) return;
        await post(`/api/projects/${p.id}/segments`, { text: '' });
        await refresh();
        break;
      case 'del-seg': {
        if (!seg) break;
        if (!(await confirmBox('删除段落', '确定删除这一段吗？', '删除'))) break;
        await del(`/api/projects/${p.id}/segments/${seg.id}`);
        await refresh();
        break;
      }
      case 'move-up':
      case 'move-down': {
        if (!seg) break;
        const idx = p.segments.indexOf(seg);
        const to = act === 'move-up' ? idx - 1 : idx + 1;
        if (to < 0 || to >= p.segments.length) break;
        const ids = p.segments.map((s) => s.id);
        [ids[idx], ids[to]] = [ids[to], ids[idx]];
        await post(`/api/projects/${p.id}/reorder`, { ids });
        await refresh();
        break;
      }
      case 'gen-seg':
        if (!seg) break;
        await generate([seg.id]);
        break;
      case 'gen-all':
        if (!p || !p.segments.length) return toast('还没有段落', 'warn');
        await generate(null);
        break;
      case 'gen-pending': {
        if (!p) break;
        const ids = p.segments.filter((s) => s.status !== 'done' || !s.audioFile).map((s) => s.id);
        if (!ids.length) return toast('所有段落都已生成', 'info');
        await generate(ids);
        break;
      }
      case 'play-seg':
        if (seg) playSeg(seg);
        break;
      case 'download-seg':
        if (seg && seg.audioFile) {
          const a = document.createElement('a');
          a.href = audioUrl(seg.audioFile);
          a.download = `${(p.name || '配音').slice(0, 20)}-${p.segments.indexOf(seg) + 1}.mp3`;
          a.click();
        }
        break;
      case 'pick-voice':
        if (!seg) break;
        openPicker(target, seg.voiceId, async (vid) => {
          seg.voiceId = vid;
          await patch(`/api/projects/${p.id}/segments/${seg.id}`, { voiceId: vid });
          const nm = target.querySelector('.nm');
          if (nm) nm.textContent = voiceName(vid);
        }, seg.language);
        break;
      case 'pick-default-voice':
        openPicker(target, S.settings.defaultVoice, async (vid) => {
          S.settings.defaultVoice = vid;
          target.querySelector('.nm').textContent = voiceName(vid);
          await put('/api/settings', { defaultVoice: vid }).catch(() => {});
        });
        break;
      case 'import-text':
        openImport();
        break;
      case 'export':
        openExport();
        break;
      case 'refresh-voices':
        try {
          S.voices = await get('/api/voices?force=1');
          toast('音色列表已刷新', 'ok');
          if (S.tab === 'voices') renderVoices();
        } catch (err) {
          toast(err.message, 'err');
        }
        break;
      case 'pick-sample':
        pickSample();
        break;
      case 'preview-voice':
        await previewVoice(id, null);
        break;
      case 'preview-sys':
        await previewVoice(id, target.dataset.lang);
        break;
      case 'del-voice': {
        const v = (S.voices.cloned || []).find((x) => x.id === id);
        if (!v) break;
        if (!(await confirmBox('删除音色', `确定从账号中删除「${v.name}」吗？删除后无法恢复。`, '删除'))) break;
        try {
          await del(`/api/voices/${encodeURIComponent(v.id)}`);
          toast('已删除', 'ok');
          S.voices = await get('/api/voices?force=1');
          renderVoices();
        } catch (err) {
          toast(err.message, 'err');
        }
        break;
      }
      case 'save-settings':
        await saveSettings();
        break;
      case 'test-key':
        await testKey();
        break;
      case 'pick-folder': {
        try {
          const r = await post('/api/pick-folder', {});
          if (r.dir) {
            const inp = $('#exp-dir') || $('#set-export');
            if (inp) inp.value = r.dir;
          }
        } catch (err) {
          toast(err.message, 'warn');
        }
        break;
      }
      case 'open-folder': {
        const dir = target.dataset.dir;
        await post('/api/open-folder', { dir }).catch((err) => toast(err.message, 'err'));
        break;
      }
      case 'open-data':
        await post('/api/open-folder', { dir: S.settings.dataDir }).catch((err) => toast(err.message, 'err'));
        break;
      case 'toggle-play':
        if (audio.paused) audio.play(); else audio.pause();
        break;
      case 'close-dock':
        audio.pause();
        S.playingSeg = '';
        $$('.seg').forEach((n) => n.classList.remove('playing'));
        updateDock();
        break;
      case 'download-current': {
        const cur = p && p.segments.find((s) => s.id === S.playingSeg);
        if (cur) {
          const a = document.createElement('a');
          a.href = audioUrl(cur.audioFile);
          a.download = `${(cur.text || 'audio').slice(0, 12)}.mp3`;
          a.click();
        }
        break;
      }
    }
  } catch (err) {
    toast(err.message || String(err), 'err', 5000);
  }
});

/* 文本与参数修改 */
document.addEventListener('input', async (e) => {
  const t = e.target;
  const card = t.closest('[data-seg]');
  if (!card) return;
  const p = project();
  const seg = p && p.segments.find((s) => s.id === card.dataset.seg);
  if (!seg) return;
  const field = t.dataset.input;
  if (field === 'text') {
    seg.text = t.value;
    autoGrow(t);
    const meta = card.querySelector('.seg-meta span');
    if (meta) meta.textContent = `${segChars(seg)} 字`;
    clearTimeout(seg._t);
    seg._t = setTimeout(() => {
      patch(`/api/projects/${p.id}/segments/${seg.id}`, { text: seg.text }).then(() => renderTopbar()).catch(() => {});
    }, 600);
  } else if (field === 'speed') {
    seg.speed = Number(t.value);
    const out = card.querySelector('.range-wrap output');
    if (out) out.textContent = Number(t.value).toFixed(2).replace(/0$/, '') + 'x';
    clearTimeout(seg._s);
    seg._s = setTimeout(() => {
      patch(`/api/projects/${p.id}/segments/${seg.id}`, { speed: seg.speed }).catch(() => {});
    }, 500);
  }
});

document.addEventListener('focusout', async (e) => {
  const t = e.target;
  if (!(t instanceof HTMLTextAreaElement) || t.dataset.input !== 'text') return;
  const card = t.closest('[data-seg]');
  if (!card) return;
  const p = project();
  const seg = p && p.segments.find((s) => s.id === card.dataset.seg);
  if (!seg) return;
  clearTimeout(seg._t);
  seg.text = t.value;
  await patch(`/api/projects/${p.id}/segments/${seg.id}`, { text: seg.text }).catch(() => {});
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  const card = t.closest('[data-seg]');
  if (!card || !t.dataset.input) return;
  const p = project();
  const seg = p && p.segments.find((s) => s.id === card.dataset.seg);
  if (!seg) return;
  const field = t.dataset.input;
  if (['language', 'emotion'].includes(field)) {
    seg[field] = t.value;
    await patch(`/api/projects/${p.id}/segments/${seg.id}`, { [field]: t.value }).catch(() => {});
  }
});

$$('.rail-btn[data-tab]').forEach((b) => {
  b.addEventListener('click', () => switchTab(b.dataset.tab));
});

/* 帮助 */
function openHelp() {
  modal({
    title: '使用说明',
    width: 620,
    foot: false,
    body: `
      <div style="line-height:1.85;color:var(--text-2);font-size:13px">
        <p><b style="color:var(--text)">1. 填 API Key</b><br>
        到 <span class="kbd">platform.minimaxi.com</span> 注册并创建接口密钥，粘贴到「设置」里，点「测试连接」。</p>
        <p><b style="color:var(--text)">2. 导入文案</b><br>
        左上「导入文案」，按空行分段最省事。每一段就是一次合成，也是字幕的一条时间轴。</p>
        <p><b style="color:var(--text)">3. 克隆自己的声音</b><br>
        「音色」页上传 30 秒左右清晰录音（安静环境、别放背景音乐），等 10～30 秒即可。之后每段都能选它。</p>
        <p><b style="color:var(--text)">4. 多语言</b><br>
        每段可单独选语言；克隆音色切到英文/日文时会保留你的音色和口音特点。</p>
        <p><b style="color:var(--text)">5. 生成与导出</b><br>
        点「生成全部」，完成后「导出」可得到合并 MP3 + SRT 字幕，直接拖进剪辑软件。</p>
        <p style="color:var(--text-3);font-size:12px;margin-bottom:0">计费提示：按字符计费，1 分钟中文口播约 ¥0.1；试听同样计费，试听文本已自动截短。</p>
      </div>`
  });
}

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    generate(null);
  }
});

/* 启动 */
boot();
