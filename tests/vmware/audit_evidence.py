"""Functional-audit evidence: GUI/API state vs the real Linux kernel, Practice Lab only.

Starts a throw-away FAC server (FAC_AUTH=off, own data dir, lab prefix ``fe``), builds the
lab, applies the default configuration to target ``lab`` and compares what the API/GUI says
with what nft / conntrack say inside the lab firewall namespace. Never touches the host
target. Requires root. Writes OUT/audit_evidence.json and OUT/shots/*.png.

    sudo PYTHONPATH=backend .venv/bin/python tests/vmware/audit_evidence.py OUT_DIR
"""
from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PREFIX = "fe"
FW = f"{PREFIX}-fw"
R: dict = {}


def check(name: str, ok: bool, **evidence) -> None:
    R[name] = {"status": "PASS" if ok else "FAIL", **evidence}
    print(("PASS " if ok else "FAIL ") + name, json.dumps(evidence, ensure_ascii=False, default=str)[:300], flush=True)


def sh(*argv: str) -> subprocess.CompletedProcess:
    return subprocess.run(list(argv), capture_output=True, text=True, timeout=60)


def nsx(*argv: str) -> subprocess.CompletedProcess:
    return sh("ip", "netns", "exec", FW, *argv)


class Api:
    def __init__(self, base: str):
        self.base = base

    def call(self, method: str, path: str, body=None):
        req = urllib.request.Request(self.base + "/api" + path, method=method,
                                     data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "X-FAC-Request": "1"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.status, json.loads(r.read() or b"null")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null")

    def get(self, p):
        return self.call("GET", p)[1]

    def post(self, p, b=None):
        return self.call("POST", p, b if b is not None else {})


def kernel_counters() -> dict:
    data = json.loads(nsx("nft", "-j", "list", "table", "inet", "fac").stdout or "{}")
    out = {}
    for item in data.get("nftables", []):
        rule = item.get("rule")
        if not rule or not rule.get("comment", "").startswith("fac:"):
            continue
        for e in rule["expr"]:
            if "counter" in e:
                c = out.setdefault(rule["comment"], {"packets": 0, "bytes": 0})
                c["packets"] += e["counter"]["packets"]
                c["bytes"] += e["counter"]["bytes"]
    return out


def main(out: Path) -> int:
    assert os.geteuid() == 0, "run as root"
    out.mkdir(parents=True, exist_ok=True)
    data = Path(tempfile.mkdtemp(prefix="fac-audit-"))
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = dict(os.environ, FAC_DATA_DIR=str(data), FAC_AUTH="off", FAC_LAB_PREFIX=PREFIX, PYTHONPATH=str(ROOT / "backend"))
    srv = subprocess.Popen([sys.executable, "-m", "uvicorn", "--factory", "fac.app:create_app", "--host", "127.0.0.1",
                            "--port", str(port)], cwd=ROOT / "backend", env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}"
    api = Api(base)
    for _ in range(100):
        try:
            urllib.request.urlopen(base + "/api/session", timeout=1)
            break
        except Exception:
            time.sleep(0.2)
    try:
        st, lab = api.post("/lab/create")
        check("lab.create", st == 200 and lab.get("ok"), failed=[s for s in lab.get("steps", []) if not s.get("ok")][:3])
        ns = sh("ip", "netns", "list").stdout
        check("lab.namespaces_exist", all(f"{PREFIX}-{n}" in ns for n in ("fw", "lan", "wan", "dmz")), netns=ns.split())

        # AUD-02 as root: no table yet -> "absent", not an error
        rs = api.get("/ruleset?target=lab")
        check("ruleset.absent_before_apply", rs["loaded"] is False and rs["error"] is None, ruleset=rs)

        st, ap = api.post("/apply", {"target": "lab", "confirm_timeout": 0, "message": "audit"})
        check("apply.lab", st == 200 and ap.get("ok"), result={k: ap.get(k) for k in ("ok", "error", "revision")})

        cfg = api.get("/config")
        kernel = nsx("nft", "list", "table", "inet", "fac").stdout
        (out / "kernel_ruleset.nft").write_text(kernel)
        (out / "compiled_candidate.nft").write_text(api.get("/compile")["script"])
        rs = api.get("/ruleset?target=lab")
        check("ruleset.api_equals_kernel", rs["loaded"] and rs["text"] == kernel, api_len=len(rs["text"]), kernel_len=len(kernel))

        # every enabled policy is in the kernel, in GUI order, with the GUI's verdict
        fwd = kernel.split("chain forward", 1)[1].split("\n\t}", 1)[0] if "chain forward" in kernel else ""
        order = [int(m) for m in re.findall(r'comment "fac:pol:(\d+)"', fwd)]
        want = [p["id"] for p in cfg["policies"] if p["enabled"]]
        check("policy.order_matches_kernel", [i for i in dict.fromkeys(order)] == want, gui=want, kernel=list(dict.fromkeys(order)))
        verdicts = {}
        for p in cfg["policies"]:
            lines = [l for l in fwd.splitlines() if f'"fac:pol:{p["id"]}"' in l]
            verdicts[p["id"]] = (p["action"], all(re.search(rf"\b{p['action']}\b", l) for l in lines) and bool(lines))
        check("policy.verdicts_match_kernel", all(v[1] for v in verdicts.values()), verdicts=verdicts)
        nat_ids = [n["id"] for n in cfg["nat"] if n.get("enabled", True)]
        check("nat.rules_in_kernel", all(f'"fac:nat:{i}"' in kernel for i in nat_ids), nat=nat_ids)
        check("default_drop_in_kernel", "policy drop" in fwd and '"fac:sys:fwd-default"' in fwd)

        # real traffic through the lab firewall, verdict from the probe and from kernel counters
        before = kernel_counters()
        probes = {
            "lan->internet tcp/80 (pol 10 accept + masquerade)": ("fac-lan", "tcp", "203.0.113.50", 80),
            "wan->fw tcp/80 DNAT to DMZ web (nat 100, pol 30)": ("fac-wan", "tcp", "203.0.113.1", 80),
            "dmz->lan tcp/22 (pol 90 drop)": ("fac-dmz", "tcp", "192.168.10.10", 22),
            "dmz->internet tcp/80 (no policy: default drop)": ("fac-dmz", "tcp", "203.0.113.50", 80),
        }
        pr = {}
        for name, (src, proto, dst, p) in probes.items():
            st, res = api.post("/lab/probe", {"src": src, "proto": proto, "dst": dst, "port": p, "timeout": 2})
            pr[name] = res.get("result", res) if st == 200 else {"ok": None, "http": st, "body": res}
        (out / "probes.json").write_text(json.dumps(pr, indent=1, default=str))
        time.sleep(1)
        after = kernel_counters()
        delta = {k: after.get(k, {}).get("packets", 0) - before.get(k, {}).get("packets", 0) for k in after}
        check("traffic.allowed_web", pr[list(probes)[0]].get("ok") is True and delta.get("fac:pol:10", 0) > 0,
              probe=pr[list(probes)[0]], pol10=delta.get("fac:pol:10"))
        check("traffic.dnat_published_web", pr[list(probes)[1]].get("ok") is True and delta.get("fac:pol:30", 0) > 0,
              probe=pr[list(probes)[1]], pol30=delta.get("fac:pol:30"))
        check("traffic.dmz_to_lan_dropped", pr[list(probes)[2]].get("ok") is False and delta.get("fac:pol:90", 0) > 0,
              probe=pr[list(probes)[2]], pol90=delta.get("fac:pol:90"))
        check("traffic.default_drop", pr[list(probes)[3]].get("ok") is False and delta.get("fac:sys:fwd-default", 0) > 0,
              probe=pr[list(probes)[3]], default=delta.get("fac:sys:fwd-default"))

        # GUI counters (API used by the policy table) == kernel counters
        api_ctr = api.get("/counters?target=lab")["counters"]
        k2 = kernel_counters()
        diff = {k: (api_ctr.get(k, {}).get("packets"), v["packets"]) for k, v in k2.items()
                if k.startswith("fac:pol:") and api_ctr.get(k, {}).get("packets") != v["packets"]}
        check("counters.api_equals_kernel", not diff, mismatches=diff)

        # sessions: API vs conntrack in the firewall namespace, DNAT tuple present
        k_sess = nsx("conntrack", "-L", "-o", "extended", "-f", "ipv4").stdout.strip().splitlines()
        a_sess = api.get("/sessions?target=lab")
        dnat = [s for s in a_sess["sessions"] if s.get("dnat")]
        check("sessions.api_count_equals_conntrack", a_sess["error"] is None and abs(a_sess["count"] - len(k_sess)) <= 1,
              api=a_sess["count"], conntrack=len(k_sess))
        check("sessions.dnat_visible", any(s["reply"]["src"] == "172.16.10.10" for s in dnat),
              dnat=[{"orig": s["orig"], "reply": s["reply"]} for s in dnat][:3])

        # quarantine: API block -> kernel set element -> unblock removes it
        st, b = api.post("/security/blocks", {"target": "lab", "ip": "198.51.100.77", "timeout": 600})
        inset = "198.51.100.77" in nsx("nft", "list", "set", "inet", "fac", "fac_block4").stdout
        st2, _ = api.call("DELETE", "/security/blocks/198.51.100.77?target=lab")
        gone = "198.51.100.77" not in nsx("nft", "list", "set", "inet", "fac", "fac_block4").stdout
        check("block.add_and_remove_in_kernel", st == 200 and inset and st2 == 200 and gone, add=st, in_set=inset, remove=st2, removed=gone)

        # GUI with real lab data (screenshots are the evidence for Level 5)
        try:
            from playwright.sync_api import sync_playwright
            shots = out / "shots"
            shots.mkdir(exist_ok=True)
            with sync_playwright() as p:
                b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
                pg = b.new_context(viewport={"width": 1440, "height": 900}).new_page()
                pg.add_init_script("localStorage.setItem('fac.target','lab');localStorage.setItem('fac.lang','ko')")
                errs = []
                pg.on("pageerror", lambda e: errs.append(str(e)))
                for r in ("dashboard", "topology", "sessions", "policies", "nat", "ruleset"):
                    api.post("/lab/probe", {"src": "fac-lan", "proto": "tcp", "dst": "203.0.113.50", "port": 80, "timeout": 1})
                    pg.goto(f"{base}/#/{r}")
                    pg.wait_for_timeout(3500)
                    pg.screenshot(path=str(shots / f"lab-{r}.png"))
                    if r == "ruleset":
                        check("gui.ruleset_identical_chip", "동일" in pg.inner_text(".page") or "identical" in pg.inner_text(".page").lower(),
                              text=pg.inner_text(".page")[:200])
                    if r == "policies":
                        hits = pg.inner_text(".page")
                        check("gui.policy_table_shows_hits", "실시간 카운터" in hits, excerpt=hits[:200])
                check("gui.no_page_errors_with_lab_data", not errs, errors=errs)
                b.close()
        except Exception as e:  # screenshots are optional evidence; the kernel checks above are not
            check("gui.screenshots", False, error=str(e)[:300])

        # auto rollback: unconfirmed apply of an extra policy is undone by the kernel deadline
        c = api.get("/config")
        c["policies"].insert(0, {"id": 77, "name": "AUDIT-TEMP", "enabled": True, "src_zone": "LAN", "dst_zone": "WAN",
                                 "src": ["any"], "dst": ["any"], "service": ["any"], "action": "accept", "log": False, "ips": False})
        api.call("PUT", "/config", c)
        st, ap = api.post("/apply", {"target": "lab", "confirm_timeout": 5, "message": "audit rollback"})
        present = '"fac:pol:77"' in nsx("nft", "list", "table", "inet", "fac").stdout
        time.sleep(9)
        removed = '"fac:pol:77"' not in nsx("nft", "list", "table", "inet", "fac").stdout
        stt = api.get("/apply/status?target=lab")
        check("apply.auto_rollback", ap.get("ok") and present and removed and stt["pending"] is None,
              applied=present, rolled_back=removed, last_event=stt.get("last_event"))

        # emergency disable removes the table; the GUI then reports "absent" (not an error)
        api.post("/disable", {"target": "lab"})
        rs = api.get("/ruleset?target=lab")
        check("disable.table_removed", nsx("nft", "list", "table", "inet", "fac").returncode != 0 and rs["loaded"] is False and rs["error"] is None,
              ruleset=rs)
    finally:
        api.post("/lab/destroy")
        srv.terminate()
        srv.wait(timeout=10)
        left = [n for n in sh("ip", "netns", "list").stdout.split() if n.startswith(PREFIX + "-")]
        check("lab.destroyed_cleanly", not left, leftover=left)
        (out / "audit_evidence.json").write_text(json.dumps(R, indent=1, ensure_ascii=False, default=str))
    fails = [k for k, v in R.items() if v["status"] != "PASS"]
    print(f"{len(R) - len(fails)}/{len(R)} PASS", fails)
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1])))
