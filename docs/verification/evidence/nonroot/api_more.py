import json, os, sys, re, tempfile, pathlib
os.environ["FAC_LAB_PREFIX"] = "fa"
from fastapi.testclient import TestClient
import fac.app as A
A.AUTH_DISABLED = True
d = pathlib.Path(tempfile.mkdtemp())
c = TestClient(A.create_app(d), raise_server_exceptions=False)
H = {"X-FAC-Request": "1"}
R = {}
def rec(k, r): R[k] = (r.status_code, r.text[:260]); print(k, r.status_code, r.text[:200].replace("\n", " "))
# corrected payloads of the earlier 422 calls (lab is down, no root)
rec("lab.probe", c.post("/api/lab/probe", json={"src": "fac-lan", "proto": "tcp", "dst": "203.0.113.50", "port": 80}, headers=H))
rec("sessions.kill", c.post("/api/sessions/kill", json={"target": "lab", "proto": "tcp", "src": "192.168.10.10", "dst": "203.0.113.50", "sport": "40000", "dport": "80"}, headers=H))
rec("ids.start", c.post("/api/security/ids/start", json={"target": "lab"}, headers=H))
rec("ids.reload", c.post("/api/security/ids/reload", json={"target": "lab"}, headers=H))
rec("vpn.rotate", c.post("/api/vpn/keys/rotate", json={"target": "lab"}, headers=H))
rec("dns.test.lab_down", c.post("/api/dns/test", json={"name": "example.com", "target": "lab"}, headers=H))
rec("lab.http", c.post("/api/lab/tools/http", json={"ip": "203.0.113.60"}, headers=H))
# VPN: private key shown once, never stored
r = c.post("/api/vpn/peers", json={"name": "audit-phone", "target": "lab"}, headers=H); rec("vpn.peer.add", r)
priv = re.search(r"PrivateKey\s*=\s*(\S+)", r.json().get("client_config", ""))
hits = [str(p) for p in d.rglob("*") if p.is_file() and priv and priv.group(1) in p.read_text(errors="ignore")]
R["vpn.private_key_not_stored"] = (bool(priv) and not hits, hits); print("vpn.private_key_not_stored", bool(priv) and not hits, hits)
r2 = c.get("/api/vpn/peers/audit-phone/config?target=lab")
R["vpn.config_redownload_has_no_key"] = (priv.group(1) not in r2.text, r2.text.count("PrivateKey")); print("redownload", R["vpn.config_redownload_has_no_key"], r2.text[:160].replace("\n"," | "))
# DNS classify / QoS plan / revisions
rec("dns.check", c.post("/api/dns/check", json={"name": "www.example.com"}, headers=H))
rec("dns.categories", c.get("/api/dns/categories"))
rec("qos.plan", c.get("/api/qos/plan?target=lab"))
rec("revisions.list", c.get("/api/revisions"))
rec("revisions.missing", c.get("/api/revisions/999"))
rec("revisions.restore_missing", c.post("/api/revisions/999/restore", headers=H))
rec("compile", c.get("/api/compile"))
rec("simulate", c.post("/api/simulate", json={"src": "192.168.10.10", "dst": "203.0.113.50", "proto": "tcp", "dport": 443, "in_if": "ens34", "target": "lab"}, headers=H))
rec("simulate.denied", c.post("/api/simulate", json={"src": "172.16.10.10", "dst": "192.168.10.10", "proto": "tcp", "dport": 22, "in_if": "ens35", "target": "lab"}, headers=H))
json.dump(R, open(sys.argv[1], "w"), indent=1, default=str)
