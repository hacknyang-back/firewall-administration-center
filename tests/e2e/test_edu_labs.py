"""End-to-end Easy Center labs against the REAL Practice Lab (opt-in).

Runs labs through the browser exactly like a learner: pick a prediction when a
step asks for one, press the step's action button and require that the step's
automatic verification passes. Finally the lab must show its finale and the
candidate config must be restored (no lab leftovers).

    sudo FAC_EDU_LAB=1 FAC_LAB_PREFIX=edu python3 -m pytest -q tests/e2e/test_edu_labs.py

Needs root, iproute2, nftables, conntrack (and tcpdump for tls-sni). The lab
namespaces are prefixed with FAC_LAB_PREFIX so this does not disturb another
FAC server's lab.
"""
from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
CHROME = next((p for p in (os.environ.get("FAC_CHROME"), "/usr/bin/google-chrome", shutil.which("google-chrome"),
                            shutil.which("chromium"), shutil.which("chromium-browser")) if p and os.path.exists(p)), None)
sync_api = pytest.importorskip("playwright.sync_api")
if not CHROME:
    pytest.skip("Chrome/Chromium not available", allow_module_level=True)
if os.environ.get("FAC_EDU_LAB") != "1" or os.geteuid() != 0:
    pytest.skip("set FAC_EDU_LAB=1 and run as root", allow_module_level=True)

# 5 core + all new labs that only need the firewall core + lab tools
LABS = [
    "first-ping", "default-deny", "policy-order", "masquerade", "port-forward",
    "dns-policy", "http-vhost", "ip-vs-name", "tls-sni", "egress-c2",
    "dmz-least-priv", "shadow-hunt", "udp-state", "bulk-baseline", "find-the-rule", "broken-office",
]


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def server():
    port = _free_port()
    data = tempfile.mkdtemp(prefix="fac-edu-labs-")
    env = dict(os.environ, FAC_DATA_DIR=data, FAC_AUTH="off", FAC_LAB_PREFIX=os.environ.get("FAC_LAB_PREFIX", "edu"))
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "--factory", "fac.app:create_app", "--host", "127.0.0.1",
                             "--port", str(port)], cwd=BACKEND, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}"
    for _ in range(100):
        try:
            urllib.request.urlopen(base + "/api/me", timeout=1)
            break
        except Exception:
            if proc.poll() is not None:
                pytest.fail("backend did not start")
            time.sleep(0.1)
    yield base
    try:
        req = urllib.request.Request(base + "/api/lab/destroy", method="POST", data=b"{}",
                                     headers={"X-FAC-Request": "1", "Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=20)
    except Exception:
        pass
    proc.terminate()
    proc.wait(10)
    shutil.rmtree(data, ignore_errors=True)


@pytest.fixture(scope="module")
def browser():
    with sync_api.sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        yield b
        b.close()


def _get(base, path):
    return json.loads(urllib.request.urlopen(base + "/api" + path, timeout=10).read())


def _special(lab, i, st, pg):
    """learner actions for interactive steps"""
    if lab == "broken-office" and st.locator(".edu-diag").count():
        btns = st.locator(".edu-diag .edu-live-btns button")
        for j in range(btns.count()):
            btns.nth(j).click()
            pg.wait_for_function("(b) => !b.disabled", arg=btns.nth(j).element_handle(), timeout=30000)
    if lab == "broken-office" and st.locator(".edu-fixes").count():
        boxes = st.locator(".edu-fixes input")
        boxes.nth(0).check()  # add DNS back to policy 10
        boxes.nth(1).check()  # delete policy 11


@pytest.mark.parametrize("lab", LABS)
def test_lab_end_to_end(server, browser, lab):
    ctx = browser.new_context(viewport={"width": 1360, "height": 900})
    ctx.add_init_script("localStorage.setItem('fac.lang','en');")
    pg = ctx.new_page()
    errors: list[str] = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.goto(f"{server}/edu-dev.html?lang=en#/easy/{lab}")
    pg.wait_for_selector(".edu-step")
    steps = pg.locator(".edu-step")
    for i in range(steps.count()):
        st = steps.nth(i)
        _special(lab, i, st, pg)
        if st.locator(".edu-guess button").count():
            st.locator(".edu-guess button").first.click()
        st.locator(".edu-step-actions button").first.click()
        st.locator(".edu-verdict:not([hidden]), .edu-error").first.wait_for(timeout=90000)
        if st.locator(".edu-verdict.is-ok").count() == 0 and st.locator(".edu-step-actions button").count() > 1:
            # a step without an action button: its first button is "Verify"
            pass
        assert st.locator(".edu-verdict.is-ok").count() == 1, f"{lab} step {i + 1}: {st.inner_text()[:1500]}"
    pg.wait_for_selector(".edu-finale:not([hidden])", timeout=10000)
    # auto-restore: no snapshot left and no lab leftovers in the candidate config
    pg.wait_for_function("() => !Object.keys(localStorage).some((k) => k.startsWith('fac.edu.snap.'))", timeout=30000)
    cfg = _get(server, "/config")
    left = [p["id"] for p in cfg["policies"] if p.get("comment") == "edu lab"]
    left += [n["id"] for n in cfg["nat"] if n.get("comment") == "edu lab"]
    assert not left, f"leftovers after {lab}: {left}"
    assert not errors, errors
    ctx.close()
