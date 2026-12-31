const TOKEN = window.__TOKEN__ || '';

export class ApiError extends Error {
  constructor(message, data) {
    super(message);
    this.name = 'ApiError';
    this.data = data || {};
    this.code = (data && data.code) || -1;
  }
}

async function request(path, opts = {}) {
  const headers = Object.assign({ 'X-Token': TOKEN }, opts.headers || {});
  let body = opts.body;
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  }
  let res;
  try {
    res = await fetch(path, { ...opts, headers, body });
  } catch (e) {
    throw new ApiError('无法连接本地服务，请重启软件');
  }
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    const text = await res.text();
    throw new ApiError(text || `HTTP ${res.status}`);
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw new ApiError('服务返回了无法解析的数据');
  }
  if (!res.ok || data.ok === false) {
    throw new ApiError(data.error || `请求失败（HTTP ${res.status}）`, data);
  }
  return data;
}

export const get = (p) => request(p);
export const post = (p, json) => request(p, { method: 'POST', json: json || {} });
export const put = (p, json) => request(p, { method: 'PUT', json: json || {} });
export const patch = (p, json) => request(p, { method: 'PATCH', json: json || {} });
export const del = (p) => request(p, { method: 'DELETE' });
export const sendFile = (p, file) =>
  request(p, {
    method: 'POST',
    body: file,
    headers: { 'Content-Type': file.type || 'application/octet-stream' }
  });

export const audioUrl = (name) => `/api/audio/${encodeURIComponent(name)}?t=${TOKEN}`;
export { TOKEN };
