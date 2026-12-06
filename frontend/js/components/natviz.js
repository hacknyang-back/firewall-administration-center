/* NAT before/after visualizer: two packet-header cards; the fields NAT rewrote morph from the old
 * value to the new one and stay highlighted in the NAT colour (violet). Used by the NAT page (per rule),
 * the session drawer (conntrack orig vs reply), the simulator and the dashboard.
 *
 * Usage
 *   natViz({ before:{src,sport,dst,dport,proto}, after:{...}, stage:'DNAT', rule:'#100 Publish-Web',
 *            labels:{ before:'Client sent', after:'Server received' }, compact:false, play:true })
 *     -> HTMLElement (.natviz). el.replay() re-runs the morph animation.
 *   tupleViz(session)               conntrack entry -> natViz (orig tuple vs. what the server saw, derived from reply)
 *   natRuleExample(rule, resolve)   NAT rule -> { before, after, stage } sample packets for that rule;
 *                                   resolve(name) -> first IP of an address object, resolve('@ens33') -> interface IP
 *   diffFields(a, b)                -> ['dst','dport'] fields that differ
 * Motion: the morph is skipped under prefers-reduced-motion (final state shown at once).
 */
import { h, t, registerStrings } from '../core.js';

registerStrings('ko', {
  'nv.before': '변환 전', 'nv.after': '변환 후', 'nv.clientSent': '클라이언트가 보낸 패킷', 'nv.serverSaw': '서버가 받은 패킷',
  'nv.unchanged': '주소 변환 없음', 'nv.changed': '{n}개 필드 변경', 'nv.replay': '다시 보기', 'nv.src': '출발지', 'nv.dst': '목적지',
  'nv.ifaddr': '{if}의 주소', 'nv.example': '예시 패킷',
});
registerStrings('en', {
  'nv.before': 'Before', 'nv.after': 'After', 'nv.clientSent': 'Client sent', 'nv.serverSaw': 'Server received',
  'nv.unchanged': 'No address translation', 'nv.changed': '{n} field(s) rewritten', 'nv.replay': 'Replay', 'nv.src': 'Source', 'nv.dst': 'Destination',
  'nv.ifaddr': 'address of {if}', 'nv.example': 'example packet',
});

const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const F = ['src', 'sport', 'dst', 'dport'];
export function diffFields(a, b) {
  if (!a || !b) return [];
  return F.filter((f) => a[f] != null && b[f] != null && String(a[f]) !== String(b[f]));
}

function ep(pkt, ipK, portK, changed, old) {
  const val = `${pkt[ipK] ?? '*'}${pkt[portK] != null && pkt[portK] !== '' ? ':' + pkt[portK] : ''}`;
  const oldVal = old ? `${old[ipK] ?? '*'}${old[portK] != null && old[portK] !== '' ? ':' + old[portK] : ''}` : null;
  const isChg = changed.includes(ipK) || changed.includes(portK);
  return h('div.nv-ep', { class: isChg ? 'chg' : null },
    isChg && oldVal ? h('span.nv-old', oldVal) : null,
    h('span.nv-new', val));
}

function card(pkt, label, changed, old) {
  return h('div.nv-card', { class: changed.length ? 'is-after' : null },
    h('div.nv-head', h('span.nv-proto', String(pkt.proto || 'ip').toUpperCase()), h('span.nv-lbl', label)),
    h('div.nv-row', h('span.nv-k', t('nv.src')), ep(pkt, 'src', 'sport', changed, old)),
    h('div.nv-row', h('span.nv-k', t('nv.dst')), ep(pkt, 'dst', 'dport', changed, old)));
}

export function natViz({ before, after, stage, rule, labels = {}, compact = false, play = true } = {}) {
  const changed = diffFields(before, after);
  const el = h('div.natviz', { class: [compact ? 'compact' : null, changed.length ? 'has-chg' : 'no-chg'] });
  const mid = h('div.nv-mid',
    h('div.nv-arrow', h('i'), h('b')),
    stage ? h('span.nv-stage', stage) : null,
    rule ? h('span.nv-rule', rule) : null,
    h('span.nv-sum', changed.length ? t('nv.changed', { n: changed.length }) : t('nv.unchanged')));
  el.append(card(before, labels.before || t('nv.before'), [], null), mid, card(after, labels.after || t('nv.after'), changed, before));
  el.replay = () => {
    if (reduce()) { el.classList.add('done'); return; }
    el.classList.remove('play', 'done'); void el.offsetWidth; el.classList.add('play');
  };
  if (play && changed.length) setTimeout(() => el.replay(), 60); else el.classList.add('done');
  return el;
}

export function tupleViz(s, opts = {}) {
  const before = { ...s.orig, proto: s.proto };
  const after = s.reply ? { src: s.reply.dst, sport: s.reply.dport, dst: s.reply.src, dport: s.reply.sport, proto: s.proto } : before;
  const stage = [s.dnat ? 'DNAT' : null, s.snat ? 'SNAT' : null].filter(Boolean).join(' + ') || null;
  return natViz({ before, after, stage, labels: { before: t('nv.clientSent'), after: t('nv.serverSaw') }, ...opts });
}

export function natRuleExample(r, resolve = (x) => x) {
  const pick = (v, dflt) => (!v || v === 'any' ? dflt : resolve(v) || v);
  const proto = r.protocol && r.protocol !== 'any' ? r.protocol : 'tcp';
  if (r.type === 'dnat') {
    const dport = r.dport ? String(r.dport).split(/[,-]/)[0] : '80';
    const before = { proto, src: pick(r.src, '203.0.113.50'), sport: 40000, dst: pick(r.dst, (r.in_interface && resolve('@' + r.in_interface)) || '203.0.113.1'), dport };
    const after = { ...before, dst: r.to_address || before.dst, dport: r.to_port || dport };
    return { before, after, stage: 'DNAT' };
  }
  const before = { proto, src: pick(r.src, '192.168.10.10'), sport: 51000, dst: pick(r.dst, '93.184.216.34'), dport: 443 };
  const to = r.type === 'masquerade' ? ((r.out_interface && resolve('@' + r.out_interface)) || t('nv.ifaddr', { if: r.out_interface || 'oif' })) : r.to_address;
  const after = { ...before, src: to };
  return { before, after, stage: r.type === 'masquerade' ? 'Masquerade' : 'SNAT' };
}
