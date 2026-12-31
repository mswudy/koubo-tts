export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function el(tag, attrs = {}, html) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v);
  }
  if (html !== undefined) n.innerHTML = html;
  return n;
}

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function fmtDur(ms) {
  if (!ms || ms < 0) return '0:00';
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtChars(n) {
  n = Number(n) || 0;
  if (n >= 10000) return (n / 10000).toFixed(1) + ' 万';
  return String(n);
}

export function fmtDate(ts) {
  const d = new Date(ts);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

let toastHost = null;
export function toast(msg, type = 'info', ms = 3200) {
  toastHost = toastHost || document.getElementById('toasts');
  const t = el('div', { class: `toast ${type}` }, esc(msg));
  toastHost.appendChild(t);
  setTimeout(() => {
    t.style.opacity = '0';
    t.style.transform = 'translateY(6px)';
    t.style.transition = '0.2s';
    setTimeout(() => t.remove(), 220);
  }, ms);
  return t;
}

/** 通用弹窗，返回 {close, el}；buttons: [{label, cls, onClick(close)}] */
export function modal({ title, body, width, buttons = [], foot = true }) {
  const root = document.getElementById('modal-root');
  root.innerHTML = '';
  root.classList.add('show');
  const wrap = el('div', { class: 'modal-mask' });
  const box = el('div', { class: 'modal' });
  if (width) box.style.width = `min(${width}px, 92vw)`;
  const head = el('div', { class: 'modal-head' });
  head.innerHTML = `<span>${esc(title)}</span>`;
  const x = el('button', { class: 'btn btn-ghost btn-icon x', title: '关闭' }, '✕');
  head.appendChild(x);
  const bodyEl = el('div', { class: 'modal-body' });
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else if (body) bodyEl.appendChild(body);
  box.appendChild(head);
  box.appendChild(bodyEl);
  const close = () => {
    root.classList.remove('show');
    root.innerHTML = '';
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  x.onclick = close;
  wrap.onclick = close;
  document.addEventListener('keydown', onKey);
  if (foot && buttons.length) {
    const f = el('div', { class: 'modal-foot' });
    for (const b of buttons) {
      const btn = el('button', { class: `btn ${b.cls || ''}` }, esc(b.label));
      btn.onclick = () => b.onClick ? b.onClick(close, btn) : close();
      f.appendChild(btn);
    }
    box.appendChild(f);
  }
  root.appendChild(wrap);
  root.appendChild(box);
  return { close, el: bodyEl, box };
}

export function confirmBox(title, message, okText = '确定') {
  return new Promise((resolve) => {
    modal({
      title,
      body: `<div style="line-height:1.7;color:var(--text-2)">${esc(message)}</div>`,
      width: 420,
      buttons: [
        { label: '取消', onClick: (c) => { c(); resolve(false); } },
        { label: okText, cls: 'btn-primary', onClick: (c) => { c(); resolve(true); } }
      ]
    });
  });
}

/** 输入弹窗（替代 window.prompt，Electron 不支持原生 prompt） */
export function promptBox(title, defaultValue = '', hint = '') {
  return new Promise((resolve) => {
    const box = el('div', {}, `
      ${hint ? `<div class="hint" style="margin-bottom:8px">${esc(hint)}</div>` : ''}
      <input class="input" id="pm-input" value="${esc(defaultValue)}">
    `);
    const m = modal({
      title,
      body: box,
      width: 420,
      buttons: [
        { label: '取消', onClick: (c) => { c(); resolve(null); } },
        {
          label: '确定',
          cls: 'btn-primary',
          onClick: (c) => {
            const v = box.querySelector('#pm-input').value;
            c();
            resolve(v);
          }
        }
      ]
    });
    const input = box.querySelector('#pm-input');
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const v = input.value;
        m.close();
        resolve(v);
      }
    });
    setTimeout(() => {
      input.focus();
      input.select();
    }, 50);
  });
}

export function debounce(fn, ms = 300) {
  let t = 0;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function autoGrow(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight + 2, 420) + 'px';
}

export const ICON = {
  play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  stop: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  spark: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>',
  dl: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0 4-4m-4 4-4-4"/><path d="M5 19h14"/></svg>',
  up: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 19V5m0 0-6 6m6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14m0 0 6-6m-6 6-6-6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V6a4 4 0 0 1 4-4Z"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v4"/></svg>',
  folder: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>'
};
