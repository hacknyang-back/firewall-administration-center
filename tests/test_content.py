"""Content checks for the education area (pure Python, no browser).

* Every lesson and lab in js/edu/content/*.js has Korean + English titles.
* Every lesson cites at least one official reference URL (https, official hosts),
  and every lab is backed by a reference through its related lessons.
* references.json (machine-readable export) matches the JS sources.
* Each lesson has 3 quiz questions with a valid answer index.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "frontend" / "js" / "edu" / "content"
REFS = json.loads((CONTENT / "references.json").read_text(encoding="utf-8"))
LESSONS_JS = "\n".join((CONTENT / f).read_text(encoding="utf-8") for f in ("lessons.js", "lessons-v2.js", "lessons-v3.js"))
LABS_JS = "\n".join((CONTENT / f).read_text(encoding="utf-8") for f in ("labs.js", "labs-app.js", "labs-ops.js", "labs-sec.js"))
GLOSSARY_JS = (CONTENT / "glossary.js").read_text(encoding="utf-8")

OFFICIAL_HOSTS = (
    "www.rfc-editor.org", "man7.org", "wiki.nftables.org", "www.netfilter.org", "conntrack-tools.netfilter.org",
    "docs.kernel.org", "docs.suricata.io", "www.wireguard.com", "www.tcpdump.org", "www.ntop.org", "lartc.org",
    "csrc.nist.gov", "www.iana.org", "thekelleys.org.uk",
)


def _blocks(src: str) -> dict[str, str]:
    """Split a content file into {id: source-chunk} using the `id: '...'` markers."""
    marks = [(m.start(), m.group(1)) for m in re.finditer(r"\n\s{2,4}id: '([a-z0-9-]+)'", src)]
    out = {}
    for i, (pos, ident) in enumerate(marks):
        end = marks[i + 1][0] if i + 1 < len(marks) else len(src)
        out[ident] = src[pos:end]
    return out


LESSON_BLOCKS = _blocks(LESSONS_JS)
LAB_BLOCKS = _blocks(LABS_JS)


def test_counts():
    assert len(REFS["lessons"]) >= 21
    assert len(REFS["labs"]) >= 21
    assert set(LESSON_BLOCKS) == {x["id"] for x in REFS["lessons"]}
    assert set(LAB_BLOCKS) == {x["id"] for x in REFS["labs"]}


@pytest.mark.parametrize("item", REFS["lessons"] + REFS["labs"], ids=lambda x: x["id"])
def test_bilingual_titles(item):
    assert item["title"]["ko"].strip() and item["title"]["en"].strip()
    assert re.search(r"[가-힣]", item["title"]["ko"]), "ko title should contain Hangul"
    src = (LESSON_BLOCKS.get(item["id"]) or LAB_BLOCKS[item["id"]])
    assert re.search(r"title: \{ ko: '.+?', en: '.+?' \}", src)


@pytest.mark.parametrize("lesson", REFS["lessons"], ids=lambda x: x["id"])
def test_lesson_has_reference_and_quiz(lesson):
    refs = [r for r in REFS["references"] if r.get("lessonId") == lesson["id"]]
    assert refs, "lesson needs at least one official reference"
    for r in refs:
        assert r["url"].startswith("https://")
        host = r["url"].split("/")[2]
        assert host in OFFICIAL_HOSTS, host
        assert r["url"] in LESSON_BLOCKS[lesson["id"]], "references.json out of sync with lessons.js"
    assert lesson["quiz"] == 3
    block = LESSON_BLOCKS[lesson["id"]]
    for m in re.finditer(r"options: \[(.*?)\], answer: (\d)", block):
        n_opts = m.group(1).count("{ ko:")
        assert int(m.group(2)) < n_opts


@pytest.mark.parametrize("lab", REFS["labs"], ids=lambda x: x["id"])
def test_lab_has_reference(lab):
    assert any(r.get("labId") == lab["id"] for r in REFS["references"])
    assert lab["steps"] >= 3


def test_every_url_listed_once_per_lesson():
    seen = set()
    for r in REFS["references"]:
        if "lessonId" in r:
            key = (r["lessonId"], r["url"])
            assert key not in seen
            seen.add(key)


@pytest.mark.skipif(not shutil.which("node"), reason="node not installed")
def test_references_json_is_fresh():
    out = subprocess.run(["node", "export-references.mjs"], cwd=CONTENT, capture_output=True, text=True, check=True)
    assert not out.stderr.strip(), out.stderr
    assert json.loads(out.stdout) == REFS, "run: cd frontend/js/edu/content && node export-references.mjs > references.json"


# ---------------------------------------------------------------- v0.2 schema
V2_LESSONS = {"http-vhost", "dns-deep", "tls-sni", "app-id", "threat-intel", "segmentation"}
V2_LABS = {"dns-policy", "http-vhost", "ip-vs-name", "tls-sni", "egress-c2", "dmz-least-priv", "shadow-hunt",
           "udp-state", "bulk-baseline", "find-the-rule", "broken-office"}
LIVE_KINDS = {"probe", "simulate", "compile", "services", "sessions", "routes", "counters", "capture", "ids", "fwlog",
              "http", "dns", "tls", "bulk", "sni-capture", "temp-dns-block", "temp-c2-block",
              # v0.2 phase 2: real engines (js/edu/live2.js)
              "ids-live", "ar-live", "eve-events", "dns-filter-live", "vpn-live", "qos-live", "app-live", "c2-live",
              "quarantine-live", "apply-status", "rollback-live"}
WIDGETS = {"subnet", "tcpdump", "logline", "lpm", "bucket", "hello", "sig", "cryptokey", "appid"}
LAB_NODES = {"fac-lan", "fac-wan", "fac-dmz"}


def test_v2_content_present():
    lessons = {x["id"] for x in REFS["lessons"]}
    labs = {x["id"] for x in REFS["labs"]}
    assert V2_LESSONS <= lessons
    assert V2_LABS <= labs
    assert set(REFS["tracks"]["labs"]) == {"basics", "nat", "state", "app", "trouble", "secsvc", "opsafe"}
    assert {"app", "defense"} <= set(REFS["tracks"]["lessons"])


@pytest.mark.parametrize("lab", REFS["labs"], ids=lambda x: x["id"])
def test_lab_schema(lab):
    assert lab["track"] in REFS["tracks"]["labs"]
    assert lab["objectives"] and lab["objectives"]["ko"] == lab["objectives"]["en"] >= 2
    assert lab["path"] and set(lab["path"]) <= LAB_NODES
    assert lab["lessons"], "lab must link to at least one lesson"
    block = LAB_BLOCKS[lab["id"]]
    assert re.search(r"story: \{\s*ko: ", block), "lab needs a bilingual briefing (story)"


@pytest.mark.parametrize("lesson", REFS["lessons"], ids=lambda x: x["id"])
def test_lesson_widgets_and_live_kinds(lesson):
    assert set(lesson["widgets"]) <= WIDGETS
    assert set(lesson["live"]) <= LIVE_KINDS
    assert lesson["frames"] >= 3
    if lesson["id"] in V2_LESSONS:
        assert lesson["table"], "v0.2 lessons animate a state table"
        assert lesson["live"], "v0.2 lessons need a try-it-live button"


def test_lab_safety_no_host_target():
    """Education code must never apply to the real host firewall."""
    edu = ROOT / "frontend" / "js" / "edu"
    for f in edu.rglob("*.js"):
        src = f.read_text(encoding="utf-8")
        assert not re.search(r"target:\s*['\"]host['\"]", src), f
        assert "target=host" not in src, f


def test_glossary_terms_unique_and_linked():
    ids = re.findall(r"g\('([a-z0-9-]+)'", GLOSSARY_JS)
    assert len(ids) == len(set(ids)) == REFS["glossary"]
    lessons = {x["id"] for x in REFS["lessons"]}
    for m in re.finditer(r"'([a-z0-9-]+)'\),\n", GLOSSARY_JS):
        assert m.group(1) in lessons


# ---------------------------------------------------------------- v0.2 phase 2: engine labs + lessons
SEC_JS = (CONTENT / "labs-sec.js").read_text(encoding="utf-8")
LIVE2_JS = (CONTENT.parent / "live2.js").read_text(encoding="utf-8")
ENGINES_JS = (CONTENT.parent / "engines.js").read_text(encoding="utf-8")
V3_LESSONS = {"eve", "change-mgmt"}
SEC_LABS = {"ids-detect", "active-response", "c2-callback", "dns-filter", "app-control", "vpn-road", "qos-shaping",
            "safe-rollback", "threat-report"}
ENGINE_LIVE = {"ids-live", "ar-live", "eve-events", "dns-filter-live", "vpn-live", "qos-live", "app-live", "c2-live",
               "quarantine-live", "apply-status", "rollback-live"}
# lessons that must offer at least one real-engine live button
ENGINE_LESSONS = {"ids-ips", "dns", "vpn", "qos", "app-id", "threat-intel", "segmentation", "eve", "change-mgmt"}


def test_phase2_content_present():
    lessons = {x["id"] for x in REFS["lessons"]}
    labs = {x["id"]: x for x in REFS["labs"]}
    assert V3_LESSONS <= lessons
    assert SEC_LABS <= set(labs)
    assert len(SEC_LABS) >= 8
    assert {labs[x]["track"] for x in SEC_LABS} == {"secsvc", "opsafe"}


@pytest.mark.parametrize("lab", sorted(SEC_LABS))
def test_engine_lab_shape(lab):
    """briefing, predictions, real API action, auto-verify, explanation, restore step"""
    block = LAB_BLOCKS[lab]
    assert re.search(r"story: \{\s*ko: ", block)
    assert "prepStep" in block and "cleanupStep" in block, "engine labs start from a snapshot and restore it"
    assert block.count("guess:") >= 1, "at least one predict-before-run"
    assert block.count("explain:") >= 1, "at least one explanation"
    assert "k.eng." in block or "k.http(" in block or "k.probe(" in block, "steps call the real API"
    assert "verify" in block
    ref = next(x for x in REFS["labs"] if x["id"] == lab)
    assert ref["steps"] >= 5


@pytest.mark.parametrize("lesson", sorted(ENGINE_LESSONS))
def test_engine_lessons_have_live_engine_button(lesson):
    ref = next(x for x in REFS["lessons"] if x["id"] == lesson)
    assert set(ref["live"]) & ENGINE_LIVE, f"{lesson} needs a real-engine live button"


def test_engine_live_kinds_implemented():
    declared = set(re.search(r"ENGINE_LIVE_KINDS = \[(.*?)\];", LIVE2_JS, re.S).group(1).replace("'", "").replace("\n", "").replace(" ", "").split(","))
    assert declared == ENGINE_LIVE
    for kind in ENGINE_LIVE:
        assert f"case '{kind}'" in LIVE2_JS, kind
    # every engine live kind that changes the lab runs inside withTempConfig (restore afterwards)
    assert LIVE2_JS.count("withTempConfig") >= 7


def test_engine_restore_covers_engine_state():
    """k.restore() must also undo engine state: pending confirm, road client, quarantine entries, Suricata"""
    for needle in ("/rollback", "/vpn/lab/road/disconnect", "e.unblock(", "/security/ids/stop", "/security/ids/start"):
        assert needle in ENGINES_JS, needle


def test_fac_rules_copy_matches_backend():
    rules = (ROOT / "backend" / "fac" / "content" / "suricata" / "fac-local.rules")
    if not rules.exists():
        pytest.skip("backend rules file not found")
    text = rules.read_text(encoding="utf-8")
    for sid, rule in re.findall(r"(\d{7}): '(alert .*?)',\n", ENGINES_JS):
        assert rule in text, f"SID {sid} in engines.js differs from fac-local.rules"
