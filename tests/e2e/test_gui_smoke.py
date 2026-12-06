"""Smoke test for the HackNyang FAC web GUI (Playwright + headless Chrome).

Starts the real FastAPI backend on a free port with a throw-away data dir and
FAC_AUTH=off, visits every route, and checks: no JS console errors, a page heading
exists, the language/theme toggles work, and an address object can be created via UI.
Nothing is applied to the host firewall. Skips when Chrome or Playwright is missing.

Run: pytest -q tests/e2e/test_gui_smoke.py
"""
from __future__ import annotations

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

ROUTES = [
    "dashboard", "interfaces", "zones", "routes", "topology", "lab", "policies", "addresses", "services", "nat",
    "sessions", "traffic", "fwlog", "audit", "reports", "threats", "ids", "appctrl", "dns", "vpn", "qos", "simulator", "capture", "cli",
    "ruleset", "configuration", "engines", "admin", "about", "easy", "learn",
]
# The education area (js/edu, css/edu.css) ships separately; a missing file there is not a GUI error.
IGNORED = ("/css/edu.css", "/js/edu/")


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def server():
    port = _free_port()
    data = tempfile.mkdtemp(prefix="fac-gui-test-")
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
                pytest.fail("backend exited during startup")
            time.sleep(0.1)
    else:
        proc.kill()
        pytest.fail("backend did not start")
    yield base
    proc.terminate()
    try:
        proc.wait(5)
    except subprocess.TimeoutExpired:
        proc.kill()
    shutil.rmtree(data, ignore_errors=True)


@pytest.fixture(scope="module")
def browser():
    with sync_api.sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        yield b
        b.close()


@pytest.fixture()
def page(browser, server):
    ctx = browser.new_context(viewport={"width": 1366, "height": 860})
    # Host target, Korean default; never apply anything in this test.
    ctx.add_init_script("localStorage.setItem('fac.target','host');")
    pg = ctx.new_page()
    pg.errors = []

    def on_console(msg):
        if msg.type == "error" and not any(x in (msg.location or {}).get("url", "") + msg.text for x in IGNORED):
            pg.errors.append(f"console: {msg.text} @ {(msg.location or {}).get('url')}")

    pg.on("console", on_console)
    pg.on("pageerror", lambda e: pg.errors.append(f"pageerror: {e}"))
    pg.base = server
    yield pg
    ctx.close()


def test_every_route_renders_without_errors(page):
    for r in ROUTES:
        page.goto(f"{page.base}/#/{r}")
        page.wait_for_selector(f".page[data-page='{r}']", timeout=10000)
        # page heading (h1 for console pages; edu pages may use their own heading or the fallback state)
        page.wait_for_selector(".page h1, .page h2, .page .empty h3", timeout=10000)
        page.wait_for_timeout(300)
        assert not page.locator(".page .empty.error").count() or r in ("easy", "learn"), f"error state on {r}"
    assert page.errors == [], "\n".join(page.errors)


def test_language_and_theme_toggle(page):
    page.goto(f"{page.base}/#/dashboard")
    page.wait_for_selector(".page h1")
    assert page.locator("html").get_attribute("lang") == "ko"
    assert page.locator(".page h1").inner_text() == "대시보드"
    page.click(".topbar [data-lang='en']")
    page.wait_for_function("document.querySelector('.page h1') && document.querySelector('.page h1').innerText === 'Dashboard'")
    assert page.locator("html").get_attribute("lang") == "en"
    before = page.locator("html").get_attribute("data-theme")
    page.click("#theme-toggle")
    after = page.locator("html").get_attribute("data-theme")
    assert before != after and after in ("light", "dark")
    page.reload()
    page.wait_for_selector(".page h1")
    assert page.locator("html").get_attribute("data-theme") == after  # persisted
    assert page.locator(".page h1").inner_text() == "Dashboard"
    assert page.errors == [], "\n".join(page.errors)


def test_create_address_object_via_ui(page):
    page.goto(f"{page.base}/#/addresses")
    page.wait_for_selector("[data-testid='add-addresses']")
    page.click("[data-testid='add-addresses']")
    drawer = page.locator(".drawer")
    drawer.wait_for()
    drawer.locator("input[name='name']").fill("TEST_HOST")
    drawer.locator("label:has(input[value='host'])").click()
    drawer.locator("textarea[name='value']").fill("10.9.8.7")
    drawer.locator("input[name='description']").fill("created by smoke test")
    drawer.locator("[data-testid='drawer-save']").click()
    page.wait_for_selector(".drawer", state="detached")
    row = page.locator(".tbl tbody tr", has_text="TEST_HOST")
    row.wait_for()
    assert "10.9.8.7" in row.inner_text()
    # the top-bar visor now reports uncommitted changes
    page.wait_for_selector(".visor.dirty", timeout=8000)
    assert page.errors == [], "\n".join(page.errors)
