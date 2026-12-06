// Data table: sortable columns, text search, optional toolbar slots, empty state, live update().
import { h, t } from '../core.js';
import { icon } from './icons.js';
import { empty } from './ui.js';

/**
 * dataTable({ columns, rows, search, toolbar, emptyTitle, emptyText, emptyAction, rowAttrs, caption, footer })
 *   columns: [{ key, label, render?(row,i), sort?: (row)=>value | false, num?, cls?, width?, text?(row) }]
 *   search: true | (row)=>string  - adds a filter box that matches on column text.
 * Returns { el, update(rows), setFilter(fn) }.
 */
export function dataTable(opts) {
  const { columns, search, toolbar = [], emptyTitle, emptyText, emptyAction, rowAttrs, caption, footer = true } = opts;
  let rows = opts.rows || [];
  let q = '';
  let extraFilter = null;
  let sortKey = opts.sortKey || null, sortDir = opts.sortDir || 1;
  const tbody = h('tbody');
  const thead = h('thead');
  const foot = h('div.tbl-foot');
  const textOf = typeof search === 'function' ? search
    : (r) => columns.map((c) => (c.text ? c.text(r) : r[c.key])).filter((v) => v != null).join(' ');

  function renderHead() {
    thead.replaceChildren(h('tr', columns.map((c) => {
      const sortable = c.sort !== false && !c.action;
      const th = h('th', { class: [c.num ? 'num' : null, sortable ? 'sortable' : null], style: c.width ? { width: c.width } : null, scope: 'col',
        'aria-sort': sortKey === c.key ? (sortDir > 0 ? 'ascending' : 'descending') : null,
        tabindex: sortable ? 0 : null },
      c.label ?? '', sortKey === c.key ? h('span.arrow', sortDir > 0 ? '▲' : '▼') : null);
      if (sortable) {
        const go = () => { if (sortKey === c.key) sortDir = -sortDir; else { sortKey = c.key; sortDir = 1; } renderHead(); renderBody(); };
        th.addEventListener('click', go);
        th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      }
      return th;
    })));
  }

  function renderBody() {
    let list = rows.slice();
    if (q) { const qq = q.toLowerCase(); list = list.filter((r) => String(textOf(r)).toLowerCase().includes(qq)); }
    if (extraFilter) list = list.filter(extraFilter);
    if (sortKey) {
      const c = columns.find((x) => x.key === sortKey);
      const get = typeof c?.sort === 'function' ? c.sort : (r) => r[sortKey];
      list.sort((a, b) => {
        const x = get(a), y = get(b);
        if (typeof x === 'number' && typeof y === 'number') return (x - y) * sortDir;
        return String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true }) * sortDir;
      });
    }
    if (!list.length) {
      tbody.replaceChildren(h('tr', h('td', { colspan: columns.length, style: { height: 'auto' } },
        rows.length ? empty(t('table.noMatch'), t('table.noMatchText'), null, { small: true })
          : empty(emptyTitle || t('table.empty'), emptyText || '', emptyAction, { small: true }))));
    } else {
      tbody.replaceChildren(...list.map((r, i) => h('tr', rowAttrs ? rowAttrs(r, i) : {},
        columns.map((c) => h('td', { class: [c.num ? 'num' : null, c.cls, c.action ? 'act' : null] },
          c.render ? c.render(r, i) : (r[c.key] ?? '–'))))));
    }
    foot.textContent = list.length === rows.length ? t('table.count', { n: rows.length }) : t('table.countFiltered', { n: list.length, total: rows.length });
  }

  const tools = [];
  if (search) {
    const inp = h('input.input.sm', { type: 'search', placeholder: t('common.search'), 'aria-label': t('common.search'),
      oninput: (e) => { q = e.target.value; renderBody(); } });
    tools.push(h('div.search', icon('search'), inp));
  }
  tools.push(...toolbar);
  const table = h('table.tbl', caption ? h('caption.sr-only', caption) : null, thead, tbody);
  const el = h('div.dt',
    tools.length ? h('div.tbl-toolbar', tools) : null,
    h('div.table-wrap', table),
    footer ? foot : null);
  renderHead(); renderBody();
  return {
    el, table, tbody,
    update(newRows) { rows = newRows || []; renderBody(); },
    setFilter(fn) { extraFilter = fn; renderBody(); },
    rows: () => rows,
  };
}
