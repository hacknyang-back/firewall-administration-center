"""Smoke test for the education area (Easy Center + Learning Center).

Starts the real backend on a free port (temp FAC_DATA_DIR, FAC_AUTH=off), opens
every lab and lesson page in both languages through the dev harness and the real
shell, and checks: no console errors, content rendered, diagram stepping, quiz
feedback, glossary search.

Set FAC_EDU_LAB=1 (root + iproute2 + nftables required) to additionally run
lab 1 "first-ping" end to end through the UI against the real practice network.
That builds the fac-* network namespaces (shared by every FAC server on the box).

Run: pytest -q tests/e2e/test_edu_smoke.py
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
CONTENT = ROOT / "frontend" / "js" / "edu" / "content" / "references.json"
CHROME = next((p for p in (os.environ.get("FAC_CHROME"), "/usr/bin/google-chrome", shutil.which("google-chrome"),
                            shutil.which("chromium"), shutil.which("chromium-browser")) if p and os.path.exists(p)), None)
sync_api = pytest.importorskip("playwright.sync_api")
if not CHROME:
    pytest.skip("Chrome/Chromium not available", allow_module_level=True)

CATALOG = json.loads(CONTENT.read_text(encoding="utf-8"))
LESSON_IDS = [x["id"] for x in CATALOG["lessons"]]
LAB_IDS = [x["id"] for x in CATALOG["labs"]]


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def server():
    port = _free_port()
    data = tempfile.mkdtemp(prefix="fac-edu-test-")
    env = dict(os.environ, FAC_DATA_DIR=data, FAC_AUTH="off")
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
    try:  # test_lab_first_ping_end_to_end builds the Lab through the UI: do not leave its namespaces behind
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


def _page(browser, lang="ko", theme="light"):
    ctx = browser.new_context(viewport={"width": 1360, "height": 900})
    ctx.add_init_script(f"localStorage.setItem('fac.lang','{lang}');localStorage.setItem('fac.theme','{theme}');")
    pg = ctx.new_page()
    errors: list[str] = []
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    return ctx, pg, errors


@pytest.mark.parametrize("lang", ["ko", "en"])
def test_harness_pages_render_without_errors(server, browser, lang):
    ctx, pg, errors = _page(browser, lang)
    pg.goto(f"{server}/edu-dev.html?lang={lang}#/easy")
    pg.wait_for_selector(".edu-port")
    assert pg.locator(".edu-port").count() == len(LAB_IDS)
    assert pg.locator(".edu-panel").count() == len(CATALOG["tracks"]["labs"])
    assert "null" not in pg.locator(".edu").first.inner_text().split()
    for lab in LAB_IDS:
        pg.goto(f"{server}/edu-dev.html?lang={lang}#/easy/{lab}")
        pg.wait_for_selector(".edu-step")
        assert pg.locator(".edu-visor h1").inner_text().strip()
        assert pg.locator(".edu-topo").count() == 1
    pg.goto(f"{server}/edu-dev.html?lang={lang}#/learn")
    pg.wait_for_selector(".edu-lesson-list li")
    assert pg.locator(".edu-lesson-list li").count() == len(LESSON_IDS)
    for lesson in LESSON_IDS:
        pg.goto(f"{server}/edu-dev.html?lang={lang}#/learn/{lesson}")
        pg.wait_for_selector(".edu-lesson-head h1")
        assert pg.locator(".edu-quiz-q").count() == 3
        assert pg.locator(".edu-refs a").count() >= 1
        if pg.locator(".edu-dg").count():
            first = pg.locator(".edu-dg-cap").inner_text()
            pg.locator(".edu-dg-btn").nth(3).click()  # next
            assert pg.locator(".edu-dg-cap").inner_text() != first
    assert not errors, errors
    ctx.close()


def test_quiz_and_glossary(server, browser):
    ctx, pg, errors = _page(browser, "en")
    pg.goto(f"{server}/edu-dev.html?lang=en#/learn/nat")
    pg.wait_for_selector(".edu-quiz-opt")
    pg.locator(".edu-quiz-q").first.locator(".edu-quiz-opt").first.click()
    assert pg.locator(".edu-quiz-fb.is-ok").count() == 1
    pg.goto(f"{server}/edu-dev.html?lang=en#/learn/glossary")
    pg.wait_for_selector(".edu-gloss dt")
    total = pg.locator(".edu-gloss dt").count()
    assert total >= 40
    pg.fill(".edu-input.is-search", "conntrack")
    assert 0 < pg.locator(".edu-gloss dt").count() < total
    pg.fill(".edu-input.is-search", "zzzzqqq")
    assert pg.locator(".edu-gloss dt").count() == 0
    assert not errors, errors
    ctx.close()


def test_subnet_calculator(server, browser):
    ctx, pg, errors = _page(browser, "en")
    pg.goto(f"{server}/edu-dev.html?lang=en#/learn/subnet")
    pg.wait_for_selector(".edu-subnet-out")
    pg.fill(".edu-widget .edu-input", "192.168.10.77/25")
    txt = pg.locator(".edu-subnet-out").inner_text()
    assert "192.168.10.0/25" in txt and "126" in txt
    assert not errors, errors
    ctx.close()


def test_mission_map_and_sandbox_render(server, browser):
    ctx, pg, errors = _page(browser, "en", "dark")
    pg.goto(f"{server}/edu-dev.html?lang=en#/easy")
    pg.wait_for_selector(".edu-port")
    # hovering / focusing a port updates the detail panel
    pg.locator(".edu-port").nth(4).focus()
    title = pg.locator(".edu-portinfo").inner_text()
    pg.locator(".edu-port").nth(14).focus()
    assert pg.locator(".edu-portinfo").inner_text() != title
    assert pg.locator(".edu-badges .edu-badge").count() >= 5
    pg.goto(f"{server}/edu-dev.html?lang=en#/easy/sandbox")
    pg.wait_for_selector(".edu-sb-form")
    assert pg.locator(".edu-sb-form [role=radiogroup]").count() >= 2
    # tool segmented control is keyboard operable (roving tabindex + arrows)
    tool = pg.locator(".edu-sb-form [role=radiogroup]").nth(1)
    tool.locator("[aria-checked=true]").focus()
    before = tool.locator("[aria-checked=true]").inner_text()
    pg.keyboard.press("ArrowRight")
    assert tool.locator("[aria-checked=true]").inner_text() != before
    assert pg.locator(".edu-topo").count() == 1
    assert not errors, errors
    ctx.close()


def test_prediction_gate_keyboard(server, browser):
    ctx, pg, errors = _page(browser, "en")
    pg.goto(f"{server}/edu-dev.html?lang=en#/easy/dns-policy")
    pg.wait_for_selector(".edu-step")
    step = pg.locator(".edu-step").filter(has=pg.locator(".edu-guess")).first
    run = step.locator(".edu-step-actions button.is-primary").first
    assert run.is_disabled(), "run stays locked until a prediction is made"
    step.locator(".edu-guess button").first.focus()
    pg.keyboard.press("ArrowRight")
    assert step.locator(".edu-guess [aria-checked=true]").count() == 1
    assert run.is_enabled()
    assert not errors, errors
    ctx.close()


def test_v2_widgets(server, browser):
    ctx, pg, errors = _page(browser, "en")
    # longest-prefix-match game
    pg.goto(f"{server}/edu-dev.html?lang=en#/learn/routing")
    pg.wait_for_selector(".edu-lpm-row")
    pg.locator(".edu-lpm-row").first.click()
    assert pg.locator(".edu-lpm-row.is-best").count() == 1
    # ClientHello builder: the SNI shows up as ASCII; ECH hides it
    pg.goto(f"{server}/edu-dev.html?lang=en#/learn/tls-sni")
    pg.wait_for_selector(".edu-widget .edu-hex")
    pg.fill(".edu-widget .edu-field input", "secret.example")
    assert "".join(pg.locator(".edu-widget .edu-hex-ascii .is-sni").all_inner_texts()) == "secret.example"
    pg.locator(".edu-widget .edu-check input").check()
    assert pg.locator(".edu-widget .edu-hex .is-ech").count() > 0
    # diagram state table changes while stepping
    pg.goto(f"{server}/edu-dev.html?lang=en#/learn/conntrack")
    pg.wait_for_selector(".edu-dg-table")
    t0 = pg.locator(".edu-dg-table").inner_text()
    for _ in range(3):
        pg.locator(".edu-dg-btn").nth(3).click()
    assert pg.locator(".edu-dg-table").inner_text() != t0
    pg.locator(".edu-dg-wrap").focus()
    pg.keyboard.press("Home")
    assert pg.locator(".edu-dg-count").inner_text().startswith("1")
    # IDS vs IPS
    pg.goto(f"{server}/edu-dev.html?lang=en#/learn/ids-ips")
    pg.wait_for_selector(".edu-sig-out")
    assert pg.locator(".edu-sig-hits li").count() >= 1
    pg.locator(".edu-seg-btn", has_text="IPS").click()
    assert pg.locator(".edu-sig-hits .is-deny").count() >= 1
    # token bucket + cryptokey + app id render
    for lesson, sel in (("qos", ".edu-tb-col"), ("vpn", ".edu-ck-res"), ("app-id", ".edu-appid-out table")):
        pg.goto(f"{server}/edu-dev.html?lang=en#/learn/{lesson}")
        pg.wait_for_selector(sel)
    assert not errors, errors
    ctx.close()


@pytest.mark.parametrize("route,lang,theme", [("#/easy/sandbox", "en", "dark"), ("#/learn/dns-deep", "ko", "light"), ("#/easy", "ko", "light"), ("#/learn/netfilter", "en", "dark"),
                                              ("#/easy/port-forward", "en", "light"), ("#/learn/glossary", "ko", "dark")])
def test_real_shell_routes(server, browser, route, lang, theme):
    if not (ROOT / "frontend" / "index.html").exists():
        pytest.skip("admin shell not present")
    ctx, pg, errors = _page(browser, lang, theme)
    pg.goto(f"{server}/{route}")
    pg.wait_for_selector(".edu", timeout=10000)
    assert pg.locator(".edu h1").first.inner_text().strip()
    assert not errors, errors
    ctx.close()


@pytest.mark.skipif(os.environ.get("FAC_EDU_LAB") != "1" or os.geteuid() != 0, reason="set FAC_EDU_LAB=1 and run as root")
def test_lab_first_ping_end_to_end(server, browser):
    ctx, pg, errors = _page(browser, "en")
    pg.goto(f"{server}/edu-dev.html?lang=en#/easy/first-ping")
    pg.wait_for_selector(".edu-step")
    steps = pg.locator(".edu-step")
    for i in range(steps.count()):
        st = steps.nth(i)
        if st.locator(".edu-guess button").count():
            st.locator(".edu-guess button").first.click()
        st.locator(".edu-step-actions button").first.click()
        st.locator(".edu-verdict:not([hidden]), .edu-error").first.wait_for(timeout=60000)
        assert st.locator(".edu-verdict.is-ok").count() == 1, st.inner_text()
    assert pg.locator(".edu-finale:not([hidden])").count() == 1
    assert not errors, errors
    ctx.close()
