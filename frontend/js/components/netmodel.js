/* Network model helpers: map interfaces / IPs / sessions onto zones, classify services.
 * Pure functions (no DOM), shared by topology, dashboard, sessions explorer and reports.
 *
 * Usage
 *   const m = zoneModel(cfg, ifaces, lab);         // cfg=/api/config, ifaces=/api/interfaces, lab=/api/lab (optional)
 *   m.zoneOfIf('ens34')    -> { name:'LAN', role:'lan', color:'var(--z-lan)' } | null
 *   m.zoneOfIp('8.8.8.8')  -> zone object; addresses outside every connected subnet go to the WAN zone
 *   m.isLocal(ip)          -> true when the IP belongs to the firewall itself
 *   sessionPair(s, m)      -> { from:'LAN', to:'WAN' }   (to = real destination after DNAT = reply.src)
 *   aggregatePairs(list,m) -> [{ from, to, key:'LAN→WAN', sessions, bytes, packets }] sorted by sessions
 *   appOf(session, sites)  -> { app:'HTTPS', category:'web', site?:'www.example.com' }
 *   zoneColor(role)        -> CSS colour var for a zone role
 */

export const ZONE_ORDER = ['wan', 'lan', 'dmz', 'vpn', 'guest', 'mgmt', 'custom'];
export const zoneColor = (role, scope = false) => `var(--${scope ? 'sz' : 'z'}-${ZONE_ORDER.includes(role) ? role : 'custom'})`;

export function ipToInt(ip) {
  const p = String(ip).split('.');
  if (p.length !== 4) return null;
  return p.reduce((x, y) => ((x << 8) + (Number(y) & 255)) >>> 0, 0);
}
export function inCidr(ip, cidr) {
  const [net, bits0] = String(cidr).split('/');
  const a = ipToInt(ip), b = ipToInt(net);
  if (a == null || b == null) return false;
  const bits = Number(bits0 ?? 32);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
}

export function zoneModel(cfg, ifaces = [], lab = null) {
  const zones = (cfg?.zones || []).map((z) => ({ ...z, color: zoneColor(z.role), scolor: zoneColor(z.role, true) }));
  const byIf = {};
  zones.forEach((z) => z.interfaces.forEach((i) => { byIf[i] = z; }));
  // interface -> addresses: live first, then lab topology, then managed config
  const addrs = {};
  (ifaces || []).forEach((i) => { if (i.name !== 'lo') addrs[i.name] = (i.addresses || []).filter((a) => a.includes('.')); });
  const fw = lab?.topology?.nodes?.find((n) => n.role === 'firewall');
  (fw?.interfaces || []).forEach((i) => { if (!addrs[i.name]?.length && i.ip) addrs[i.name] = [i.ip]; });
  (cfg?.interfaces || []).forEach((i) => { if (!addrs[i.name]?.length) addrs[i.name] = i.addresses || []; });
  const localIps = new Set(Object.values(addrs).flat().map((a) => a.split('/')[0]));
  const wan = zones.find((z) => z.role === 'wan') || null;
  function zoneOfIf(n) { return byIf[n] || null; }
  function ifOfIp(ip) {
    for (const [n, list] of Object.entries(addrs)) if (list.some((c) => inCidr(ip, c))) return n;
    return null;
  }
  function zoneOfIp(ip) {
    const n = ifOfIp(ip);
    if (n) return byIf[n] || { name: n, role: 'custom', color: zoneColor('custom'), scolor: zoneColor('custom', true), interfaces: [n] };
    return wan;   // default route points to the WAN side
  }
  return { zones, addrs, zoneOfIf, zoneOfIp, ifOfIp, isLocal: (ip) => localIps.has(ip), wan };
}

export function sessionPair(s, m) {
  const fz = s.orig ? m.zoneOfIp(s.orig.src) : null;
  const realDst = s.reply ? s.reply.src : s.orig?.dst;
  const to = m.isLocal(realDst) ? 'FW' : (m.zoneOfIp(realDst)?.name || '?');
  return { from: fz?.name || '?', to };
}

export function aggregatePairs(sessions, m) {
  const map = new Map();
  (sessions || []).forEach((s) => {
    const p = sessionPair(s, m);
    const key = p.from + '→' + p.to;
    const e = map.get(key) || { from: p.from, to: p.to, key, sessions: 0, bytes: 0, packets: 0 };
    e.sessions++; e.bytes += s.bytes || 0; e.packets += s.packets || 0;
    map.set(key, e);
  });
  return [...map.values()].sort((a, b) => b.sessions - a.sessions);
}

const PORTS = {
  tcp: { 80: 'HTTP', 8080: 'HTTP-alt', 443: 'HTTPS', 22: 'SSH', 25: 'SMTP', 3389: 'RDP', 53: 'DNS', 21: 'FTP', 3306: 'MySQL', 8443: 'HTTPS-alt' },
  udp: { 53: 'DNS', 123: 'NTP', 51820: 'WireGuard', 443: 'QUIC', 67: 'DHCP', 514: 'Syslog' },
};
/** Port-based application guess (plus lab site catalogue when available). */
export function appOf(s, sites = []) {
  const realDst = s.reply ? s.reply.src : s.orig?.dst;
  const site = sites.find((x) => x.ip === s.orig?.dst || x.ip === realDst);
  const dport = Number(s.orig?.dport);
  let app = s.proto === 'icmp' ? 'ICMP' : (PORTS[s.proto]?.[dport] || (s.proto ? `${s.proto.toUpperCase()}/${dport || '?'}` : '?'));
  return { app, category: site?.category || null, site: site?.name || null };
}

/** Group a list into [{key, n, bytes}] by fn, sorted desc by n. */
export function groupBy(list, fn, weight = () => 1) {
  const m = new Map();
  list.forEach((x) => { const k = fn(x); const e = m.get(k) || { key: k, n: 0, bytes: 0 }; e.n += weight(x); e.bytes += x.bytes || 0; m.set(k, e); });
  return [...m.values()].sort((a, b) => b.n - a.n);
}
