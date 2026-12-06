/* Minimal pcap reader for the education area (no dependencies).
 * Supports classic libpcap files (both byte orders, us/ns) with link types
 * EN10MB (1), RAW (101), LINUX_SLL (113) and LINUX_SLL2 (276), IPv4 only.
 * Extracts what lessons need: TLS ClientHello SNI (RFC 8446 §4.1.2 + RFC 6066 §3)
 * and DNS query names (RFC 1035 §4.1.2), with byte offsets for hex highlighting. */

export function readPcap(buf) {
  const dv = new DataView(buf);
  if (buf.byteLength < 24) return { packets: [], error: 'short file' };
  const magic = dv.getUint32(0, false);
  let le;
  if (magic === 0xa1b2c3d4 || magic === 0xa1b23c4d) le = false;
  else if (magic === 0xd4c3b2a1 || magic === 0x4d3cb2a1) le = true;
  else return { packets: [], error: 'not a pcap file' };
  const linktype = dv.getUint32(20, le) & 0x0fffffff;
  const packets = [];
  let off = 24;
  while (off + 16 <= buf.byteLength) {
    const incl = dv.getUint32(off + 8, le);
    const start = off + 16;
    if (start + incl > buf.byteLength) break;
    const data = new Uint8Array(buf, start, incl);
    const pkt = decode(data, linktype);
    if (pkt) packets.push({ ...pkt, ts: dv.getUint32(off, le), frame: data });
    off = start + incl;
  }
  return { linktype, packets };
}

function decode(b, linktype) {
  let ip = 0;
  let etype = 0x0800;
  if (linktype === 1) { etype = (b[12] << 8) | b[13]; ip = 14; if (etype === 0x8100) { etype = (b[16] << 8) | b[17]; ip = 18; } }
  else if (linktype === 113) { etype = (b[14] << 8) | b[15]; ip = 16; }
  else if (linktype === 276) { etype = (b[0] << 8) | b[1]; ip = 20; }
  else if (linktype === 101) { ip = 0; }
  else return null;
  if (etype !== 0x0800 || (b[ip] >> 4) !== 4) return null;
  const ihl = (b[ip] & 15) * 4;
  const proto = b[ip + 9];
  const src = `${b[ip + 12]}.${b[ip + 13]}.${b[ip + 14]}.${b[ip + 15]}`;
  const dst = `${b[ip + 16]}.${b[ip + 17]}.${b[ip + 18]}.${b[ip + 19]}`;
  const l4 = ip + ihl;
  const sport = (b[l4] << 8) | b[l4 + 1];
  const dport = (b[l4 + 2] << 8) | b[l4 + 3];
  let payload = l4 + 8;
  let flags = null;
  if (proto === 6) { payload = l4 + (b[l4 + 12] >> 4) * 4; flags = b[l4 + 13]; }
  const totalLen = (b[ip + 2] << 8) | b[ip + 3];
  const end = Math.min(b.length, ip + totalLen);
  return { proto: proto === 6 ? 'tcp' : proto === 17 ? 'udp' : proto === 1 ? 'icmp' : String(proto), src, dst, sport, dport, flags, ipOff: ip, l4Off: l4, payloadOff: payload, payloadEnd: end };
}

/** find the SNI host_name in a TLS ClientHello carried by this packet */
export function tlsSni(pkt) {
  const b = pkt.frame; let p = pkt.payloadOff;
  if (pkt.proto !== 'tcp' || p + 9 > pkt.payloadEnd) return null;
  if (b[p] !== 0x16 || b[p + 5] !== 0x01) return null; // handshake record, ClientHello
  const recStart = p;
  p += 5 + 4; // record header + handshake header
  p += 2 + 32; // legacy_version + random
  p += 1 + b[p]; // session id
  p += 2 + ((b[p] << 8) | b[p + 1]); // cipher suites
  p += 1 + b[p]; // compression methods
  if (p + 2 > pkt.payloadEnd) return null;
  const extEnd = p + 2 + ((b[p] << 8) | b[p + 1]);
  p += 2;
  while (p + 4 <= extEnd && p + 4 <= pkt.payloadEnd) {
    const type = (b[p] << 8) | b[p + 1];
    const len = (b[p + 2] << 8) | b[p + 3];
    if (type === 0) { // server_name
      const nameLen = (b[p + 7] << 8) | b[p + 8];
      const nameOff = p + 9;
      const name = String.fromCharCode(...b.subarray(nameOff, nameOff + nameLen));
      return { name, nameOff, nameLen, extOff: p, recordOff: recStart };
    }
    p += 4 + len;
  }
  return null;
}

/** decode the first question of a DNS query in a UDP packet */
export function dnsQuestion(pkt) {
  if (pkt.proto !== 'udp' || (pkt.dport !== 53 && pkt.sport !== 53)) return null;
  const b = pkt.frame; const base = pkt.payloadOff;
  let p = base + 12; const labels = []; const start = p;
  while (p < pkt.payloadEnd && b[p] !== 0) { const n = b[p]; labels.push(String.fromCharCode(...b.subarray(p + 1, p + 1 + n))); p += 1 + n; }
  const qtype = (b[p + 1] << 8) | b[p + 2];
  const isResponse = !!(b[base + 2] & 0x80);
  return { name: labels.join('.'), nameOff: start, nameLen: p + 1 - start, qtype, isResponse, rcode: b[base + 3] & 15 };
}

/** rows of a hex dump: [{off, hex:[..], ascii:[..]}] (16 bytes per row) */
export function hexRows(bytes, from = 0, to = bytes.length) {
  const rows = [];
  for (let r = from - (from % 16); r < to; r += 16) {
    const cells = [];
    for (let i = r; i < r + 16; i += 1) cells.push(i < to && i >= from ? i : -1);
    rows.push({ off: r, cells });
  }
  return rows;
}
