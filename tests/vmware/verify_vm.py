"""VMware-only checks (V20 kernel WireGuard, V21 QoS fq_codel/flower, V22 VLAN +
auto-rollback, V24 10k sessions) against the Practice Lab (target ``lab``).
Never touches the host target. Run as root:

    sudo PYTHONPATH=backend .venv/bin/python tests/vmware/verify_vm.py OUT.json
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from fastapi.testclient import TestClient

from fac.compiler import services as svc
from fac.engine import lab, network, qos, runner, vpn
from fac.engine.apply import ApplyManager
from fac.models import FacConfig
from fac.store import Store

FW = runner.labns("fac-fw")
res: dict = {}


def edit(store, fn):
    c = store.candidate().model_dump()
    fn(c)
    store.save_candidate(FacConfig.model_validate(c))


def sh(argv, ns=None):
    return runner.run(argv, ns=ns, record=False, timeout=60)


def main(out: Path) -> int:
    d = Path(tempfile.mkdtemp(prefix="fac-vm-"))
    store = Store(d)
    am = ApplyManager(store)
    assert lab.create(d)["ok"]
    try:
        # V20: WireGuard engine mode on this kernel (road-warrior tunnel itself is covered by test_network_integration)
        res["V20"] = {"mode": vpn.mode(), "module": sh(["modinfo", "-F", "version", "wireguard"]).stdout.strip() or "in-tree"}

        # V21: QoS leaf qdisc / classifier picked on this kernel + iperf3 through the shaped path
        def allow_iperf(c):
            c["services"].append({"name": "IPERF", "protocol": "tcp", "ports": ["5201"], "description": ""})
            c["policies"][0]["service"].append("IPERF")
        edit(store, allow_iperf)
        edit(store, lambda c: c.update(qos={"enabled": True, "interface": "ens33", "bandwidth_mbit": 100,
                                            "classes": [{"name": "Bulk", "rate_mbit": 5, "ceil_mbit": 10,
                                                         "match_address": ["203.0.113.50/32"]}]}))
        plan = svc.tc_plan(store.candidate(), qos.caps())
        r = am.apply(target="lab", confirm_timeout=0)
        v21 = {"apply_ok": r["ok"], "leaf": plan["leaf"], "classifier": plan["classifier"],
               "qdisc": sh(["tc", "qdisc", "show", "dev", "ens33"], ns=FW).stdout.strip().splitlines()[:4]}
        wan = runner.labns("fac-wan")
        srv = subprocess.Popen(["ip", "netns", "exec", wan, "iperf3", "-s", "-1", "-p", "5201"],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1)
        ip = sh(["iperf3", "-c", "203.0.113.50", "-p", "5201", "-t", "5", "-J"], ns=runner.labns("fac-lan"))
        try:
            srv.wait(timeout=20)
        except subprocess.TimeoutExpired:
            srv.kill()
        try:
            v21["iperf3_mbps"] = round(json.loads(ip.stdout)["end"]["sum_received"]["bits_per_second"] / 1e6, 2)
        except (ValueError, KeyError) as e:
            v21["iperf3_error"] = (ip.stderr or str(e))[:300]
        v21["class_stats"] = [l for l in sh(["tc", "-s", "class", "show", "dev", "ens33"], ns=FW).stdout.splitlines()
                              if l.startswith("class htb")][:4]
        res["V21"] = v21
        edit(store, lambda c: c.update(qos={"enabled": False}))
        am.apply(target="lab", confirm_timeout=0)

        # V22: VLAN sub-interface on ens34, verify, then auto-rollback when not confirmed
        edit(store, lambda c: c.update(interfaces=[{"name": "ens34.100", "vlan_parent": "ens34", "vlan_id": 100,
                                                    "addresses": ["10.100.0.1/24"]}]))
        r = am.apply(target="lab", confirm_timeout=3)
        link = sh(["ip", "-d", "-br", "link", "show", "ens34.100"], ns=FW).stdout.strip()
        detail = sh(["ip", "-d", "link", "show", "ens34.100"], ns=FW).stdout
        time.sleep(5)
        gone = not sh(["ip", "link", "show", "ens34.100"], ns=FW).ok
        res["V22"] = {"apply_ok": r["ok"], "state": r.get("state"), "link": link, "vlan_100": "vlan protocol 802.1Q id 100" in detail,
                      "rolled_back": am.last_event.get("type"), "removed_after_rollback": gone}
        edit(store, lambda c: c.update(interfaces=[]))

        # V24: 10k conntrack entries in fac-fw, then time the session/dashboard API
        am.apply(target="lab", confirm_timeout=0)
        t0 = time.time()
        script = "".join(f"-I -s 192.168.10.{10 + i // 60000} -d 203.0.113.60 -p tcp --sport {1024 + i % 60000} "
                         f"--dport 80 --state ESTABLISHED -t 600 -u ASSURED\n" for i in range(10000))
        # conntrack has no batch mode: insert in chunks via a small shell loop inside the namespace
        Path(d / "ct.txt").write_text(script)
        subprocess.run(["ip", "netns", "exec", FW, "sh", "-c",
                        f"while read -r l; do conntrack $l >/dev/null 2>&1; done < {d / 'ct.txt'}"], check=False)
        n = int(sh(["conntrack", "-C"], ns=FW).stdout.strip() or 0)
        import os
        os.environ["FAC_DATA_DIR"], os.environ["FAC_AUTH"] = str(d), "off"
        from fac.app import create_app
        c = TestClient(create_app())
        times = {}
        for path in ("/api/dashboard?target=lab", "/api/sessions?target=lab", "/api/sessions?target=lab&limit=200"):
            ts = []
            for _ in range(5):
                t1 = time.time()
                rr = c.get(path)
                ts.append(time.time() - t1)
            ts.sort()
            times[path] = {"status": rr.status_code, "p50_ms": round(ts[2] * 1000), "max_ms": round(ts[-1] * 1000),
                           "bytes": len(rr.content)}
        res["V24"] = {"conntrack_entries": n, "insert_sec": round(time.time() - t0, 1), "api": times}
        sh(["conntrack", "-F"], ns=FW)
    finally:
        lab.destroy(d)
    out.write_text(json.dumps(res, indent=1, ensure_ascii=False))
    print(json.dumps(res, indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1])))
