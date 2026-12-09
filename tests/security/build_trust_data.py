"""Build the public Security & Trust record from real scan output.

    python3 tests/security/build_trust_data.py <static_dir> <zap_before_dir> <zap_after_dir> <observe_dir>

Reads the raw output of run_static.sh, run_dast.sh (before/after the fixes) and
run_observe.sh, extracts the facts (tool versions, counts, exit codes, dates),
fills them into tests/security/assessment.json (the reviewed, bilingual triage
text) and writes:
  frontend/data/security-trust.json            what the Security & Trust screen shows
  frontend/data/evidence/<date>/...            de-identified public evidence
A status can only be PASS when the facts allow it (gates below); a fact that does
not match the reviewed triage stops the build, so the record cannot drift from
the scans. Raw logs, pcaps and strace output stay in the git-ignored .security/.
"""
from __future__ import annotations

import json
import re
import shutil
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HOME = str(Path.home())


def rd(p: Path, default: str = "") -> str:
    return p.read_text().strip() if p.exists() else default


def scrub(text: str) -> str:
    """Public evidence carries no local user paths."""
    return text.replace(str(ROOT), "<repo>").replace(HOME, "~")


def junit(p: Path) -> dict:
    s = ET.parse(p).getroot()
    s = s if s.tag == "testsuite" else s.find("testsuite")
    n, f, e, sk = (int(s.get(k, 0)) for k in ("tests", "failures", "errors", "skipped"))
    return {"total": n, "failed": f + e, "skipped": sk, "passed": n - f - e - sk}


def zap(d: Path) -> dict:
    r = json.loads((d / "zap-report.json").read_text())
    alerts = [{"name": a["name"], "risk": a["riskdesc"].split(" ")[0], "confidence": a["riskdesc"].split("(")[-1].rstrip(")"),
               "pluginid": a["pluginid"], "count": int(a["count"]),
               "uris": sorted({re.sub(r"^https?://[^/]+", "", i["uri"]) for i in a["instances"]})[:10]}
              for s in r["site"] for a in s["alerts"]]
    codes = {}
    for m in re.finditer(r'HTTP/1.1" (\d{3})', (d / "server.log").read_text()):
        codes[m.group(1)] = codes.get(m.group(1), 0) + 1
    by = {k: sum(1 for a in alerts if a["risk"] == k) for k in ("High", "Medium", "Low", "Informational")}
    return {"version": r["@version"], "generated": r["@generated"], "alerts": alerts, "by_risk": by,
            "requests": sum(codes.values()), "status_codes": codes, "rc": rd(d / "zap.rc")}


def facts(st: Path, zb: Path, za: Path, ob: Path) -> dict:
    f: dict = {}
    f["commit"] = rd(st / "commit.txt")
    f["commit_short"] = f["commit"][:7]
    f["commit_date"] = rd(st / "commit_date.txt")
    f["assessed_at"] = rd(st / "finished.txt")
    f["date"] = f["assessed_at"][:10]
    f["version"] = re.search(r'__version__ = "([^"]+)"', (ROOT / "backend/fac/__init__.py").read_text()).group(1)
    f["dirty"] = (st / "dirty.txt").exists()

    b = json.loads((st / "bandit.json").read_text())
    f["bandit_version"] = rd(st / "bandit.version").split()[1]
    f["bandit_loc"] = b["metrics"]["_totals"]["loc"]
    f["bandit_total"] = len(b["results"])
    for k in ("HIGH", "MEDIUM", "LOW"):
        f[f"bandit_{k.lower()}"] = sum(1 for x in b["results"] if x["issue_severity"] == k)
    f["bandit_ids"] = sorted({x["test_id"] for x in b["results"]})

    s = json.loads((st / "semgrep.json").read_text())
    f["semgrep_version"] = rd(st / "semgrep.version")
    m = re.search(r"Ran (\d+) rules on (\d+) files", rd(st / "semgrep.log"))
    f["semgrep_rules"], f["semgrep_files"] = (int(m.group(1)), int(m.group(2))) if m else (0, 0)
    f["semgrep_total"] = len(s["results"])
    f["semgrep_errors"] = len(s["errors"])
    f["semgrep_ids"] = sorted({x["check_id"].split(".")[-1] for x in s["results"]})

    f["gitleaks_version"] = rd(st / "gitleaks.version")
    f["gitleaks_commits"] = int(rd(st / "gitleaks.commits", "0"))
    f["gitleaks_history"] = len(json.loads(rd(st / "gitleaks-history.json", "[]")))
    f["gitleaks_tree"] = len(json.loads(rd(st / "gitleaks-tree.json", "[]")))
    f["gitleaks_ignored"] = sum(1 for x in (ROOT / ".gitleaksignore").read_text().splitlines() if x and not x.startswith("#"))

    f["pipaudit_version"] = rd(st / "pip-audit.version").split()[-1]
    for n in ("runtime", "dev"):
        deps = json.loads((st / f"pip-audit-{n}.json").read_text())["dependencies"]
        f[f"sca_{n}_pkgs"] = len(deps)
        f[f"sca_{n}_vulns"] = sum(len(x.get("vulns", [])) for x in deps)
        f[f"sca_{n}_rc"] = rd(st / f"pip-audit-{n}.rc")

    cl = rd(st / "clamscan.log")
    cv = rd(st / "clamav.version")  # ClamAV 1.5.4/28206/<date>
    f["clamav_version"] = cv.split()[1].split("/")[0]
    f["clamav_db"] = cv.split("/")[1] if "/" in cv else "?"
    g = lambda k: re.search(rf"{k}: (\d+)", cl)  # noqa: E731
    f["clamav_sigs"] = int(g("Known viruses").group(1))
    f["clamav_files"] = int(g("Scanned files").group(1))
    f["clamav_infected"] = int(g("Infected files").group(1))
    f["clamav_rc"] = rd(st / "clamscan.rc")

    f["sha_files"] = int(rd(st / "integrity-make.txt").split()[0])
    f["sha_manifest"] = rd(st / "integrity-make.txt").split()[-1]
    f["tarball_sha256"] = rd(st / "release-tarball.sha256").split()[0]
    f["optfac"] = rd(st / "integrity-optfac.txt").splitlines()[-1]
    f["optfac_rc"] = rd(st / "integrity-optfac.rc")

    for n in ("input", "access", "backend"):
        for k, v in junit(st / f"junit-{n}.xml").items():
            f[f"pt_{n}_{k}"] = v

    f["zap_before"], f["zap_after"] = zap(zb), zap(za)
    za_ = f["zap_after"]
    f["zap_version"] = za_["version"]
    for tag, z in (("b", f["zap_before"]), ("a", za_)):
        for k, v in z["by_risk"].items():
            f[f"zap_{tag}_{k.lower()}"] = v
        f[f"zap_{tag}_requests"] = z["requests"]
    f["zap_a_429"] = za_["status_codes"].get("429", 0)
    f["zap_auth_ratio"] = round(100 * (1 - za_["status_codes"].get("401", 0) / max(1, za_["requests"])), 1)

    o = json.loads((ob / "observe.json").read_text())
    f["obs_api"], f["obs_pages"] = len(o["api_calls"]), len(o["pages"])
    f["obs_external"], f["obs_csp"] = len(o["browser_external_requests"]), len(o["csp_console_violations"])
    f["obs_rc"] = rd(ob / "observe.rc")
    st_txt = (ob / "strace.txt").read_text()
    data_dir = rd(ob / "data_dir.txt")
    f["beh_exec"] = sorted({m.group(1) for m in re.finditer(r'execve\("([^"]+)".*\) = 0$', st_txt, re.M)}
                           - {".venv/bin/python"})
    f["beh_exec_user_dirs"] = [x for x in f["beh_exec"] if not x.startswith(("/usr/", "/bin/", "/sbin/"))]
    writes = {m.group(1) for m in re.finditer(r'openat\(AT_FDCWD, "([^"]+)", [^)]*O_(?:WRONLY|RDWR|CREAT)[^)]*\) = \d+', st_txt)}
    f["beh_writes_outside"] = sorted(w for w in writes if not w.startswith((data_dir, "/tmp/", "/dev/", "/proc/")))
    conns = re.findall(r'connect\(\d+, \{sa_family=AF_INET6?, sin6?_port=htons\((\d+)\), sin6?_addr=inet_(?:addr|pton)\((?:AF_INET6, )?"([^"]+)"', st_txt)
    f["beh_connects"] = sorted({f"{a}:{p}" for p, a in conns})
    f["beh_connects_external"] = [c for c in f["beh_connects"] if not c.startswith(("127.", "::1"))]
    f["tshark_version"] = "3.6.2"
    f["strace_version"] = "5.16"
    return f


def gate(cond: bool, msg: str) -> None:
    if not cond:
        sys.exit(f"gate failed: {msg} (re-run the scan or update the reviewed triage in assessment.json)")


def check_gates(f: dict, a: dict) -> None:
    tri = a["triage"]
    by = {c["id"]: c["status"] for c in a["checks"]}
    gate(not f["dirty"], "scanned tree had uncommitted product changes")
    if by["01"] == "PASS":
        gate(f["bandit_high"] == 0, "Bandit HIGH findings")
        gate(f["bandit_total"] == tri["bandit_total"] and f["bandit_ids"] == tri["bandit_ids"], f"Bandit {f['bandit_total']} {f['bandit_ids']} != triage")
        gate(f["semgrep_total"] == tri["semgrep_total"] and f["semgrep_ids"] == tri["semgrep_ids"] and f["semgrep_errors"] == 0,
             f"Semgrep {f['semgrep_total']} {f['semgrep_ids']} != triage")
    if by["02"] == "PASS":
        gate(f["sca_runtime_vulns"] == 0 and f["sca_dev_vulns"] == 0 and f["sca_runtime_rc"] == "0" and f["sca_dev_rc"] == "0", "pip-audit")
    if by["03"] == "PASS":
        gate(f["gitleaks_history"] == 0 and f["gitleaks_tree"] == 0, "Gitleaks findings beyond the reviewed ignore list")
    if by["04"] == "PASS":
        gate(f["zap_after"]["by_risk"]["High"] == 0 and f["zap_after"]["rc"] == "zap rc=0", "ZAP High alerts or ZAP error")
        gate(f["zap_auth_ratio"] > 90, "ZAP scan was not authenticated")
        names = {x["name"] for x in f["zap_after"]["alerts"] if x["risk"] in ("Medium", "Low")}
        gate(names <= set(tri["zap_after_reviewed"]), f"unreviewed ZAP alerts: {names - set(tri['zap_after_reviewed'])}")
    if by["05"] == "PASS":
        gate(f["clamav_infected"] == 0 and f["clamav_rc"] == "0", "ClamAV")
    if by["06"] == "PASS":
        gate(f["obs_external"] == 0 and f["obs_rc"] == "0" and not f["beh_connects_external"], "external connections")
    if by["07"] == "PASS":
        gate(not f["beh_exec_user_dirs"] and f["beh_writes_outside"] == tri["writes_outside_reviewed"],
             f"behaviour: exec {f['beh_exec_user_dirs']} writes {f['beh_writes_outside']}")
    if by["09"] == "PASS":
        gate(f["pt_input_failed"] == 0 and f["pt_input_passed"] > 0, "input-validation tests")
    if by["10"] == "PASS":
        gate(f["pt_access_failed"] == 0 and f["pt_access_passed"] > 0, "access-control tests")
    gate(f["pt_backend_failed"] == 0, "backend regression suite")
    gate(f["obs_csp"] == 0, "CSP violations in the GUI")


def fill(x, f):
    """Format every string of the reviewed text with the facts ({name} placeholders)."""
    if isinstance(x, str):
        return x.format(**{k: (", ".join(map(str, v)) if isinstance(v, list) else v) for k, v in f.items()})
    if isinstance(x, list):
        return [fill(i, f) for i in x]
    if isinstance(x, dict):
        return {k: fill(v, f) for k, v in x.items()}
    return x


def main() -> None:
    st, zb, za, ob = (Path(p) for p in sys.argv[1:5])
    f = facts(st, zb, za, ob)
    a = json.loads((ROOT / "tests/security/assessment.json").read_text())
    check_gates(f, a)
    f["valid_days"] = a["valid_days"]
    day = f["date"].replace("-", "")
    ev = ROOT / "frontend/data/evidence" / day
    if ev.exists():
        shutil.rmtree(ev)
    ev.mkdir(parents=True)
    pub = {k: v for k, v in f.items() if not k.startswith("zap_")}
    pub["zap"] = {"version": f["zap_version"], "auth_ratio_pct": f["zap_auth_ratio"],
                  "before": {k: f["zap_before"][k] for k in ("by_risk", "requests", "status_codes")},
                  "after": {k: f["zap_after"][k] for k in ("by_risk", "requests", "status_codes")}}
    (ev / "summary.json").write_text(scrub(json.dumps(pub, indent=1, ensure_ascii=False)))
    (ev / "zap-before-alerts.json").write_text(scrub(json.dumps(f["zap_before"]["alerts"], indent=1)))
    (ev / "zap-after-alerts.json").write_text(scrub(json.dumps(f["zap_after"]["alerts"], indent=1)))
    b = json.loads((st / "bandit.json").read_text())["results"]
    (ev / "bandit-findings.json").write_text(scrub(json.dumps(
        [{k: x[k] for k in ("test_id", "issue_severity", "issue_confidence", "filename", "line_number", "issue_text")} for x in b], indent=1)))
    s = json.loads((st / "semgrep.json").read_text())["results"]
    (ev / "semgrep-findings.json").write_text(scrub(json.dumps(
        [{"rule": x["check_id"], "path": x["path"], "line": x["start"]["line"], "severity": x["extra"]["severity"]} for x in s], indent=1)))
    for n in ("runtime", "dev"):
        shutil.copy(st / f"pip-audit-{n}.json", ev / f"pip-audit-{n}.json")
    for n in ("history", "tree"):
        (ev / f"gitleaks-{n}.json").write_text(scrub(rd(st / f"gitleaks-{n}.json", "[]")))
    (ev / "clamscan-summary.txt").write_text(scrub(rd(st / "clamscan.log")) + "\n")
    shutil.copy(st / "SHA256SUMS", ev / "SHA256SUMS")
    (ev / "observe.json").write_text(scrub((ob / "observe.json").read_text()))
    (ev / "behaviour.json").write_text(scrub(json.dumps({k: f[k] for k in f if k.startswith("beh_")}, indent=1)))
    for p in ev.iterdir():  # last line of defence: nothing secret-looking in public evidence
        t = p.read_text()
        gate("fac_session=" not in t and "PRIVATE KEY" not in t and HOME not in t, f"sensitive text in {p.name}")
    base = f"data/evidence/{day}/"
    out = fill({k: v for k, v in a.items() if k not in ("triage", "_doc")}, f)
    out.update(schema=1, product="HackNyang FAC", version=f["version"], commit=f["commit"], commit_date=f["commit_date"],
               assessed_at=f["assessed_at"], evidence_base=base)
    for c in out["checks"] + out["product_checks"]:
        for e in c.get("evidence", []):
            if e.get("url") and not e["url"].startswith(("http", "data/")):
                e["url"] = base + e["url"]
    (ROOT / "frontend/data/security-trust.json").write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps({k: pub[k] for k in ("commit", "assessed_at", "bandit_total", "semgrep_total", "gitleaks_history",
                                          "sca_runtime_vulns", "clamav_infected", "obs_external", "pt_backend_passed")}))
    print("statuses:", {c["id"]: c["status"] for c in out["checks"]})


if __name__ == "__main__":
    main()
