/* Network change preview + post-apply verification (interfaces, VLANs, static routes).
 *
 *   const np = netPlanPanel(ctx, { kind: 'interfaces' | 'routes' });  el.append(np.el);  np.reload();
 *
 * POST /api/net/plan   {target}                    -> ops [{op, cmd, why}], errors, warnings, changes
 * POST /api/net/verify {target, use_running:true}  -> checks [{ok, what/check, detail}]
 * Changes are applied through the normal Validate -> Apply -> Confirm flow (the network applier joins
 * the confirm timer and is rolled back automatically when the operator does not confirm).
 */
import { h, t, registerStrings } from '../core.js';
import { api, target } from '../api.js';
import { panel, btn, chip, errorState, callout } from './ui.js';
import { applyDialog, validateNow } from './applyflow.js';
import { onApply } from '../state.js';
const put = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));

registerStrings('ko', {
  'np.title': '변경 미리보기', 'np.sub': '후보 구성 → 실제 커널 상태 비교 (ip link/addr/route)', 'np.none': '변경할 것이 없습니다: 커널 상태가 후보 구성과 같습니다.',
  'np.changes': '{n}개 작업', 'np.errors': '적용할 수 없는 변경', 'np.warnings': '주의', 'np.reload': '다시 비교', 'np.apply': '검증 후 적용',
  'np.applyHint': '적용하면 확인 타이머가 시작됩니다. 관리 연결이 끊기면 확인하지 못하므로 자동으로 이전 상태로 롤백됩니다.',
  'np.verify': '적용 결과 검증', 'np.verifyRun': '지금 검증', 'np.verifyOk': '실행 구성의 모든 항목이 커널에 있습니다 ({n}개 확인)', 'np.verifyBad': '{n}개 항목이 커널과 다릅니다',
  'np.verifyNone': '검증할 관리 대상 인터페이스·라우트가 없습니다.', 'np.mgmt': '관리 주소 보호: {ips}',
});
registerStrings('en', {
  'np.title': 'Change preview', 'np.sub': 'candidate → live kernel state (ip link/addr/route)', 'np.none': 'Nothing to change: the kernel already matches the candidate.',
  'np.changes': '{n} operations', 'np.errors': 'Changes that cannot be applied', 'np.warnings': 'Warnings', 'np.reload': 'Compare again', 'np.apply': 'Validate & apply',
  'np.applyHint': 'Applying starts the confirm timer. If the change cuts your management connection you cannot confirm, and FAC rolls back automatically.',
  'np.verify': 'Verify applied state', 'np.verifyRun': 'Verify now', 'np.verifyOk': 'Every item of the running configuration is present in the kernel ({n} checks)', 'np.verifyBad': '{n} items differ from the kernel',
  'np.verifyNone': 'No managed interfaces or routes to verify.', 'np.mgmt': 'Management address protected: {ips}',
});

const OPK = (op) => (/add|create|up\b/.test(op) ? 'add' : /del|remove|down|flush/.test(op) ? 'del' : '');

export function netPlanPanel(ctx, { kind = 'interfaces' } = {}) {
  const planBox = h('div', { dataset: { np: 'plan' } });
  const verBox = h('div', { dataset: { np: 'verify' } });
  const reloadB = btn(t('np.reload'), { sm: true, icon: 'refresh', onclick: () => reload() });
  const applyB = btn(t('np.apply'), { sm: true, kind: 'primary', icon: 'play', onclick: async () => { const v = await validateNow(); if (v.ok) { await applyDialog(); reload(); verify(); } } });
  const verB = btn(t('np.verifyRun'), { sm: true, icon: 'check', onclick: () => verify() });

  async function reload() {
    try {
      const p = await api.post('/net/plan', { target: target.get() });
      if (!ctx.isCurrent()) return;
      const ops = kind === 'routes' ? p.ops.filter((o) => /route/.test(o.op + o.cmd)) : p.ops;
      put(planBox, h('div.stack', { style: { gap: '8px' } },
        p.errors.length ? callout('bad', 'alert', h('p', h('strong', t('np.errors'))), h('ul', p.errors.map((e) => h('li', e)))) : null,
        p.warnings.length ? callout('warn', 'alert', h('p', h('strong', t('np.warnings'))), h('ul', p.warnings.map((e) => h('li', e)))) : null,
        ops.length ? h('div.plan-ops', ops.map((o) => h('div.plan-op', { dataset: { op: o.op } }, h('span.op', { class: OPK(o.op) }, o.op), h('div', h('code', o.cmd), h('span.why', o.why)))))
          : h('p.faint.sm', { style: { margin: 0 } }, '✓ ' + t('np.none')),
        ops.length ? h('div.row', h('span.faint.sm', { style: { flex: 1 } }, t('np.applyHint')), applyB) : null));
      panelEl.querySelector('.np-count')?.replaceChildren(chip(t('np.changes', { n: ops.length }), ops.length ? 'warn' : 'ok'));
    } catch (e) { put(planBox, errorState(e, reload)); }
  }
  async function verify() {
    try {
      const v = await api.post('/net/verify', { target: target.get(), use_running: true });
      if (!ctx.isCurrent()) return;
      const checks = kind === 'routes' ? v.checks.filter((c) => /route/i.test(JSON.stringify(c))) : v.checks;
      const bad = checks.filter((c) => !c.ok);
      put(verBox, !checks.length ? h('p.faint.sm', { style: { margin: 0 } }, t('np.verifyNone')) : h('div.stack', { style: { gap: '6px' } },
        chip((bad.length ? '▲ ' + t('np.verifyBad', { n: bad.length }) : '✓ ' + t('np.verifyOk', { n: checks.length })), bad.length ? 'bad' : 'ok'),
        h('div.verify-list', checks.map((c) => h('div', { dataset: { ok: String(!!c.ok) } }, h('span', { class: c.ok ? 'y' : 'n' }, c.ok ? '✓' : '✕'),
          h('span.mono', c.what || c.check || c.item || c.name || '–'), h('span.faint', c.detail || c.error || c.expected || ''))))));
    } catch (e) { put(verBox, errorState(e, verify)); }
  }
  const panelEl = h('div.grid', { style: { gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr)', gap: '16px' } },
    panel(t('np.title'), planBox, { sub: t('np.sub'), tools: [h('span.np-count'), reloadB] }),
    panel(t('np.verify'), verBox, { tools: [verB] }));
  reload(); verify();
  let sig = null;   // re-compare after any apply / confirm / rollback
  const off = onApply((st) => {
    const k = `${!!st.pending}|${st.last_event?.time || ''}`;
    if (sig !== null && k !== sig) { reload(); verify(); }
    sig = k;
  });
  ctx.onCleanup?.(off);
  return { el: panelEl, reload, verify };
}
