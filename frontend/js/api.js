// Thin REST client for the FAC backend. Every mutating call sends X-FAC-Request
// (CSRF guard). All functions return parsed JSON or throw ApiError.
export class ApiError extends Error {
  constructor(status, detail) { super(typeof detail === 'string' ? detail : JSON.stringify(detail)); this.status = status; this.detail = detail; }
}
async function req(method, path, body) {
  const opt = { method, headers: { 'X-FAC-Request': '1' }, credentials: 'same-origin' };
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const r = await fetch('/api' + path, opt);
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) {
    if (r.status === 401) window.dispatchEvent(new CustomEvent('fac:unauthorized'));
    throw new ApiError(r.status, data && data.detail !== undefined ? data.detail : data);
  }
  return data;
}
export const api = {
  get: (p) => req('GET', p),
  post: (p, b = {}) => req('POST', p, b),
  put: (p, b) => req('PUT', p, b),
  del: (p) => req('DELETE', p),
};
// Current apply/monitor target: 'host' (this machine) or 'lab' (practice namespaces)
export const target = {
  get: () => localStorage.getItem('fac.target') || 'host',
  set: (t) => { localStorage.setItem('fac.target', t); window.dispatchEvent(new CustomEvent('fac:target', { detail: t })); },
};
