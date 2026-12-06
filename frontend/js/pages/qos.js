// QoS / traffic shaping (tc HTB): live per-class meters from `tc -s class show`, kernel capability badges
// (which leaf qdisc / classifier is really used), class editor (services, addresses, DSCP match/re-mark),
// ingress shaping via IFB, generated tc plan, and a Practice Lab bulk test (measured vs configured ceiling).
// APIs: /api/qos/status|stats|capabilities|plan, /api/lab/bulk, PUT /api/settings/qos (candidate).
import { h, t, registerStrings, toast } from '../core.js';
import { api, target } from '../api.js';
import { pageHead, panel, scope, chip, btn, iconBtn, errorState, empty, callout, cliBox, errMsg, loading, fmtBps, fmtBytes, fmtNum } from '../components/ui.js';
import { field, input, select, toggle, multiSelect } from '../components/form.js';
import { catColor } from '../components/charts.js';
import { getConfig } from '../state.js';
import { engineBar, capBadge, poller, saveSection, applyHint, nsCmd, miniH, ago, kvGrid } from '../components/engines.js';
const put = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));

registerStrings('ko', {
  'qos.desc': 'tc HTB로 인터페이스 대역폭을 클래스별로 나눕니다. 클래스마다 보장 대역폭과 최대 대역폭을 두고, 서비스·주소·DSCP로 트래픽을 분류합니다.',
  'qos.enabled': 'QoS 사용', 'qos.iface': '인터페이스(송신 방향)', 'qos.bw': '전체 대역폭(Mbit/s)', 'qos.classes': '클래스', 'qos.addClass': '클래스 추가', 'qos.rate': '보장(Mbit/s)',
  'qos.ceil': '최대(Mbit/s)', 'qos.prio': '우선순위', 'qos.prioHint': '0이 가장 높음', 'qos.match': '서비스', 'qos.noClasses': '클래스가 없습니다', 'qos.noClassesText': '예: SSH·DNS 우선, 대용량 다운로드 제한. 분류되지 않은 트래픽은 기본 클래스(1:99)로 갑니다.',
  'qos.saved': 'QoS 설정을 후보 구성에 저장했습니다', 'qos.sum': '보장 대역폭 합계 {s} / {bw} Mbit/s (기본 클래스 {d} 포함)', 'qos.over': '보장 대역폭 합계가 전체 대역폭을 넘습니다',
  'qos.alloc': '대역폭 배분', 'qos.free': '미할당', 'qos.noAlloc': '클래스를 추가하면 보장 대역폭 배분이 표시됩니다', 'qos.addr': '주소', 'qos.dscpMatch': 'DSCP 일치', 'qos.dscpSet': 'DSCP 재표시',
  'qos.default': '기본 클래스 보장(Mbit/s)', 'qos.leaf': '리프 qdisc', 'qos.leafAuto': '자동(커널이 지원하는 것 중 최선)', 'qos.ingress': '수신(다운로드) 셰이핑', 'qos.ingressHint': 'IFB 장치로 수신 트래픽을 돌려 같은 클래스를 적용합니다',
  'qos.ingressMbit': '수신 대역폭(Mbit/s)', 'qos.live': '실시간 클래스 통계', 'qos.liveSub': 'tc -s class show · 2초 간격 · 바 = 현재 속도, 실선 = 보장, 점선 = 최대',
  'qos.cRate': '현재', 'qos.cDrops': '드롭', 'qos.cOver': '초과', 'qos.cls': '클래스', 'qos.notActive': 'QoS가 적용되어 있지 않습니다', 'qos.notActiveText': 'QoS를 켜고 클래스를 저장한 뒤 검증 → 적용하면 커널 tc 트리가 만들어지고 여기에 실시간 통계가 표시됩니다.',
  'qos.caps': '커널 기능', 'qos.capsSub': '이 커널에서 실제로 쓸 수 있는 qdisc·분류기', 'qos.used': '사용 중', 'qos.plan': '적용 계획', 'qos.planSub': '후보 구성으로 만들 tc 명령 · {leaf} + {cls}',
  'qos.cleanup': '정리 명령', 'qos.commands': '생성 명령', 'qos.notes': '참고', 'qos.planFull': '모든 기능이 있는 커널 기준', 'qos.planDet': '감지된 기능 기준',
  'qos.test': '실습: 대용량 다운로드 측정', 'qos.testSub': 'fac-lan이 인터넷 서버(203.0.113.60:80)에서 내려받는 속도를 실제로 잽니다',
  'qos.testRun': '{s}초 측정', 'qos.testRunning': '측정 중…', 'qos.measured': '측정값', 'qos.configured': '설정된 최대', 'qos.testClass': '이 트래픽(HTTP)은 "{c}" 클래스로 분류됩니다 · 보장 {r} / 최대 {ceil} Mbit/s',
  'qos.testDefault': '이 트래픽(HTTP)은 어떤 클래스에도 맞지 않아 기본 클래스(1:99)로 갑니다', 'qos.testDir': '다운로드는 {dev}(LAN 쪽)에서 송신되므로 이 인터페이스의 셰이핑이 적용됩니다.',
  'qos.testWrongDir': 'QoS 인터페이스 {dev}는 이 다운로드의 송신 방향이 아닐 수 있습니다. LAN 쪽 인터페이스(실습 랩: ens34)로 바꾸거나 수신 셰이핑을 켜세요.',
  'qos.within': '설정한 최대 이내', 'qos.exceeds': '설정한 최대보다 빠름: 셰이핑이 적용되지 않았을 수 있습니다', 'qos.testLab': '실습 랩 대상에서만 측정할 수 있습니다.',
  'qos.applied': '적용된 트리', 'qos.appliedAt': '{t} 적용', 'qos.notApplied': '적용 기록 없음', 'qos.ifb': 'IFB', 'qos.installed': 'tc(iproute2)', 'qos.classifier': '분류기',
  'qos.notInstalled': 'tc(iproute2)가 설치되어 있지 않습니다', 'qos.drift': '실행 구성과 후보 구성이 다릅니다. 적용하면 아래 계획대로 tc 트리가 다시 만들어집니다.',
});
registerStrings('en', {
  'qos.desc': 'Split interface bandwidth into tc HTB classes. Each class gets a guaranteed and a maximum rate; traffic is classified by service, address and DSCP.',
  'qos.enabled': 'Enable QoS', 'qos.iface': 'Interface (egress)', 'qos.bw': 'Total bandwidth (Mbit/s)', 'qos.classes': 'Classes', 'qos.addClass': 'Add class', 'qos.rate': 'Guaranteed (Mbit/s)',
  'qos.ceil': 'Ceiling (Mbit/s)', 'qos.prio': 'Priority', 'qos.prioHint': '0 is highest', 'qos.match': 'Services', 'qos.noClasses': 'No classes yet', 'qos.noClassesText': 'e.g. prioritise SSH and DNS, cap bulk downloads. Unclassified traffic goes to the default class (1:99).',
  'qos.saved': 'QoS settings saved to the candidate', 'qos.sum': 'Guaranteed total {s} / {bw} Mbit/s (incl. default class {d})', 'qos.over': 'Guaranteed total exceeds the interface bandwidth',
  'qos.alloc': 'Bandwidth allocation', 'qos.free': 'unallocated', 'qos.noAlloc': 'Add classes to see how the guaranteed bandwidth is split', 'qos.addr': 'Addresses', 'qos.dscpMatch': 'Match DSCP', 'qos.dscpSet': 'Re-mark DSCP',
  'qos.default': 'Default class guaranteed (Mbit/s)', 'qos.leaf': 'Leaf qdisc', 'qos.leafAuto': 'auto (best the kernel supports)', 'qos.ingress': 'Ingress (download) shaping', 'qos.ingressHint': 'Redirects incoming traffic through an IFB device and applies the same classes',
  'qos.ingressMbit': 'Ingress bandwidth (Mbit/s)', 'qos.live': 'Live class statistics', 'qos.liveSub': 'tc -s class show · every 2 s · bar = current rate, solid = guaranteed, dashed = ceiling',
  'qos.cRate': 'Now', 'qos.cDrops': 'Drops', 'qos.cOver': 'Overlimits', 'qos.cls': 'Class', 'qos.notActive': 'QoS is not applied', 'qos.notActiveText': 'Enable QoS, save classes, then validate and apply: the kernel tc tree is built and its live statistics appear here.',
  'qos.caps': 'Kernel capabilities', 'qos.capsSub': 'qdiscs and classifiers this kernel really offers', 'qos.used': 'in use', 'qos.plan': 'Apply plan', 'qos.planSub': 'tc commands the candidate produces · {leaf} + {cls}',
  'qos.cleanup': 'Cleanup', 'qos.commands': 'Commands', 'qos.notes': 'Notes', 'qos.planFull': 'for a full-featured kernel', 'qos.planDet': 'for the detected kernel',
  'qos.test': 'Lab: bulk download test', 'qos.testSub': 'Measures how fast fac-lan really downloads from the Internet server (203.0.113.60:80)',
  'qos.testRun': 'Measure {s} s', 'qos.testRunning': 'Measuring…', 'qos.measured': 'measured', 'qos.configured': 'configured ceiling', 'qos.testClass': 'This traffic (HTTP) is classified into "{c}" · guaranteed {r} / ceiling {ceil} Mbit/s',
  'qos.testDefault': 'This traffic (HTTP) matches no class and goes to the default class (1:99)', 'qos.testDir': 'The download leaves through {dev} (LAN side), so this interface shapes it.',
  'qos.testWrongDir': 'QoS interface {dev} may not be the egress of this download. Use the LAN-side interface (lab: ens34) or enable ingress shaping.',
  'qos.within': 'within the configured ceiling', 'qos.exceeds': 'faster than the configured ceiling: shaping may not be active', 'qos.testLab': 'Available on the Practice Lab target only.',
  'qos.applied': 'Applied tree', 'qos.appliedAt': 'applied {t}', 'qos.notApplied': 'never applied', 'qos.ifb': 'IFB', 'qos.installed': 'tc (iproute2)', 'qos.classifier': 'Classifier',
  'qos.notInstalled': 'tc (iproute2) is not installed', 'qos.drift': 'The candidate differs from what is applied. Applying rebuilds the tc tree as planned below.',
});

const DSCP = ['cs0', 'cs1', 'cs2', 'cs3', 'cs4', 'cs5', 'cs6', 'cs7', 'af11', 'af12', 'af13', 'af21', 'af22', 'af23', 'af31', 'af32', 'af33', 'af41', 'af42', 'af43', 'ef', 'le'];
const LAB_IF = 'ens34';
const mbit = (bits) => (bits == null ? null : bits / 1e6);

export async function renderQos(el, ctx) {
  const tg = target.get();
  const bar = h('div', { style: { marginBottom: '16px' } }), body = h('div', loading());
  el.append(pageHead(t('page.qos'), t('qos.desc'), [], { live: true }), bar, body);
  let cfg, caps = null, status = null;
  try {
    [cfg, caps, status] = await Promise.all([getConfig(true), api.get('/qos/capabilities').catch(() => null), api.get('/qos/status?target=' + tg).catch(() => null)]);
  } catch (e) { put(body, errorState(e, () => ctx.rerender())); return; }
  if (!ctx.isCurrent()) return;
  const q = cfg.qos;

  /* ---------- status bar */
  function paintBar(st) {
    const ap = st?.applied;
    put(bar, engineBar([
      { k: 'qos', label: 'QoS', state: q.enabled ? (ap ? 'ok' : 'warn') : 'off', text: q.enabled ? (ap ? t('qos.appliedAt', { t: ago(ap.time) }) : t('qos.notApplied')) : 'off' },
      { k: 'tc', label: t('qos.installed'), state: st?.installed === false ? 'bad' : 'ok', text: st?.installed === false ? t('eng.missing') : t('eng.available') },
      { k: 'if', label: t('qos.iface'), state: ap ? 'ok' : 'off', text: `${ap?.dev || q.interface} · ${q.bandwidth_mbit} Mbit/s` },
      { k: 'leaf', label: t('qos.leaf'), state: (st?.notes || []).length ? 'warn' : 'ok', text: ap?.leaf || st?.leaf || q.leaf_qdisc, title: (st?.notes || []).join('\n') || null },
      { k: 'cls', label: t('qos.classifier'), state: 'ok', text: ap?.classifier || st?.classifier || '–' },
      { k: 'ifb', label: t('qos.ifb'), state: q.ingress_enabled ? (ap?.ifb ? 'ok' : 'warn') : 'off', text: q.ingress_enabled ? (ap?.ifb || t('qos.notApplied')) : 'off' }]));
  }
  paintBar(status);

  /* ---------- live class stats */
  const liveBox = h('div.qlive');
  let prev = null;
  async function pollStats() {
    const s = await api.get('/qos/stats?target=' + tg);
    if (!ctx.isCurrent()) return;
    if (!s.active || !s.egress) { put(liveBox, empty(t('qos.notActive'), t('qos.notActiveText'), null, { small: true })); prev = null; return; }
    const rows = [];
    for (const dir of ['egress', 'ingress']) {
      const d = s[dir];
      if (!d) continue;
      const total = d.classes.find((c) => c.classid === '1:1');
      const linkBits = total?.ceil_bits || q.bandwidth_mbit * 1e6;
      const leafs = d.classes.filter((c) => c.classid !== '1:1').sort((a, b) => (a.prio ?? 9) - (b.prio ?? 9));
      if (dir === 'ingress') rows.push(miniH(`${t('qos.ingress')} · ${d.dev}`));
      else if (s.ingress) rows.push(miniH(`egress · ${d.dev}`));
      rows.push(h('div.qlive-row.qlive-head', h('span', t('qos.cls')), h('span', `0 → ${fmtBps(linkBits)}`), h('span.num', t('qos.cRate')), h('span.num', t('qos.cDrops')), h('span.num', t('qos.cOver'))));
      leafs.forEach((c) => {
        const key = dir + c.classid;
        const p = prev && prev.v[key];
        const dt = prev ? s.time - prev.t : 0;
        const bps = c.rate_bps != null ? c.rate_bps : p && dt > 0 ? Math.max(0, (c.bytes - p.bytes) * 8 / dt) : null;
        const ci = q.classes.findIndex((x) => x.name === c.name);
        const color = c.name === 'default' ? 'var(--text-3)' : catColor(ci < 0 ? 7 : ci);
        const pct = (v) => Math.min(100, (v / linkBits) * 100) + '%';
        const dropsNew = p ? c.drops - p.drops : 0;
        rows.push(h('div.qlive-row', { dataset: { cls: c.classid } },
          h('span.nm', { title: `${c.classid} · prio ${c.prio ?? '–'}` }, h('i', { style: { background: color } }), c.name, h('span.faint.mono', { style: { fontWeight: 400, fontSize: '11px' } }, c.classid)),
          h('div.qmeter', { role: 'img', 'aria-label': `${c.name}: ${bps == null ? '–' : fmtBps(bps)} / ${fmtBps(c.rate_bits)} – ${fmtBps(c.ceil_bits)}` },
            h('div.rate', { style: { width: bps == null ? '0' : pct(bps), background: color } }),
            h('div.g', { style: { left: pct(c.rate_bits) }, title: `${t('qos.rate')} ${fmtBps(c.rate_bits)}` }),
            h('div.c', { style: { left: `calc(${pct(c.ceil_bits)} - 2px)` }, title: `${t('qos.ceil')} ${fmtBps(c.ceil_bits)}` })),
          h('span.num.mono', bps == null ? '–' : fmtBps(bps)),
          h('span.num.mono', { class: dropsNew > 0 ? 'bad' : null, title: `${fmtNum(c.packets)} pkts · ${fmtBytes(c.bytes)}` }, fmtNum(c.drops)),
          h('span.num.mono', fmtNum(c.overlimits))));
      });
    }
    prev = { t: s.time, v: Object.fromEntries(['egress', 'ingress'].flatMap((dir) => (s[dir]?.classes || []).map((c) => [dir + c.classid, c]))) };
    put(liveBox, rows);
  }
  if (q.enabled || status?.applied) poller(ctx, pollStats, 2000);
  else put(liveBox, empty(t('qos.notActive'), t('qos.notActiveText'), null, { small: true }));

  /* ---------- capabilities */
  const usedLeaf = status?.applied?.leaf || status?.leaf;
  const usedCls = String(status?.applied?.classifier || status?.classifier || '');
  const capsEl = caps ? h('div.stack', { style: { gap: '10px' } },
    h('div', miniH('qdisc'), h('div.capb-row', ['htb', 'fq_codel', 'cake', 'sfq', 'pfifo', 'tbf', 'ingress'].filter((k) => k in caps.qdiscs).map((k) =>
      h('span', { dataset: { cap: k } }, capBadge(!!caps.qdiscs[k], k + (usedLeaf === k || (k === 'htb' && usedLeaf) ? ` · ${t('qos.used')}` : ''), caps.qdiscs[k] ? null : t('eng.missing')))))),
    h('div', miniH(t('qos.classifier')), h('div.capb-row', Object.entries(caps.filters).map(([k, v]) => capBadge(!!v, k + (usedCls.includes(k) ? ` · ${t('qos.used')}` : ''))),
      capBadge(!!caps.nft_priority, 'nft meta priority' + (usedCls.includes('nft') ? ` · ${t('qos.used')}` : '')))),
    h('div', miniH(t('qos.ingress')), h('div.capb-row', capBadge(!!caps.ifb, 'ifb'), capBadge(!!caps.mirred, 'act_mirred'), capBadge(!!caps.qdiscs.ingress, 'ingress qdisc'))),
    (status?.notes || []).length ? callout('info', 'info', ...(status.notes.map((n) => h('p', n)))) : null)
    : errorState(new Error('capabilities unavailable'));

  /* ---------- lab bulk test */
  const testBox = h('div');
  const testOut = h('div.bw-out');
  function httpClass() {
    const i = q.classes.findIndex((c) => (c.match_service || []).some((s) => /^https?$/i.test(s)));
    return i < 0 ? null : { i, c: q.classes[i] };
  }
  if (tg !== 'lab') put(testBox, callout('info', 'lab', h('p', t('qos.testLab'))));
  else {
    const hc = httpClass();
    const ceil = hc ? (hc.c.ceil_mbit || q.bandwidth_mbit) : q.bandwidth_mbit;
    const secs = 5;
    const run = btn(t('qos.testRun', { s: secs }), { icon: 'play', kind: 'primary', onclick: async () => {
      put(testOut, h('p.faint', t('qos.testRunning')));
      try {
        const r = await api.post('/lab/bulk', { src: 'fac-lan', ip: '203.0.113.60', port: 80, seconds: secs });
        const m = r.result?.mbps;
        if (!r.result?.ok) { put(testOut, callout('bad', 'alert', h('p', r.result?.error || 'failed'))); return; }
        const max = Math.max(m, ceil, q.bandwidth_mbit) * 1.1;
        const within = !q.enabled || m <= ceil * 1.08;
        put(testOut, h('div.stack', { style: { gap: '10px' }, dataset: { mbps: m } },
          h('div.bw-test', h('div.big', `${m.toFixed(1)}`, h('small', { style: { fontSize: '13px', marginLeft: '4px', fontWeight: 500 } }, 'Mbit/s')),
            h('div.vs', `${t('qos.measured')} · ${fmtBytes(r.result.bytes)} / ${r.result.seconds}s`, h('br'), `${t('qos.configured')}: ${ceil} Mbit/s`)),
          h('div.qmeter', { style: { height: '22px' }, role: 'img', 'aria-label': `${m.toFixed(1)} / ${ceil} Mbit/s` },
            h('div.rate', { style: { width: (m / max) * 100 + '%', background: hc ? catColor(hc.i) : 'var(--text-3)' } }),
            h('div.c', { style: { left: (ceil / max) * 100 + '%' }, title: t('qos.configured') })),
          q.enabled ? chip(within ? '✓ ' + t('qos.within') : '▲ ' + t('qos.exceeds'), within ? 'ok' : 'warn') : null,
          cliBox([r.command, nsCmd(`tc -s class show dev ${q.interface}`)])));
      } catch (e) { put(testOut, errorState(e)); }
    } });
    put(testBox, h('div.stack', { style: { gap: '10px' } },
      h('p.sm', { style: { margin: 0 } }, hc ? t('qos.testClass', { c: hc.c.name, r: hc.c.rate_mbit, ceil }) : t('qos.testDefault')),
      h('p.sm.faint', { style: { margin: 0 } }, q.interface === LAB_IF || q.ingress_enabled ? t('qos.testDir', { dev: q.interface }) : t('qos.testWrongDir', { dev: q.interface })),
      h('div.row', run), testOut));
  }

  /* ---------- editor */
  const ifOpts = [...new Set([q.interface, ...cfg.interfaces.map((i) => i.name), ...(tg === 'lab' ? ['ens33', 'ens34', 'ens35'] : [])])].map((n) => [n, n]);
  const c = {
    enabled: toggle(t('qos.enabled'), q.enabled), interface: select(ifOpts, q.interface), bandwidth_mbit: input(q.bandwidth_mbit, { type: 'number', min: 0.1, step: 'any' }),
    default_rate_mbit: input(q.default_rate_mbit, { type: 'number', min: 0.1, step: 'any' }),
    leaf_qdisc: select([['auto', t('qos.leafAuto')], ...['fq_codel', 'sfq', 'pfifo'].map((k) => [k, k + (caps && caps.qdiscs[k] === false ? ` (${t('eng.missing')})` : '')])], q.leaf_qdisc),
    ingress_enabled: toggle(t('qos.ingress'), q.ingress_enabled), ingress_mbit: input(q.ingress_mbit ?? '', { type: 'number', min: 0.1, step: 'any' }),
  };
  let classes = q.classes.map((x) => ({ ...x }));
  const box = h('div.qos-classes');
  const sumNote = h('div.faint', { style: { fontSize: '12px' } });
  const allocHost = h('div');
  const ctls = [];
  const svcOpts = cfg.services.map((s) => ({ value: s.name, desc: `${s.protocol}${s.ports.length ? '/' + s.ports.join(',') : ''}` }));
  const addrOpts = cfg.addresses.map((a) => ({ value: a.name, desc: (a.value || []).join(', ') }));
  const dscpOpts = [['', '–'], ...DSCP.map((d) => [d, d])];
  function renderClasses() {
    ctls.length = 0;
    if (!classes.length) { put(box, empty(t('qos.noClasses'), t('qos.noClassesText'), null, { small: true })); updSum(); return; }
    put(box, classes.map((k, i) => {
      const kc = { name: input(k.name), rate_mbit: input(k.rate_mbit, { type: 'number', min: 0.1, step: 'any' }), ceil_mbit: input(k.ceil_mbit ?? '', { type: 'number', min: 0.1, step: 'any' }),
        priority: select([0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n, String(n)]), k.priority ?? 4), match_service: multiSelect(svcOpts, k.match_service || [], { any: false, label: t('qos.match') }),
        match_address: multiSelect(addrOpts, k.match_address || [], { any: false, label: t('qos.addr') }), match_dscp: select(dscpOpts, k.match_dscp || ''), set_dscp: select(dscpOpts, k.set_dscp || ''), description: k.description || '' };
      ctls.push(kc);
      kc.rate_mbit.addEventListener('input', updSum);
      kc.ceil_mbit.addEventListener('input', updSum);
      return h('div.qclass', { style: { '--qc': catColor(i), gridTemplateColumns: '1.1fr .75fr .75fr 70px 1.5fr 1.3fr 90px 90px auto' }, dataset: { qclass: k.name } },
        field(t('common.name'), kc.name), field(t('qos.rate'), kc.rate_mbit), field(t('qos.ceil'), kc.ceil_mbit), field(t('qos.prio'), kc.priority),
        field(t('qos.match'), kc.match_service), field(t('qos.addr'), kc.match_address), field(t('qos.dscpMatch'), kc.match_dscp), field(t('qos.dscpSet'), kc.set_dscp),
        iconBtn('trash', t('common.remove'), () => { sync(); classes.splice(i, 1); renderClasses(); }));
    }));
    updSum();
  }
  function sync() {
    classes = ctls.map((kc) => ({ name: kc.name.getValue(), rate_mbit: kc.rate_mbit.getValue(), ceil_mbit: kc.ceil_mbit.getValue(), priority: Number(kc.priority.getValue()),
      match_service: kc.match_service.getValue(), match_address: kc.match_address.getValue(), match_dscp: kc.match_dscp.getValue() || null, set_dscp: kc.set_dscp.getValue() || null, description: kc.description }));
  }
  function updSum() {
    const s = ctls.reduce((a, kc) => a + (kc.rate_mbit.getValue() || 0), 0) + (c.default_rate_mbit.getValue() || 0);
    const bw = c.bandwidth_mbit.getValue() || 0;
    put(sumNote, t('qos.sum', { s: +s.toFixed(2), bw, d: c.default_rate_mbit.getValue() || 0 }), s > bw ? h('span', { style: { color: 'var(--deny-ink)', marginLeft: '8px' } }, '▲ ' + t('qos.over')) : '');
    const live = ctls.map((kc) => ({ name: kc.name.getValue(), rate_mbit: kc.rate_mbit.getValue() || 0, ceil_mbit: kc.ceil_mbit.getValue(), priority: Number(kc.priority.getValue()) }));
    put(allocHost, allocBar({ bandwidth_mbit: bw, default_rate_mbit: c.default_rate_mbit.getValue() || 0, classes: live }));
  }
  c.bandwidth_mbit.addEventListener('input', updSum);
  c.default_rate_mbit.addEventListener('input', updSum);
  renderClasses();

  /* ---------- plan */
  const planBox = h('div');
  let planCaps = 'detected';
  const planSeg = h('div.seg', ['detected', 'full'].map((k) => h('button', { type: 'button', 'aria-pressed': String(k === planCaps), onclick: (e) => {
    planCaps = k; planSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); loadPlan(); } }, t(k === 'full' ? 'qos.planFull' : 'qos.planDet'))));
  const planScope = panel(t('qos.plan'), planBox, { tools: [planSeg] });
  async function loadPlan() {
    try {
      const p = await api.get('/qos/plan?caps=' + planCaps);
      if (!ctx.isCurrent()) return;
      planScope.querySelector('.panel-sub, .sub')?.remove();
      put(planBox, h('div.stack', { style: { gap: '10px' } },
        h('div.row.wrap', { style: { gap: '6px' } }, chip('leaf: ' + p.leaf, 'plain'), chip('classifier: ' + p.classifier, 'plain'), ...p.classes.map((x, i) => h('span.chip.plain', { style: { borderLeft: `3px solid ${catColor(i)}` } }, `${x.name} ${x.classid}`))),
        p.notes.length ? h('ul.sm', { style: { margin: 0 } }, p.notes.map((n) => h('li', n))) : null,
        h('details', h('summary.sm', `${t('qos.cleanup')} (${p.cleanup.length})`), h('ul.cmd-list', p.cleanup.map((x) => h('li', nsCmd(x))))),
        h('details', { open: true }, h('summary.sm', `${t('qos.commands')} (${p.commands.length})`), h('ul.cmd-list', { style: { maxHeight: '300px', overflow: 'auto' } }, p.commands.map((x) => h('li', nsCmd(x)))))));
    } catch (e) { put(planBox, errorState(e)); }
  }

  const hintHost = h('div');
  const save = btn(t('common.save'), { kind: 'primary', icon: 'check', onclick: async () => {
    sync();
    try {
      await saveSection('qos', { ...q, enabled: c.enabled.getValue(), interface: c.interface.getValue(), bandwidth_mbit: c.bandwidth_mbit.getValue(), default_rate_mbit: c.default_rate_mbit.getValue(),
        leaf_qdisc: c.leaf_qdisc.getValue(), ingress_enabled: c.ingress_enabled.getValue(), ingress_mbit: c.ingress_mbit.getValue(), classes });
      Object.assign(q, { enabled: c.enabled.getValue(), interface: c.interface.getValue(), classes });
      toast(t('qos.saved'), 'ok'); put(hintHost, applyHint()); loadPlan();
    } catch (e) { toast(errMsg(e), 'error'); }
  } });

  if (status && status.installed === false) put(bar, bar.firstChild, callout('bad', 'alert', h('p', h('strong', t('qos.notInstalled'))), h('p.mono', 'apt install iproute2')));

  put(body, h('div.stack', { style: { gap: '16px' } },
    h('div.grid', { style: { gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)', gap: '16px', alignItems: 'start' } },
      scope(t('qos.live'), liveBox, { sub: t('qos.liveSub'), cls: 'qos-live' }),
      panel(t('qos.caps'), capsEl, { sub: t('qos.capsSub') })),
    h('div.grid', { style: { gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: '16px' } },
      scope(t('qos.alloc'), allocHost, { sub: `${q.interface} · ${q.bandwidth_mbit} Mbit/s` }),
      panel(t('qos.test'), testBox, { sub: t('qos.testSub') })),
    panel(t('common.settings'), h('div.stack', h('div.row.wrap', { style: { gap: '18px' } }, c.enabled, c.ingress_enabled),
      h('div.grid', { style: { gridTemplateColumns: 'repeat(5, minmax(0,1fr))', gap: '12px' } }, field(t('qos.iface'), c.interface), field(t('qos.bw'), c.bandwidth_mbit),
        field(t('qos.default'), c.default_rate_mbit), field(t('qos.leaf'), c.leaf_qdisc), field(t('qos.ingressMbit'), c.ingress_mbit, { hint: t('qos.ingressHint') })))),
    panel(t('qos.classes'), h('div.stack', { style: { gap: '8px' } }, box, sumNote), { tools: [btn(t('qos.addClass'), { icon: 'plus', sm: true, onclick: () => {
      sync(); classes.push({ name: 'class' + (classes.length + 1), rate_mbit: 2, ceil_mbit: null, priority: 4, match_service: [], match_address: [] }); renderClasses(); } })] }),
    h('div.row', h('span.faint', { style: { fontSize: '12px' } }, t('common.unsaved')), h('span.grow'), save),
    hintHost,
    planScope,
    status?.applied ? panel(t('qos.applied'), kvGrid([[t('qos.iface'), status.applied.dev], ['IFB', status.applied.ifb || '–'], [t('qos.leaf'), status.applied.leaf], [t('qos.classifier'), status.applied.classifier],
      [t('qos.classes'), status.applied.classes.map((x) => `${x.name} ${x.classid}`).join(', ')], [t('qos.applied'), ago(status.applied.time)]])) : null,
    cliBox([nsCmd(`tc -s qdisc show dev ${q.interface}`), nsCmd(`tc -s class show dev ${q.interface}`), nsCmd(`tc filter show dev ${q.interface}`), nsCmd('nft list chain inet fac qos_classify')])));
  loadPlan();
}

/* Allocation bar: guaranteed rate of each class (plus the default class) as a share of the interface bandwidth. */
function allocBar(q) {
  const bw = q.bandwidth_mbit || 1;
  const classes = (q.classes || []).map((c, i) => ({ ...c, color: catColor(i) }));
  if (!classes.length) return h('p.faint', { style: { margin: 0 } }, t('qos.noAlloc'));
  const all = [...classes, { name: 'default', rate_mbit: q.default_rate_mbit || 0, ceil_mbit: bw, priority: 7, color: 'var(--text-3)' }];
  const used = all.reduce((a, c) => a + c.rate_mbit, 0);
  return h('div.qalloc',
    h('div.qa-bar', all.map((c) => h('div.qa-seg', { style: { flex: `${c.rate_mbit} 0 0`, background: c.color }, title: `${c.name}: ${c.rate_mbit} / ${c.ceil_mbit || bw} Mbit/s` })),
      used < bw ? h('div.qa-seg.free', { style: { flex: `${bw - used} 0 0` } }) : null),
    h('ul.qa-legend', all.map((c) => h('li', h('i', { style: { background: c.color } }), h('strong', c.name), h('span.mono', `${c.rate_mbit} → ${c.ceil_mbit || bw} Mbit/s`), h('span.faint', `prio ${c.priority}`),
      h('span.qa-ceil', h('b', { style: { width: Math.min(100, ((c.ceil_mbit || bw) / bw) * 100) + '%', background: c.color } })))),
      used < bw ? h('li', h('i.free'), h('strong', t('qos.free')), h('span.mono', `${(bw - used).toFixed(1)} Mbit/s`)) : null));
}
