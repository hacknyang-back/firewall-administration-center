"""Security Assurance regression tests (docs/SECURITY_ASSURANCE_REPORT.md, SA-*).

Access control over every API operation, browser security headers, login
throttling, no default password, username timing, Swagger UI opt-in, root
command lookup, and input-validation payloads at the API boundary.
"""
import json
import os
import re
import stat

import pytest
from fastapi.testclient import TestClient

import fac.app as appmod
import fac.auth as authmod
from fac.app import create_app
from fac.engine import runner

H = {"X-FAC-Request": "1"}
PUBLIC = {("post", "/api/login"), ("post", "/api/logout"), ("get", "/api/session")}


@pytest.fixture
def client(data_dir, monkeypatch):
    monkeypatch.setattr("fac.app.AUTH_DISABLED", False)
    return TestClient(create_app(data_dir))


def login(c, pw="hacknyang"):
    return c.post("/api/login", json={"username": "admin", "password": pw})


def operations(c):
    for path, ops in c.get("/api/openapi.json").json()["paths"].items():
        for m in ops:
            yield m, path, re.sub(r"\{[^}]+\}", "x", path)


def test_every_api_operation_requires_login(client):
    """SA-AC1: enumerated from the OpenAPI schema, so a new router cannot slip through."""
    ops = list(operations(client))
    assert len(ops) > 100
    open_ops = [(m, p) for m, p, url in ops if client.request(m.upper(), url, json={}).status_code != 401]
    assert set(open_ops) <= PUBLIC, open_ops


def test_every_mutating_operation_requires_csrf_header(client):
    """SA-AC2: a logged-in browser tricked into a cross-site POST lacks X-FAC-Request."""
    assert login(client).status_code == 200
    bad = [(m, p) for m, p, url in operations(client)
           if m != "get" and (m, p) not in PUBLIC and client.request(m.upper(), url, json={}).status_code != 403]
    assert bad == []


@pytest.mark.parametrize("path", ["/", "/index.html", "/api/session", "/api/openapi.json"])
def test_security_headers(client, path):
    """SA-01 (SEC-A1): CSP with self-only scripts, no framing by other sites, nosniff."""
    r = client.get(path)
    csp = r.headers["content-security-policy"]
    assert "script-src 'self'" in csp and "'unsafe-eval'" not in csp
    assert "frame-ancestors 'self'" in csp and "object-src 'none'" in csp
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "SAMEORIGIN"
    assert r.headers["referrer-policy"] == "no-referrer"


def test_gui_pages_have_no_inline_script():
    """script-src 'self' blocks inline scripts: the shipped pages must not need them."""
    fe = appmod.FRONTEND
    for page in ("index.html", "edu-dev.html"):
        html = (fe / page).read_text()
        assert not re.search(r"<script(?![^>]*\bsrc=)[^>]*>", html), page
        assert not re.search(r"\son[a-z]+=", html), page


def test_login_throttled_per_client(client):
    """SA-02 (SEC-A2): 10 failures in 5 minutes -> 429 with Retry-After, even for the right password."""
    for _ in range(authmod.LOGIN_MAX_FAILS):
        assert login(client, "wrong-password").status_code == 401
    r = login(client)
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0
    assert any(x["detail"] == "throttled" and not x["ok"] for x in client.app.state.store.audit_tail())


def test_throttle_window_expires(tmp_path, monkeypatch):
    a = authmod.Auth(tmp_path)
    now = [1000.0]
    monkeypatch.setattr(authmod.time, "time", lambda: now[0])
    for _ in range(authmod.LOGIN_MAX_FAILS):
        a.note_fail("10.0.0.1")
    assert a.throttled("10.0.0.1") > 0 and a.throttled("10.0.0.2") == 0
    now[0] += authmod.LOGIN_WINDOW_SEC + 1
    assert a.throttled("10.0.0.1") == 0


def test_successful_login_clears_failures(client):
    for _ in range(authmod.LOGIN_MAX_FAILS - 1):
        login(client, "wrong-password")
    assert login(client).status_code == 200
    assert login(client, "wrong-password").status_code == 401  # counter restarted, not 429


def test_no_default_admin_password(tmp_path, monkeypatch):
    """SA-04: without FAC_ADMIN_PASSWORD the first password is random and stored 0600."""
    monkeypatch.delenv("FAC_ADMIN_PASSWORD", raising=False)
    a = authmod.Auth(tmp_path)
    f = tmp_path / authmod.INITIAL_PW_FILE
    pw = f.read_text().strip()
    assert stat.S_IMODE(f.stat().st_mode) == 0o600 and len(pw) >= 16
    assert a.login("admin", "hacknyang") is None
    assert a.login("admin", pw)


def test_unknown_user_costs_one_scrypt(tmp_path, monkeypatch):
    """SA-03 (SEC-A3): unknown and known users take the same hashing path."""
    a = authmod.Auth(tmp_path)
    calls = []
    real = authmod._hash
    monkeypatch.setattr(authmod, "_hash", lambda p, s: calls.append(1) or real(p, s))
    assert a.login("nobody", "x") is None
    assert a.login("admin", "wrong") is None
    assert len(calls) == 2


def test_swagger_ui_is_opt_in(data_dir, monkeypatch):
    """SA-05: Swagger UI/ReDoc load CDN scripts into the FAC origin; off unless FAC_API_DOCS=1."""
    monkeypatch.delenv("FAC_API_DOCS", raising=False)
    c = TestClient(create_app(data_dir))
    assert c.get("/api/docs").status_code == 404 and c.get("/redoc").status_code == 404
    assert c.get("/api/openapi.json").status_code == 200
    monkeypatch.setenv("FAC_API_DOCS", "1")
    assert TestClient(create_app(data_dir)).get("/api/docs").status_code == 200


def test_root_command_lookup_ignores_user_path(monkeypatch):
    """SA-06: as root, PATH is reset to root-owned system directories."""
    monkeypatch.setenv("PATH", "/home/someone/.local/bin:/usr/bin")
    monkeypatch.setattr(runner.os, "geteuid", lambda: 0)
    runner.harden_path()
    assert os.environ["PATH"] == runner.SAFE_PATH


@pytest.mark.parametrize("name", ["a;rm -rf /", "$(id)", "../../etc", "a b", "`x`", "a\nb"])
def test_object_names_with_shell_or_path_payloads_rejected(client, name):
    """SA-IV1: names reach nft comments/sets: anything outside NAME_RE is refused at the API."""
    assert login(client).status_code == 200
    cfg = client.get("/api/config").json()
    cfg["addresses"].append({"name": name, "type": "host", "value": ["192.0.2.1"]})
    r = client.put("/api/config", json=cfg, headers=H)
    assert r.status_code in (400, 422), r.text
    assert name not in json.dumps(client.get("/api/config").json())


@pytest.mark.parametrize("name", ["..", "..%2F..%2Fusers.json", "%2e%2e", "users.json", "x" * 5000])
def test_capture_download_cannot_leave_capture_dir(client, data_dir, name):
    """SA-IV2: /api/captures/{name} serves only files inside data/captures; an over-long
    name is a 404, not a 500 (SA-12, found by the ZAP rescan)."""
    assert login(client).status_code == 200
    (data_dir / "captures").mkdir(parents=True, exist_ok=True)
    r = client.get(f"/api/captures/{name}")
    assert r.status_code == 404
    assert b"salt" not in r.content


def test_lab_pid_file_read_tolerates_concurrent_destroy(tmp_path):
    """SA-13 (ZAP rescan): a status read racing a Lab destroy answered 500 (FileNotFoundError)."""
    from fac.engine import lab
    assert lab._read_pids(tmp_path) == {}
    lab._pidfile(tmp_path).write_text("{")  # half-written
    assert lab._read_pids(tmp_path) == {}
    lab._pidfile(tmp_path).write_text('{"fac-lan": 1}')
    assert lab._read_pids(tmp_path) == {"fac-lan": 1}
