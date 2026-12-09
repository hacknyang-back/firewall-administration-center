/* HackNyang charts: hand-rolled SVG, no libraries. Follows the dataviz rules used across FAC:
 *  - 2px lines, hairline recessive grid, ONE y-axis, rounded data ends, 2px surface gaps between fills
 *  - legend for >= 2 series, text always in text tokens (never in the series colour)
 *  - every chart has a hover layer (crosshair tooltip on lines, per-mark tooltip on bars/cells/arcs)
 *  - categorical colours come in fixed order: catColor(i) -> var(--cat-1..8); a 9th group folds into "Other"
 *
 * API (all return { el, update(...), destroy() } unless noted)
 *   lineChart({ height, series:[{name,color,values:[{x,y}]}], yFormat, xFormat, area, minMax, ariaLabel, emptyText })
 *       .update(series)  .append(i, point)  (live append to series i, keeps `window` points)
 *   sparkline(values, { width, height, color, label })                          -> <svg> (static)
 *   barList(items:[{label,value,color,sub,title,href}], { format, max })      -> <div> (static)
 *   donut({ items:[{label,value,color?}], size, thickness, format, center:{value,label}, legend:true })
 *   stackedBars({ buckets:[{label, parts:{key:value}}], keys:[{key,name,color}], height, format, xLabelEvery })
 *   heatmap({ rows:[label], cols:[label], value:(r,c)=>n, format, color:'var(--cat-1)', onCell(r,c,v) })
 *   gauge({ value, max, label, format, thresholds:[warnFrac, badFrac] })        (semi-circle meter)
 *   foldOther(items, n=7, otherLabel)  -> items with the tail summed into one "Other" item
 */
import { h } from '../core.js';
const put = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));

export const catColor = (i) => `var(--cat-${(i % 8) + 1})`;
export const OTHER_COLOR = 'var(--text-3)';

function niceMax(v) {
  if (!v || v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
function tipBox() { return h('div.tip', { style: { display: 'none' } }); }
function placeTip(tip, host, x, y) {
  tip.style.display = 'block';
  const w = tip.offsetWidth || 160, W = host.clientWidth || 400;
  tip.style.left = Math.max(0, Math.min(W - w, x + 14 > W - w ? x - w - 14 : x + 14)) + 'px';
  tip.style.top = Math.max(0, y) + 'px';
}

export function foldOther(items, n = 7, otherLabel = 'Other') {
  const sorted = items.slice().sort((a, b) => b.value - a.value);
  if (sorted.length <= n + 1) return sorted;
  const head = sorted.slice(0, n);
  const rest = sorted.slice(n).reduce((a, b) => a + b.value, 0);
  return [...head, { label: otherLabel, value: rest, color: OTHER_COLOR, other: true }];
}

/* ------------------------------------------------------------------ line / area */
export function lineChart(opts) {
  const { height = 200, yFormat = String, xFormat = String, area = true, ariaLabel = '', minMax = 1, window: win = 90 } = opts;
  let series = opts.series || [];
  const el = h('div.chart', { role: 'img', 'aria-label': ariaLabel });
  const tip = tipBox();
  let width = 600;
  const M = { l: 58, r: 12, t: 10, b: 22 };

  function draw() {
    width = Math.max(240, el.clientWidth || width);
    const W = width - M.l - M.r, H = height - M.t - M.b;
    const xs = series.flatMap((s) => s.values.map((p) => p.x));
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const ymax = niceMax(Math.max(minMax, ...series.flatMap((s) => s.values.map((p) => p.y))));
    const sx = (x) => M.l + (x1 === x0 ? W : ((x - x0) / (x1 - x0)) * W);
    const sy = (y) => M.t + H - (y / ymax) * H;
    const svg = h('svg', { width, height, viewBox: `0 0 ${width} ${height}` });
    const g = h('g.axis');
    for (let i = 0; i <= 4; i++) {
      const v = (ymax / 4) * i, y = sy(v);
      g.append(h('line', { class: i === 0 ? 'baseline' : 'gridline', x1: M.l, x2: width - M.r, y1: y, y2: y }),
        h('text', { x: M.l - 8, y: y + 3.5, 'text-anchor': 'end' }, yFormat(v)));
    }
    if (xs.length > 1 && x1 > x0) {
      // a short window can format every tick to the same label: print each distinct label once
      const seen = new Set();
      (W > 360 ? [x0, (x0 + x1) / 2, x1] : [x0, x1]).forEach((x, i, arr) => {
        const label = xFormat(x);
        if (seen.has(label)) return;
        seen.add(label);
        g.append(h('text', { x: sx(x), y: height - 6, 'text-anchor': i === 0 ? 'start' : i === arr.length - 1 ? 'end' : 'middle' }, label));
      });
    }
    svg.append(g);
    series.forEach((s) => {
      if (s.values.length < 2) return;
      const d = s.values.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join('');
      if (area) svg.append(h('path', { d: `${d}L${sx(s.values.at(-1).x)},${sy(0)}L${sx(s.values[0].x)},${sy(0)}Z`, fill: s.color, opacity: 0.1 }));
      svg.append(h('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': s.dash || null }));
      const last = s.values.at(-1);
      svg.append(h('circle', { cx: sx(last.x), cy: sy(last.y), r: 4, fill: s.color, stroke: 'var(--surface)', 'stroke-width': 2 }));
    });
    if (!xs.length) svg.append(h('text', { class: 'axis', x: M.l + W / 2, y: M.t + H / 2, 'text-anchor': 'middle' }, opts.emptyText || ''));
    const cross = h('line.crosshair', { y1: M.t, y2: M.t + H, x1: -10, x2: -10, visibility: 'hidden' });
    const dots = series.map((s) => h('circle', { r: 4, fill: s.color, stroke: 'var(--surface)', 'stroke-width': 2, visibility: 'hidden' }));
    const hit = h('rect', { x: M.l, y: M.t, width: W, height: H, fill: 'transparent' });
    svg.append(cross, ...dots, hit);
    hit.addEventListener('mousemove', (e) => {
      const ref = series.find((s) => s.values.length) || { values: [] };
      if (!ref.values.length) return;
      const rect = svg.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      let best = 0, bd = Infinity;
      ref.values.forEach((p, i) => { const dd = Math.abs(sx(p.x) - mx); if (dd < bd) { bd = dd; best = i; } });
      const X = sx(ref.values[best].x);
      cross.setAttribute('x1', X); cross.setAttribute('x2', X); cross.setAttribute('visibility', 'visible');
      series.forEach((s, i) => { const p = s.values[best]; if (!p) return; dots[i].setAttribute('cx', sx(p.x)); dots[i].setAttribute('cy', sy(p.y)); dots[i].setAttribute('visibility', 'visible'); });
      put(tip, h('div.t-h', xFormat(ref.values[best].x)),
        ...series.map((s) => h('div.t-r', h('i', { style: { background: s.color } }), s.name, h('b', s.values[best] ? yFormat(s.values[best].y) : '–'))));
      placeTip(tip, el, X, M.t);
    });
    hit.addEventListener('mouseleave', () => { tip.style.display = 'none'; cross.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('visibility', 'hidden')); });
    put(el, svg, tip);
  }
  const ro = new ResizeObserver(() => { if (Math.abs((el.clientWidth || 0) - width) > 2) draw(); });
  ro.observe(el);
  setTimeout(draw, 0);
  return {
    el,
    update(s) { series = s; draw(); },
    append(i, p) { const s = series[i]; if (!s) return; s.values.push(p); if (s.values.length > win) s.values.shift(); draw(); },
    destroy() { ro.disconnect(); },
  };
}

/* ------------------------------------------------------------------ sparkline */
export function sparkline(values, { width = 120, height = 28, color = 'var(--series-1)', label = '' } = {}) {
  const max = Math.max(1e-9, ...values);
  const n = values.length;
  const pts = values.map((v, i) => [n < 2 ? width : (i / (n - 1)) * (width - 4) + 2, height - 3 - (v / max) * (height - 6)]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  return h('svg.spark', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label, preserveAspectRatio: 'none' },
    n > 1 ? h('path', { d: `${d}L${pts.at(-1)[0]},${height}L${pts[0][0]},${height}Z`, fill: color, opacity: 0.12 }) : null,
    n > 1 ? h('path', { d, fill: 'none', stroke: color, 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }) : null,
    n ? h('circle', { cx: pts.at(-1)[0], cy: pts.at(-1)[1], r: 2.5, fill: color }) : null);
}

/* ------------------------------------------------------------------ bar list */
export function barList(items, { format = String, max } = {}) {
  const m = max ?? Math.max(1, ...items.map((i) => i.value));
  return h('div.hitlist', items.map((it) => {
    const row = h(it.href ? 'a.hl-row' : 'div.hl-row', { href: it.href || null, title: it.title || `${it.label}: ${format(it.value)}` },
      h('span.hl-id', it.sub ?? ''),
      h('div.hl-name', h('span', it.label),
        h('div.hl-track', h('div.hl-fill', { style: { width: Math.max(0.5, (it.value / m) * 100) + '%', background: it.color || 'var(--series-1)' } }))),
      h('span.hl-val', format(it.value)));
    return row;
  }));
}

/* ------------------------------------------------------------------ donut */
export function donut(opts) {
  const { size = 150, thickness = 18, format = String, legend = true, ariaLabel = '' } = opts;
  const el = h('div.donut', { role: 'img', 'aria-label': ariaLabel });
  const tip = tipBox();
  function draw(items, center) {
    items = items.map((it, i) => ({ ...it, color: it.color || catColor(i) }));
    const total = items.reduce((a, b) => a + b.value, 0);
    const r = size / 2 - 2, ri = r - thickness, cx = size / 2, cy = size / 2;
    const svg = h('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}` });
    svg.append(h('circle', { cx, cy, r: (r + ri) / 2, fill: 'none', stroke: 'var(--surface-3)', 'stroke-width': thickness }));
    let a0 = -Math.PI / 2;
    const gap = items.filter((x) => x.value > 0).length > 1 ? 0.025 : 0;
    items.forEach((it) => {
      if (!total || it.value <= 0) return;
      const span = (it.value / total) * Math.PI * 2;
      const a1 = a0 + span;
      const s0 = a0 + gap / 2, s1 = Math.max(s0 + 0.001, a1 - gap / 2);
      const large = s1 - s0 > Math.PI ? 1 : 0;
      const P = (rad, a) => `${(cx + rad * Math.cos(a)).toFixed(2)},${(cy + rad * Math.sin(a)).toFixed(2)}`;
      const d = span >= Math.PI * 2 - 0.001
        ? `M${P(r, 0)}A${r},${r} 0 1 1 ${P(r, Math.PI)}A${r},${r} 0 1 1 ${P(r, 0)}M${P(ri, 0)}A${ri},${ri} 0 1 0 ${P(ri, Math.PI)}A${ri},${ri} 0 1 0 ${P(ri, 0)}Z`
        : `M${P(r, s0)}A${r},${r} 0 ${large} 1 ${P(r, s1)}L${P(ri, s1)}A${ri},${ri} 0 ${large} 0 ${P(ri, s0)}Z`;
      const seg = h('path', { d, fill: it.color, 'fill-rule': 'evenodd', class: 'seg' });
      seg.addEventListener('mousemove', (e) => {
        const b = el.getBoundingClientRect();
        put(tip, h('div.t-r', h('i', { style: { background: it.color, height: '10px', width: '10px' } }), it.label, h('b', `${format(it.value)} · ${Math.round((it.value / total) * 100)}%`)));
        placeTip(tip, el, e.clientX - b.left, e.clientY - b.top - 10);
      });
      seg.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
      svg.append(seg);
      a0 = a1;
    });
    const c = center || { value: format(total), label: '' };
    svg.append(h('text', { x: cx, y: cy + (c.label ? 2 : 6), 'text-anchor': 'middle', class: 'd-val' }, String(c.value)),
      c.label ? h('text', { x: cx, y: cy + 18, 'text-anchor': 'middle', class: 'd-lbl' }, c.label) : null);
    const leg = legend ? h('ul.d-legend', items.map((it) => h('li', h('i', { style: { background: it.color } }), h('span.d-name', it.label),
      h('b', format(it.value)), h('span.faint', total ? Math.round((it.value / total) * 100) + '%' : '')))) : null;
    put(el, h('div.d-plot', svg, tip), leg);
  }
  draw(opts.items || [], opts.center);
  return { el, update(items, center) { draw(items, center); }, destroy() {} };
}

/* ------------------------------------------------------------------ stacked bars (time buckets) */
export function stackedBars(opts) {
  const { height = 160, format = String, ariaLabel = '', xLabelEvery = 0 } = opts;
  let keys = opts.keys || [];
  const el = h('div.chart', { role: 'img', 'aria-label': ariaLabel });
  const tip = tipBox();
  let buckets = opts.buckets || [];
  let width = 600;
  const M = { l: 40, r: 8, t: 8, b: 20 };
  function draw() {
    width = Math.max(220, el.clientWidth || width);
    const W = width - M.l - M.r, H = height - M.t - M.b;
    const totals = buckets.map((b) => keys.reduce((a, k) => a + (b.parts[k.key] || 0), 0));
    const ymax = niceMax(Math.max(1, ...totals));
    const n = Math.max(1, buckets.length);
    const bw = W / n, barW = Math.max(2, Math.min(26, bw - 3));
    const sy = (v) => (v / ymax) * H;
    const svg = h('svg', { width, height, viewBox: `0 0 ${width} ${height}` });
    const g = h('g.axis');
    [0, 0.5, 1].forEach((f, i) => {
      const y = M.t + H - f * H;
      g.append(h('line', { class: i === 0 ? 'baseline' : 'gridline', x1: M.l, x2: width - M.r, y1: y, y2: y }),
        h('text', { x: M.l - 6, y: y + 3.5, 'text-anchor': 'end' }, format(ymax * f)));
    });
    const every = xLabelEvery || Math.ceil(n / Math.max(2, Math.floor(W / 64)));
    buckets.forEach((b, i) => { if (i % every === 0) g.append(h('text', { x: M.l + i * bw + bw / 2, y: height - 5, 'text-anchor': 'middle' }, b.label)); });
    svg.append(g);
    buckets.forEach((b, i) => {
      let y = M.t + H;
      const x = M.l + i * bw + (bw - barW) / 2;
      const segs = keys.filter((k) => (b.parts[k.key] || 0) > 0);
      segs.forEach((k, j) => {
        const hgt = sy(b.parts[k.key]);
        const top = j === segs.length - 1;
        const gapPx = j > 0 ? 1 : 0;
        y -= hgt;
        svg.append(h('rect', { x, y: y + gapPx, width: barW, height: Math.max(0.5, hgt - gapPx), rx: top ? Math.min(3, barW / 2) : 0, fill: k.color }));
      });
      const hit = h('rect', { x: M.l + i * bw, y: M.t, width: bw, height: H, fill: 'transparent' });
      hit.addEventListener('mousemove', () => {
        put(tip, h('div.t-h', b.title || b.label), ...keys.map((k) => h('div.t-r', h('i', { style: { background: k.color } }), k.name, h('b', format(b.parts[k.key] || 0)))));
        placeTip(tip, el, M.l + i * bw + bw / 2, M.t);
      });
      hit.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
      svg.append(hit);
    });
    put(el, svg, tip);
  }
  const ro = new ResizeObserver(() => { if (Math.abs((el.clientWidth || 0) - width) > 2) draw(); });
  ro.observe(el);
  setTimeout(draw, 0);
  return { el, update(b, k) { buckets = b; if (k) keys = k; draw(); }, destroy() { ro.disconnect(); } };
}

/* ------------------------------------------------------------------ heatmap / matrix */
export function heatmap(opts) {
  const { format = String, color = 'var(--cat-1)', ariaLabel = '', onCell, rowLabel = '', colLabel = '' } = opts;
  const el = h('div.heat', { role: 'table', 'aria-label': ariaLabel });
  const tip = tipBox();
  function draw(rows, cols, value) {
    const vals = rows.flatMap((r) => cols.map((c) => value(r, c) || 0));
    const max = Math.max(1, ...vals);
    const grid = h('div.heat-grid', { style: { gridTemplateColumns: `minmax(56px, max-content) repeat(${cols.length}, minmax(34px, 1fr))` } },
      h('div.heat-corner', h('span', rowLabel), h('span', colLabel)),
      cols.map((c) => h('div.heat-col', { role: 'columnheader', title: c }, c)),
      rows.map((r) => [h('div.heat-row', { role: 'rowheader' }, r), ...cols.map((c) => {
        const v = value(r, c) || 0;
        const f = v ? 0.14 + 0.86 * Math.sqrt(v / max) : 0;
        const cell = h(onCell && v ? 'button.heat-cell' : 'div.heat-cell', { type: onCell && v ? 'button' : null, role: 'cell',
          style: { '--f': f, '--c': color }, class: v ? (f > 0.55 ? 'hot' : null) : 'zero', 'aria-label': `${r} → ${c}: ${format(v)}` }, v ? format(v) : '');
        cell.addEventListener('mousemove', (e) => {
          const b = el.getBoundingClientRect();
          put(tip, h('div.t-h', `${r} → ${c}`), h('div.t-r', h('b', { style: { marginLeft: 0, paddingLeft: 0 } }, format(v))));
          placeTip(tip, el, e.clientX - b.left, e.clientY - b.top + 12);
        });
        cell.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
        if (onCell && v) cell.addEventListener('click', () => onCell(r, c, v));
        return cell;
      })]));
    put(el, grid, tip);
  }
  draw(opts.rows || [], opts.cols || [], opts.value || (() => 0));
  return { el, update(rows, cols, value) { draw(rows, cols, value); }, destroy() {} };
}

/* ------------------------------------------------------------------ gauge */
export function gauge(opts) {
  const { size = 120, format = (v) => Math.round(v), thresholds = [0.7, 0.9], label = '' } = opts;
  const el = h('div.gauge');
  function draw(value, max) {
    const f = Math.max(0, Math.min(1, max ? value / max : 0));
    const r = size / 2 - 8, cx = size / 2, cy = size / 2 + 4;
    const P = (a) => `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
    const a0 = Math.PI, a1 = Math.PI + f * Math.PI;
    const col = f >= thresholds[1] ? 'var(--deny)' : f >= thresholds[0] ? 'var(--warn)' : 'var(--ok)';
    put(el, h('svg', { width: size, height: size / 2 + 18, viewBox: `0 0 ${size} ${size / 2 + 18}`, role: 'img', 'aria-label': `${label} ${format(value)}` },
      h('path', { d: `M${P(a0)}A${r},${r} 0 0 1 ${P(2 * Math.PI)}`, fill: 'none', stroke: 'var(--surface-3)', 'stroke-width': 9, 'stroke-linecap': 'round' }),
      f > 0 ? h('path', { d: `M${P(a0)}A${r},${r} 0 0 1 ${P(a1)}`, fill: 'none', stroke: col, 'stroke-width': 9, 'stroke-linecap': 'round' }) : null,
      h('text', { x: cx, y: cy - 4, 'text-anchor': 'middle', class: 'd-val' }, format(value)),
      h('text', { x: cx, y: cy + 12, 'text-anchor': 'middle', class: 'd-lbl' }, label)));
  }
  draw(opts.value || 0, opts.max || 1);
  return { el, update(v, m) { draw(v, m ?? opts.max); }, destroy() {} };
}

/* ------------------------------------------------------------------ heat strip (rows x time buckets) */
/* heatStrip({ rows:[{key,label,color}], buckets:[{t,label}], value:(rowKey, i)=>n, format, onCell(rowKey,i,v), ariaLabel })
 * One row per category (severity, event kind); cell intensity is sequential within the row's hue
 * (sqrt scale over the whole strip, so rows stay comparable). Empty cells keep a faint grid.
 * .update(rows, buckets, value) re-draws. Hover shows "row · bucket: n". */
export function heatStrip(opts) {
  const { format = String, ariaLabel = '', onCell } = opts;
  const el = h('div.hstrip', { role: 'img', 'aria-label': ariaLabel });
  const tip = tipBox();
  function draw(rows, buckets, value) {
    const vals = rows.flatMap((r) => buckets.map((_, i) => value(r.key, i) || 0));
    const max = Math.max(1, ...vals);
    const n = Math.max(1, buckets.length);
    const every = Math.ceil(n / 8);
    const grid = h('div.hs-grid', { style: { gridTemplateColumns: `minmax(70px, max-content) repeat(${n}, minmax(0, 1fr)) minmax(34px, max-content)` } });
    rows.forEach((r) => {
      grid.append(h('div.hs-lbl', h('i', { style: { background: r.color } }), r.label));
      let tot = 0;
      buckets.forEach((b, i) => {
        const v = value(r.key, i) || 0; tot += v;
        const f = v ? 0.18 + 0.82 * Math.sqrt(v / max) : 0;
        const c = h(onCell && v ? 'button.hs-c' : 'div.hs-c', { type: onCell && v ? 'button' : null, class: v ? null : 'z', style: { '--f': f, '--c': r.color }, 'aria-label': `${r.label} ${b.label}: ${format(v)}` });
        c.addEventListener('mousemove', (e) => {
          const bb = el.getBoundingClientRect();
          put(tip, h('div.t-h', b.title || b.label), h('div.t-r', h('i', { style: { background: r.color } }), r.label, h('b', format(v))));
          placeTip(tip, el, e.clientX - bb.left, e.clientY - bb.top + 14);
        });
        c.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
        if (onCell && v) c.addEventListener('click', () => onCell(r.key, i, v));
        grid.append(c);
      });
      grid.append(h('div.hs-tot', format(tot)));
    });
    grid.append(h('div'), ...buckets.map((b, i) => h('div.hs-x', i % every === 0 ? b.label : '')), h('div'));
    put(el, grid, tip);
  }
  draw(opts.rows || [], opts.buckets || [], opts.value || (() => 0));
  return { el, update(rows, buckets, value) { draw(rows, buckets, value); }, destroy() {} };
}

/* ------------------------------------------------------------------ stacked area (live, multiple series) */
/* stackedArea({ height, series:[{name,color,values:[{x,y}]}], yFormat, xFormat, ariaLabel, cap })
 * Series stacked bottom-up in the given order (keep the order fixed so colours follow the entity).
 * Optional cap: a dashed reference line (e.g. the configured bandwidth) labelled with cap.label. */
export function stackedArea(opts) {
  const { height = 200, yFormat = String, xFormat = String, ariaLabel = '' } = opts;
  let series = opts.series || [], cap = opts.cap || null;
  const el = h('div.chart', { role: 'img', 'aria-label': ariaLabel });
  const tip = tipBox();
  let width = 600;
  const M = { l: 58, r: 12, t: 12, b: 22 };
  function draw() {
    width = Math.max(240, el.clientWidth || width);
    const W = width - M.l - M.r, H = height - M.t - M.b;
    const xs = [...new Set(series.flatMap((s) => s.values.map((p) => p.x)))].sort((a, b) => a - b);
    const at = (s, x) => s.values.find((p) => p.x === x)?.y || 0;
    const stack = xs.map((x) => { let acc = 0; return series.map((s) => { const y0 = acc; acc += at(s, x); return [y0, acc]; }); });
    const top = Math.max(cap?.value || 0, ...stack.map((st) => st.length ? st.at(-1)[1] : 0), 1);
    const ymax = niceMax(top * 1.05);
    const x0 = xs[0], x1 = xs.at(-1);
    const sx = (x) => M.l + (x1 === x0 ? W : ((x - x0) / (x1 - x0)) * W);
    const sy = (y) => M.t + H - (y / ymax) * H;
    const svg = h('svg', { width, height, viewBox: `0 0 ${width} ${height}` });
    const g = h('g.axis');
    for (let i = 0; i <= 4; i++) {
      const v = (ymax / 4) * i, y = sy(v);
      g.append(h('line', { class: i === 0 ? 'baseline' : 'gridline', x1: M.l, x2: width - M.r, y1: y, y2: y }), h('text', { x: M.l - 8, y: y + 3.5, 'text-anchor': 'end' }, yFormat(v)));
    }
    if (xs.length > 1) [x0, x1].forEach((x, i) => g.append(h('text', { x: sx(x), y: height - 6, 'text-anchor': i ? 'end' : 'start' }, xFormat(x))));
    svg.append(g);
    if (xs.length > 1) {
      series.forEach((s, si) => {
        const upper = xs.map((x, i) => `${sx(x).toFixed(1)},${sy(stack[i][si][1]).toFixed(1)}`);
        const lower = xs.map((x, i) => `${sx(x).toFixed(1)},${sy(stack[i][si][0]).toFixed(1)}`).reverse();
        svg.append(h('path', { d: `M${upper.join('L')}L${lower.join('L')}Z`, fill: s.color, opacity: 0.85, stroke: 'var(--surface)', 'stroke-width': 1 }));
      });
    } else {
      svg.append(h('text', { class: 'axis', x: M.l + W / 2, y: M.t + H / 2, 'text-anchor': 'middle' }, opts.emptyText || ''));
    }
    if (cap?.value) {
      const y = sy(cap.value);
      svg.append(h('line', { x1: M.l, x2: width - M.r, y1: y, y2: y, class: 'cap-line' }), h('text', { x: width - M.r - 4, y: y - 5, 'text-anchor': 'end', class: 'cap-lbl' }, cap.label || ''));
    }
    const cross = h('line.crosshair', { y1: M.t, y2: M.t + H, x1: -10, x2: -10, visibility: 'hidden' });
    const hit = h('rect', { x: M.l, y: M.t, width: W, height: H, fill: 'transparent' });
    svg.append(cross, hit);
    hit.addEventListener('mousemove', (e) => {
      if (!xs.length) return;
      const mx = e.clientX - svg.getBoundingClientRect().left;
      let bi = 0, bd = Infinity;
      xs.forEach((x, i) => { const d = Math.abs(sx(x) - mx); if (d < bd) { bd = d; bi = i; } });
      const X = sx(xs[bi]);
      cross.setAttribute('x1', X); cross.setAttribute('x2', X); cross.setAttribute('visibility', 'visible');
      put(tip, h('div.t-h', xFormat(xs[bi])), ...series.slice().reverse().map((s) => h('div.t-r', h('i', { style: { background: s.color } }), s.name, h('b', yFormat(at(s, xs[bi]))))));
      placeTip(tip, el, X, M.t);
    });
    hit.addEventListener('mouseleave', () => { tip.style.display = 'none'; cross.setAttribute('visibility', 'hidden'); });
    put(el, svg, tip);
  }
  const ro = new ResizeObserver(() => { if (Math.abs((el.clientWidth || 0) - width) > 2) draw(); });
  ro.observe(el);
  setTimeout(draw, 0);
  return { el, update(s, c) { series = s; if (c !== undefined) cap = c; draw(); }, destroy() { ro.disconnect(); } };
}
