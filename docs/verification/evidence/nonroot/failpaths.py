"""Exploratory: call every engine-touching endpoint as non-root and record what the API reports."""
import json, os, sys, tempfile
from pathlib import Path
os.environ["FAC_LAB_PREFIX"] = "fa"
from fastapi.testclient import TestClient
from fac.app import create_app
d = Path(tempfile.mkdtemp(prefix="fac-audit-"))
c = TestClient(create_app(d)); H = {"X-FAC-Request": "1"}
c.post("/api/login", json={"username": "admin", "password": "hacknyang"})
out = {}
def rec(name, r):
    try: body = r.json()
    except Exception: body = r.text[:300]
    s = json.dumps(body, ensure_ascii=False)
    out[name] = {"status": r.status_code, "body": s[:700]}
    print(f"### {name} [{r.status_code}] {s[:500]}")
rec("lab.create", c.post("/api/lab/create", headers=H))
rec("lab.status", c.get("/api/lab"))
rec("lab.probe", c.post("/api/lab/probe", json={"src": "lan", "proto": "icmp", "dst": "203.0.113.50"}, headers=H))
rec("validate.lab", c.post("/api/validate", json={"target": "lab"}, headers=H))
rec("apply.lab", c.post("/api/apply", json={"target": "lab", "confirm_timeout": 0}, headers=H))
rec("apply.status", c.get("/api/apply/status?target=lab"))
rec("sessions.kill", c.post("/api/sessions/kill", json={"proto": "tcp", "src": "10.0.0.1", "dst": "10.0.0.2", "sport": 1, "dport": 2}, headers=H))
rec("counters", c.get("/api/counters"))
rec("ruleset", c.get("/api/ruleset"))
rec("fwlog", c.get("/api/logs/firewall"))
rec("capture", c.post("/api/capture", json={"iface": "ens32", "filter": "icmp", "count": 5, "seconds": 2, "target": "host"}, headers=H))
rec("capture.badiface", c.post("/api/capture", json={"iface": "nope0", "filter": "", "count": 5, "seconds": 2, "target": "host"}, headers=H))
rec("ids.start", c.post("/api/security/ids/start", headers=H))
rec("ids.status", c.get("/api/security/status"))
rec("ids.reload", c.post("/api/security/ids/reload", headers=H))
rec("rules.update", c.post("/api/security/rules/update", headers=H))
rec("blocks.add", c.post("/api/security/blocks", json={"ip": "198.51.100.7", "minutes": 5}, headers=H))
rec("blocks.list", c.get("/api/security/blocks"))
rec("dns.status", c.get("/api/dns/status"))
rec("dns.test", c.post("/api/dns/test", json={"domain": "ads.example", "host": "lan"}, headers=H))
rec("vpn.status", c.get("/api/vpn/status"))
rec("vpn.rotate", c.post("/api/vpn/keys/rotate", headers=H))
rec("vpn.road.setup", c.post("/api/vpn/lab/road/setup", headers=H))
rec("qos.status", c.get("/api/qos/status"))
rec("qos.stats", c.get("/api/qos/stats"))
rec("net.state", c.get("/api/net/state"))
rec("net.verify", c.post("/api/net/verify", json={"target": "lab"}, headers=H))
rec("analytics.sample", c.post("/api/analytics/sample", headers=H))
rec("report.html", c.get("/api/reports/24h.html"))
rec("report.csv", c.get("/api/reports/24h.csv"))
rec("lab.http", c.post("/api/lab/http", json={"host": "lan", "site": "www"}, headers=H))
rec("disable.lab", c.post("/api/disable", json={"target": "lab"}, headers=H))
rec("audit", c.get("/api/logs/audit?limit=50"))
json.dump(out, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
