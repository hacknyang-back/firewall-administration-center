// Generic CRUD section for list sections of the candidate config
// (zones, interfaces, addresses, services, nat, routes, policies).
import { h, t, toast } from '../core.js';
import { api } from '../api.js';
import { dataTable } from './table.js';
import { openDrawer, confirmDialog } from './overlay.js';
import { btn, iconBtn, errMsg, errorState, panel } from './ui.js';
import { getConfig, mutate } from '../state.js';

/**
 * crudSection({ section, keyField, columns, form(item|null, cfg) => { body, read() }, addLabel, itemName(item),
 *               emptyTitle, emptyText, toolbar, title, rowAttrs, onRows(rows, cfg), sortKey })
 * Renders into a returned element; exposes reload().
 */
export function crudSection(opts) {
  const { section, keyField, form, addLabel, itemName = (x) => x[keyField] } = opts;
  const wrap = h('div');
  let cfg = null;
  const actions = {
    key: '_act', label: h('span.sr-only', t('common.actions')), action: true, sort: false,
    render: (r) => h('div.row', { style: { justifyContent: 'flex-end', gap: '2px' } },
      iconBtn('edit', t('common.edit') + ' ' + itemName(r), () => edit(r)),
      iconBtn('trash', t('common.delete') + ' ' + itemName(r), () => remove(r))),
  };
  const addBtn = btn(addLabel || t('common.add'), { kind: 'primary', icon: 'plus', onclick: () => edit(null), attrs: { 'data-testid': `add-${section}` } });
  const table = dataTable({ columns: [...opts.columns, actions], rows: [], search: true, toolbar: [h('span.grow'), ...(opts.toolbar || []), addBtn],
    emptyTitle: opts.emptyTitle, emptyText: opts.emptyText, emptyAction: btn(addLabel || t('common.add'), { icon: 'plus', onclick: () => edit(null) }),
    rowAttrs: opts.rowAttrs, sortKey: opts.sortKey, caption: opts.title });

  function edit(item) {
    const f = form(item, cfg);
    const save = btn(item ? t('common.save') : t('common.create'), { kind: 'primary', attrs: { 'data-testid': 'drawer-save' }, onclick: async () => {
      let body;
      try { body = f.read(); } catch (e) { toast(e.message, 'error'); return; }
      try {
        if (item) await mutate(api.put(`/config/${section}/${encodeURIComponent(item[keyField])}`, body));
        else await mutate(api.post(`/config/${section}`, body));
      } catch (e) { errBox.textContent = errMsg(e); errBox.hidden = false; return; }
      toast(t('common.saved'), 'ok');
      d.close();
      reload();
    } });
    const errBox = h('div.callout.bad', { hidden: true, role: 'alert' });
    const d = openDrawer({
      title: item ? `${t('common.edit')}: ${itemName(item)}` : (addLabel || t('common.add')),
      body: h('div.stack', errBox, f.body),
      footer: [h('span.left.faint', { style: { fontSize: '12px' } }, t('common.unsaved')), h('button.btn', { type: 'button', onclick: () => d.close() }, t('common.cancel')), save],
    });
  }
  async function remove(item) {
    const ok = await confirmDialog({ title: t('confirm.delete', { name: itemName(item) }), text: t('confirm.deleteText'), confirmLabel: t('common.delete'), danger: true });
    if (!ok) return;
    try { await mutate(api.del(`/config/${section}/${encodeURIComponent(item[keyField])}`)); toast(t('common.deleted'), 'ok'); reload(); }
    catch (e) { toast(errMsg(e), 'error'); }
  }
  async function reload() {
    try { cfg = await getConfig(true); }
    catch (e) { wrap.replaceChildren(errorState(e, reload)); return; }
    if (!wrap.contains(table.el)) wrap.replaceChildren(opts.title ? panel(opts.title, table.el, { flush: true, sub: opts.sub }) : h('div.panel', table.el));
    const rows = cfg[section];
    table.update(rows);
    opts.onRows && opts.onRows(rows, cfg);
  }
  reload();
  return { el: wrap, reload, edit, cfg: () => cfg, table };
}
