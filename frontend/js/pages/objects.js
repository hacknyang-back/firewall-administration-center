// Address and service objects.
import { h, t, registerStrings } from '../core.js';
import { pageHead, chip, tags } from '../components/ui.js';
import { crudSection } from '../components/crud.js';
import { field, input, select, listInput, multiSelect, radioCards } from '../components/form.js';

registerStrings('ko', {
  'addr.desc': '정책과 NAT에서 이름으로 참조하는 IP 주소 객체입니다. 이름을 쓰면 정책이 읽기 쉬워지고 주소가 바뀌어도 한 곳만 고치면 됩니다.',
  'addr.add': '주소 객체 추가', 'addr.value': '값', 'addr.usedBy': '사용처', 'addr.host': '호스트', 'addr.network': '네트워크', 'addr.range': '범위', 'addr.group': '그룹',
  'addr.valueHint.host': '단일 IP, 한 줄에 하나 (예: 172.16.10.10)', 'addr.valueHint.network': 'CIDR, 한 줄에 하나 (예: 192.168.10.0/24)',
  'addr.valueHint.range': '시작-끝, 한 줄에 하나 (예: 192.168.10.100-192.168.10.150)', 'addr.members': '구성원', 'addr.empty': '주소 객체가 없습니다',
  'addr.emptyText': 'LAN 서브넷이나 웹 서버처럼 자주 쓰는 주소에 이름을 붙이세요.', 'addr.unused': '미사용',
  'svc.desc': '프로토콜과 포트를 묶은 서비스 객체입니다. 정책의 서비스 열에서 사용합니다.',
  'svc.add': '서비스 추가', 'svc.ports': '포트', 'svc.portsHint': '포트 또는 범위, 한 줄에 하나 (예: 443, 8000-8080). ICMP/any는 비워 두세요.',
  'svc.empty': '서비스 객체가 없습니다', 'svc.emptyText': 'HTTP(tcp/80)처럼 자주 쓰는 포트를 등록하세요.',
});
registerStrings('en', {
  'addr.desc': 'Named IP objects referenced by policies and NAT. Names keep policies readable, and an address change is made in one place.',
  'addr.add': 'Add address', 'addr.value': 'Value', 'addr.usedBy': 'Used by', 'addr.host': 'Host', 'addr.network': 'Network', 'addr.range': 'Range', 'addr.group': 'Group',
  'addr.valueHint.host': 'Single IPs, one per line (e.g. 172.16.10.10)', 'addr.valueHint.network': 'CIDR, one per line (e.g. 192.168.10.0/24)',
  'addr.valueHint.range': 'start-end, one per line (e.g. 192.168.10.100-192.168.10.150)', 'addr.members': 'Members', 'addr.empty': 'No address objects yet',
  'addr.emptyText': 'Name the addresses you use often, like the LAN subnet or the web server.', 'addr.unused': 'unused',
  'svc.desc': 'Protocol and port bundles, used in the Service column of policies.',
  'svc.add': 'Add service', 'svc.ports': 'Ports', 'svc.portsHint': 'Port or range, one per line (e.g. 443, 8000-8080). Leave empty for ICMP/any.',
  'svc.empty': 'No service objects yet', 'svc.emptyText': 'Register the ports you use often, like HTTP (tcp/80).',
});

const TYPE_KIND = { host: 'info', network: 'ok', range: 'warn', group: 'nat' };

function usedBy(cfg, name, field) {
  if (!cfg) return [];
  const out = [];
  cfg.policies.forEach((p) => { if ((field === 'svc' ? p.service : [...p.src, ...p.dst]).includes(name)) out.push('#' + p.id); });
  if (field !== 'svc') {
    cfg.nat.forEach((n) => { if (n.src === name || n.dst === name) out.push('NAT ' + n.id); });
    cfg.addresses.forEach((a) => { if (a.type === 'group' && a.value.includes(name)) out.push(a.name); });
  }
  return out;
}
const usedCell = (list) => (list.length ? h('div.tags', list.map((u) => h('span.tag', u))) : h('span.faint', t('addr.unused')));

export async function renderAddresses(el) {
  el.append(pageHead(t('page.addresses'), t('addr.desc')));
  const crud = crudSection({
    section: 'addresses', keyField: 'name', addLabel: t('addr.add'), emptyTitle: t('addr.empty'), emptyText: t('addr.emptyText'),
    columns: [
      { key: 'name', label: t('common.name'), render: (r) => h('strong', r.name) },
      { key: 'type', label: t('common.type'), render: (r) => chip(t('addr.' + r.type), TYPE_KIND[r.type]) },
      { key: 'value', label: t('addr.value'), text: (r) => r.value.join(' '), render: (r) => h('div.tags', r.value.map((v) => h('span.tag', v))) },
      { key: 'used', label: t('addr.usedBy'), sort: false, render: (r) => usedCell(usedBy(crud.cfg(), r.name, 'addr')) },
      { key: 'description', label: t('common.description') },
    ],
    form: (it, cfg) => {
      const type = radioCards('addr-type', ['host', 'network', 'range', 'group'].map((x) => [x, t('addr.' + x)]), it?.type || 'network');
      const name = input(it?.name, { required: true, maxlength: 31, name: 'name' });
      const desc = input(it?.description, { name: 'description' });
      const valueWrap = h('div');
      let valueCtl;
      const hint = h('div.hint');
      function renderValue() {
        const ty = type.getValue();
        const cur = valueCtl ? valueCtl.getValue().filter((v) => v !== 'any') : (it?.value || []);
        if (ty === 'group') {
          valueCtl = multiSelect(cfg.addresses.filter((a) => a.name !== it?.name).map((a) => ({ value: a.name, desc: a.type })), it?.type === 'group' ? it.value : [], { any: false, label: t('addr.members') });
          hint.textContent = '';
        } else {
          valueCtl = listInput(it && it.type !== 'group' ? cur : cur.filter((v) => /[\d:]/.test(v)), { class: 'textarea', name: 'value', placeholder: { host: '172.16.10.10', network: '192.168.10.0/24', range: '192.168.10.100-192.168.10.150' }[ty] });
          hint.textContent = t('addr.valueHint.' + ty);
        }
        valueWrap.replaceChildren(field(ty === 'group' ? t('addr.members') : t('addr.value'), valueCtl), hint);
      }
      type.addEventListener('change', renderValue);
      renderValue();
      return {
        body: h('div.form-grid', field(t('common.name'), name, { full: true }), h('div.field.full', h('span.label', t('common.type')), type),
          h('div.full', valueWrap), field(t('common.description'), desc, { full: true })),
        read: () => ({ name: name.getValue(), type: type.getValue(), value: valueCtl.getValue(), description: desc.getValue() }),
      };
    },
  });
  el.append(crud.el);
}

export async function renderServices(el) {
  el.append(pageHead(t('page.services'), t('svc.desc')));
  const crud = crudSection({
    section: 'services', keyField: 'name', addLabel: t('svc.add'), emptyTitle: t('svc.empty'), emptyText: t('svc.emptyText'),
    columns: [
      { key: 'name', label: t('common.name'), render: (r) => h('strong', r.name) },
      { key: 'protocol', label: t('common.protocol'), render: (r) => chip(r.protocol.toUpperCase(), { tcp: 'info', udp: 'nat', icmp: 'warn' }[r.protocol] || 'plain') },
      { key: 'ports', label: t('svc.ports'), text: (r) => r.ports.join(' '), render: (r) => (r.ports.length ? h('div.tags', r.ports.map((p) => h('span.tag', p))) : h('span.faint', '–')) },
      { key: 'used', label: t('addr.usedBy'), sort: false, render: (r) => usedCell(usedBy(crud.cfg(), r.name, 'svc')) },
      { key: 'description', label: t('common.description') },
    ],
    form: (it) => {
      const c = { name: input(it?.name, { required: true, maxlength: 31 }), protocol: select(['tcp', 'udp', 'icmp', 'icmpv6', 'any'], it?.protocol || 'tcp'),
        ports: listInput(it?.ports, { placeholder: '443' }), description: input(it?.description) };
      return {
        body: h('div.form-grid', field(t('common.name'), c.name), field(t('common.protocol'), c.protocol),
          field(t('svc.ports'), c.ports, { full: true, hint: t('svc.portsHint') }), field(t('common.description'), c.description, { full: true })),
        read: () => ({ name: c.name.getValue(), protocol: c.protocol.getValue(), ports: c.ports.getValue(), description: c.description.getValue() }),
      };
    },
  });
  el.append(crud.el);
}
