// NAT rules with a before -> after translation visual per rule.
import { h, t, registerStrings } from '../core.js';
import { api, target } from '../api.js';
import { pageHead, chip, callout, cliBox, fmtCompact, scope } from '../components/ui.js';
import { natViz, natRuleExample } from '../components/natviz.js';
import { crudSection } from '../components/crud.js';
import { field, input, select, toggle, radioCards } from '../components/form.js';
import { tq, getConfig, onConfig } from '../state.js';

registerStrings('ko', {
  'nat.map': '주소 변환 지도', 'nat.mapSub': '규칙마다 예시 패킷이 어떻게 바뀌는지 보여줍니다 (보라색 = 변환된 필드)',
  'nat.desc': '주소 변환 규칙입니다. DNAT는 들어오는 패킷의 목적지를, SNAT/마스커레이드는 나가는 패킷의 출발지를 바꿉니다.',
  'nat.add': 'NAT 규칙 추가', 'nat.translation': '변환 (전 → 후)', 'nat.inIf': '수신 인터페이스', 'nat.outIf': '송신 인터페이스', 'nat.dport': '원래 목적지 포트',
  'nat.toAddr': '변환 주소', 'nat.toPort': '변환 포트', 'nat.hits': '적중', 'nat.dnatExplain': 'DNAT (포트 포워딩): 외부에서 방화벽 주소로 온 연결을 내부 서버로 보냅니다. prerouting 훅에서 라우팅 전에 처리되므로, 필터 정책은 변환된 주소(내부 서버)를 기준으로 작성해야 합니다.',
  'nat.snatExplain': 'SNAT / 마스커레이드: 내부 주소를 방화벽의 외부 주소로 바꿔 인터넷으로 내보냅니다. postrouting 훅에서 처리됩니다. 마스커레이드는 인터페이스의 현재 주소를 자동으로 사용합니다.',
  'nat.fwAddr': '방화벽 주소', 'nat.ifAddr': '{if}의 주소', 'nat.empty': 'NAT 규칙이 없습니다', 'nat.emptyText': '내부망이 인터넷에 나가려면 보통 마스커레이드 규칙이 하나 필요합니다.',
  'nat.srcHint': '주소 객체 이름 또는 CIDR, any 허용', 'nat.masquerade': '마스커레이드', 'nat.snat': 'SNAT', 'nat.dnat': 'DNAT',
});
registerStrings('en', {
  'nat.map': 'Translation map', 'nat.mapSub': 'how an example packet changes under each rule (violet = rewritten field)',
  'nat.desc': 'Address translation rules. DNAT rewrites the destination of incoming packets; SNAT/masquerade rewrites the source of outgoing ones.',
  'nat.add': 'Add NAT rule', 'nat.translation': 'Translation (before → after)', 'nat.inIf': 'Inbound interface', 'nat.outIf': 'Outbound interface', 'nat.dport': 'Original destination port',
  'nat.toAddr': 'Translated address', 'nat.toPort': 'Translated port', 'nat.hits': 'Hits', 'nat.dnatExplain': 'DNAT (port forwarding) sends connections that hit the firewall address to an internal server. It runs in prerouting, before routing, so the filter policy must match the translated (internal) address.',
  'nat.snatExplain': 'SNAT / masquerade replaces internal source addresses with the firewall\'s outside address. It runs in postrouting. Masquerade uses whatever address the interface has right now.',
  'nat.fwAddr': 'firewall address', 'nat.ifAddr': 'address of {if}', 'nat.empty': 'No NAT rules yet', 'nat.emptyText': 'An inside network usually needs one masquerade rule to reach the internet.',
  'nat.srcHint': 'Address object name or CIDR; any allowed', 'nat.masquerade': 'Masquerade', 'nat.snat': 'SNAT', 'nat.dnat': 'DNAT',
});

function xlate(r) {
  const ep = (txt, changed) => h('span.ep', { class: changed ? 'changed' : null }, txt);
  const any = (v) => (v === 'any' ? '*' : v);
  if (r.type === 'dnat') {
    const before = `${any(r.dst)}${r.dport ? ':' + r.dport : ''}`;
    const after = `${r.to_address}${r.to_port ? ':' + r.to_port : (r.dport ? ':' + r.dport : '')}`;
    return h('div.xlate', h('span.faint', 'dst'), ep(before), h('span.arr', '→'), ep(after, true), r.in_interface ? h('span.faint', `in ${r.in_interface}`) : null);
  }
  const after = r.type === 'masquerade' ? `${t('nat.ifAddr', { if: r.out_interface || 'oif' })}` : r.to_address;
  return h('div.xlate', h('span.faint', 'src'), ep(any(r.src)), h('span.arr', '→'), ep(after, true), r.out_interface ? h('span.faint', `out ${r.out_interface}`) : null);
}

export async function renderNat(el, ctx) {
  el.append(pageHead(t('page.nat'), t('nat.desc')));
  let counters = {};
  try { counters = (await api.get('/counters' + tq())).counters; } catch { /* optional */ }
  const crud = crudSection({
    section: 'nat', keyField: 'id', addLabel: t('nat.add'), itemName: (r) => `#${r.id} ${r.name}`, emptyTitle: t('nat.empty'), emptyText: t('nat.emptyText'),
    rowAttrs: (r) => ({ class: r.enabled ? null : 'disabled' }),
    columns: [
      { key: 'id', label: 'ID', cls: 'mono', sort: (r) => r.id },
      { key: 'name', label: t('common.name'), render: (r) => h('div', h('strong', r.name), r.comment ? h('div.faint', { style: { fontSize: '12px' } }, r.comment) : null) },
      { key: 'type', label: t('common.type'), render: (r) => chip(t('nat.' + r.type), 'nat') },
      { key: 'protocol', label: t('common.protocol'), render: (r) => (r.protocol === 'any' ? h('span.faint', t('common.any')) : r.protocol.toUpperCase()) },
      { key: 'x', label: t('nat.translation'), sort: false, text: (r) => `${r.src} ${r.dst} ${r.to_address || ''}`, render: xlate },
      { key: 'hits', label: t('nat.hits'), num: true, sort: (r) => counters[`fac:nat:${r.id}`]?.packets || 0, render: (r) => fmtCompact(counters[`fac:nat:${r.id}`]?.packets || 0) },
      { key: 'enabled', label: t('common.status'), render: (r) => (r.enabled ? chip(t('common.enabled'), 'ok') : chip(t('common.disabled'), 'plain')) },
    ],
    form: (it, cfg) => {
      const ifNames = [...new Set(cfg.zones.flatMap((z) => z.interfaces).concat(cfg.interfaces.map((i) => i.name)))];
      const nextId = (Math.floor(Math.max(0, ...cfg.nat.map((x) => x.id)) / 100) + 1) * 100;
      const c = {
        id: input(it?.id ?? Math.min(nextId, 99999), { type: 'number', min: 1, max: 99999, class: 'input mono' }), name: input(it?.name),
        type: radioCards('nat-type', [['masquerade', t('nat.masquerade')], ['snat', 'SNAT'], ['dnat', 'DNAT']], it?.type || 'dnat'),
        in_interface: select([['', '–'], ...ifNames.map((n) => [n, n])], it?.in_interface || ''), out_interface: select([['', '–'], ...ifNames.map((n) => [n, n])], it?.out_interface || ''),
        src: input(it?.src ?? 'any', { class: 'input mono', list: 'nat-addr' }), dst: input(it?.dst ?? 'any', { class: 'input mono', list: 'nat-addr' }),
        protocol: select([['any', t('common.any')], 'tcp', 'udp'], it?.protocol || 'tcp'), dport: input(it?.dport, { class: 'input mono', placeholder: '80' }),
        to_address: input(it?.to_address, { class: 'input mono', placeholder: '172.16.10.10' }), to_port: input(it?.to_port, { type: 'number', min: 1, max: 65535 }),
        enabled: toggle(t('common.enabled'), it ? it.enabled : true), comment: input(it?.comment),
      };
      const dl = h('datalist#nat-addr', ['any', ...cfg.addresses.map((a) => a.name)].map((n) => h('option', { value: n })));
      const preview = h('div');
      const explain = h('div');
      const dyn = h('div.form-grid');
      const read = () => ({
        id: c.id.getValue(), name: c.name.getValue(), type: c.type.getValue(), enabled: c.enabled.getValue(),
        in_interface: c.type.getValue() === 'dnat' ? (c.in_interface.getValue() || null) : null,
        out_interface: c.type.getValue() !== 'dnat' ? (c.out_interface.getValue() || null) : null,
        src: c.src.getValue() || 'any', dst: c.dst.getValue() || 'any', protocol: c.protocol.getValue(),
        dport: c.type.getValue() === 'dnat' ? (c.dport.getValue() || null) : null,
        to_address: c.type.getValue() === 'masquerade' ? null : (c.to_address.getValue() || null),
        to_port: c.type.getValue() === 'dnat' ? c.to_port.getValue() : null, comment: c.comment.getValue(),
      });
      function renderDyn() {
        const ty = c.type.getValue();
        explain.replaceChildren(callout('info', 'nat', h('p', ty === 'dnat' ? t('nat.dnatExplain') : t('nat.snatExplain'))));
        dyn.replaceChildren(
          ty === 'dnat' ? field(t('nat.inIf'), c.in_interface) : field(t('nat.outIf'), c.out_interface), field(t('common.protocol'), c.protocol),
          field(t('common.source'), c.src, { hint: t('nat.srcHint') }), field(t('common.destination'), c.dst, { hint: t('nat.srcHint') }),
          ty === 'dnat' ? field(t('nat.dport'), c.dport) : null,
          ty !== 'masquerade' ? field(t('nat.toAddr'), c.to_address) : null,
          ty === 'dnat' ? field(t('nat.toPort'), c.to_port) : null);
        updPreview();
      }
      function updPreview() { try { const r = read(); const ex = natRuleExample(r, resolve(cfg)); preview.replaceChildren(h('div.field', h('span.label', t('nat.translation')), xlate(r), natViz({ ...ex, rule: r.name ? `#${r.id} ${r.name}` : null, labels: { before: t('nv.before') + ' · ' + t('nv.example'), after: t('nv.after') } }))); } catch { /* partial */ } }
      c.type.addEventListener('change', renderDyn);
      dyn.addEventListener('input', updPreview); dyn.addEventListener('change', updPreview);
      renderDyn();
      return {
        body: h('div.stack', dl, h('div.form-grid', field('ID', c.id), field(t('common.name'), c.name), h('div.field.full', h('span.label', t('common.type')), c.type)),
          explain, dyn, preview, h('div.form-grid', field(t('common.comment'), c.comment, { full: true }), h('div.full', c.enabled))),
        read,
      };
    },
  });
  const tgp = target.get() === 'lab' ? 'ip netns exec fac-fw ' : '';
  // translation map: every enabled rule as a before/after packet pair (example packets)
  const mapBox = h('div.natmap');
  let ifaces = [];
  try { ifaces = await api.get('/interfaces' + tq()); } catch { /* optional */ }
  const resolve = (cfg) => (name) => {
    if (name && name.startsWith('@')) return (ifaces.find((i) => i.name === name.slice(1))?.addresses || []).find((a) => a.includes('.'))?.split('/')[0]
      || (cfg.interfaces.find((i) => i.name === name.slice(1))?.addresses || [])[0]?.split('/')[0];
    const a = cfg.addresses.find((x) => x.name === name);
    if (!a) return undefined;
    const v = String(a.value[0]);
    const [ip, bits] = v.split('-')[0].split('/');
    if (!bits || Number(bits) > 28) return ip;
    const p4 = ip.split('.').map(Number); p4[3] = (p4[3] & 0xf0) + 10;   // a host inside the network, e.g. 10.0.0.10
    return p4.join('.');
  };
  async function paintMap() {
    const cfg = await getConfig();
    const rules = cfg.nat.filter((r) => r.enabled);
    mapBox.replaceChildren(...(rules.length ? rules.map((r) => {
      const ex = natRuleExample(r, resolve(cfg));
      const hits = counters[`fac:nat:${r.id}`]?.packets || 0;
      return h('div.natmap-item', h('div.natmap-h', h('span.mono.faint', '#' + r.id), h('strong', r.name), chip(t('nat.' + r.type), 'nat'), h('span.grow'), h('span.faint', `${fmtCompact(hits)} ${t('nat.hits')}`)),
        natViz({ ...ex, compact: true, labels: { before: t('nv.before'), after: t('nv.after') } }));
    }) : [h('p.muted', t('nat.empty'))]));
  }
  paintMap();
  ctx.onCleanup(onConfig(() => paintMap()));
  el.append(h('div.stack', { style: { gap: '14px' } }, scope(t('nat.map'), mapBox, { sub: t('nat.mapSub') }), crud.el, cliBox([`${tgp}nft list chain inet fac prerouting`, `${tgp}nft list chain inet fac postrouting`, `${tgp}conntrack -L -o extended | grep -E 'dport|sport'`])));
}
