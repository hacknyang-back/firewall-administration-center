/* Education area - tiny DOM helpers (self-contained so the edu modules do not
 * depend on the admin shell's internals). */
const SVG_NS = 'http://www.w3.org/2000/svg';

function build(ns, tag, attrs, children) {
  let name = tag, id = null; const classes = [];
  const m = tag.match(/^([a-zA-Z0-9-]*)((?:[.#][\w-]+)*)$/);
  if (m) {
    name = m[1] || 'div';
    (m[2].match(/[.#][\w-]+/g) || []).forEach((p) => (p[0] === '.' ? classes.push(p.slice(1)) : (id = p.slice(1))));
  }
  const el = ns ? document.createElementNS(ns, name) : document.createElement(name);
  if (id) el.setAttribute('id', id);
  if (classes.length) el.setAttribute('class', classes.join(' '));
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') {
        const extra = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
        if (!extra) continue;
        const cur = el.getAttribute('class');
        el.setAttribute('class', cur ? cur + ' ' + extra : extra);
      } else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sv == null) continue;
          if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv;
        }
      } else if (k === 'dataset') {
        Object.entries(v).forEach(([dk, dv]) => { if (dv != null) el.dataset[dk] = dv; });
      } else if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === 'html') {
        el.innerHTML = v;
      } else if (!ns && (k === 'value' || k === 'checked' || k === 'disabled')) {
        el[k] = v;
      } else {
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  const add = (c) => {
    if (c === null || c === undefined || c === false || c === true) return;
    if (Array.isArray(c)) return c.forEach(add);
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  children.forEach(add);
  return el;
}

function norm(attrs, children) {
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    if (attrs !== undefined && attrs !== null) children.unshift(attrs);
    attrs = {};
  }
  return [attrs, children];
}

/** HTML element builder: h('div.card', {onclick}, 'text', child) */
export function h(tag, attrs, ...children) { [attrs, children] = norm(attrs, children); return build(null, tag, attrs, children); }
/** SVG element builder */
export function s(tag, attrs, ...children) { [attrs, children] = norm(attrs, children); return build(SVG_NS, tag, attrs, children); }

/** pick a bilingual value: {ko, en} | string */
export function L(v, lang) {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  return v[lang] ?? v.en ?? v.ko ?? '';
}

/** tiny inline markup: **bold**, `code` -> nodes */
export function rich(text) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    out.push(t[0] === '*' ? h('strong', t.slice(2, -2)) : h('code.edu-ic', t.slice(1, -1)));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export const store = {
  get(k, d) { try { const v = localStorage.getItem('fac.edu.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('fac.edu.' + k, JSON.stringify(v)); } catch { /* ignore */ } },
  del(k) { try { localStorage.removeItem('fac.edu.' + k); } catch { /* ignore */ } },
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** make sure edu.css is loaded even if the shell did not link it */
export function ensureCss() {
  if (document.querySelector('link[data-edu-css]') || [...document.styleSheets].some((x) => (x.href || '').endsWith('/css/edu.css'))) return;
  document.head.appendChild(h('link', { rel: 'stylesheet', href: '/css/edu.css', 'data-edu-css': '1' }));
}

/** HackNyang cat (inline so it can be animated) */
export function cat(mood = 'idle', size = 56) {
  return s('svg', { viewBox: '0 0 128 112', width: size, height: size * 112 / 128, class: ['edu-cat', 'is-' + mood], 'aria-hidden': 'true' },
    s('g.edu-cat-head',
      s('path', { d: 'M10 6 L42 30 Q64 22 86 30 L118 6 Q124 40 118 60 Q122 104 64 106 Q6 104 10 60 Q4 40 10 6 Z', fill: '#E87532' }),
      s('path.edu-cat-earl', { d: 'M18 16 L36 32 L20 42 Z', fill: '#7A4A2E' }),
      s('path.edu-cat-earr', { d: 'M110 16 L92 32 L108 42 Z', fill: '#7A4A2E' }),
      s('rect', { x: 22, y: 46, width: 84, height: 38, rx: 12, fill: '#0F1720' }),
      mood === 'sad'
        ? s('g', s('path', { d: 'M36 58 L48 70 M48 58 L36 70', stroke: '#F87171', 'stroke-width': 5, 'stroke-linecap': 'round' }),
          s('path', { d: 'M58 70 L78 70', stroke: '#F87171', 'stroke-width': 5, 'stroke-linecap': 'round' }))
        : mood === 'happy'
          ? s('g', s('path', { d: 'M34 68 Q42 56 50 68', fill: 'none', stroke: '#4ADE80', 'stroke-width': 5, 'stroke-linecap': 'round' }),
            s('path', { d: 'M62 68 Q70 56 78 68', fill: 'none', stroke: '#4ADE80', 'stroke-width': 5, 'stroke-linecap': 'round' }))
          : s('g', s('path', { d: 'M36 56 L48 65 L36 74', fill: 'none', stroke: '#FFFFFF', 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
            s('rect.edu-cat-cursor', { x: 54, y: 70, width: 18, height: 5, rx: 2, fill: '#FFFFFF' }))));
}

/** paw glyph used for difficulty */
export function paw(filled = true) {
  return s('svg', { viewBox: '0 0 24 24', width: 14, height: 14, class: ['edu-paw', filled ? 'on' : 'off'], 'aria-hidden': 'true' },
    s('ellipse', { cx: 12, cy: 16, rx: 5.5, ry: 4.5 }),
    s('circle', { cx: 5, cy: 10, r: 2.4 }), s('circle', { cx: 9.5, cy: 6, r: 2.4 }),
    s('circle', { cx: 14.5, cy: 6, r: 2.4 }), s('circle', { cx: 19, cy: 10, r: 2.4 }));
}
