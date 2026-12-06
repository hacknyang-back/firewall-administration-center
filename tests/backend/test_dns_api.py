"""REST API of the network engines (no kernel changes; read-only probes only)."""
import shutil

import pytest
from fastapi.testclient import TestClient

from fac.app import create_app

H = {"X-FAC-Request": "1"}


@pytest.fixture
def client(data_dir, monkeypatch):
    monkeypatch.setattr("fac.app.AUTH_DISABLED", True)
    return TestClient(create_app(data_dir))


def test_dns_categories_check_and_lists(client):
    cats = client.get("/api/dns/categories").json()
    assert any(c["id"] == "ads" for c in cats)
    assert "ads.tracker.example" in client.get("/api/dns/categories/ads").json()["domains"]
    assert client.get("/api/dns/categories/nope").status_code == 404
    cfg = client.get("/api/config").json()
    cfg["dns_filter"].update(enabled=True, categories=["ads"])
    assert client.put("/api/config", json=cfg, headers=H).status_code == 200
    r = client.post("/api/dns/check", json={"name": "x.ads.tracker.example"}, headers=H).json()
    assert r["blocked"] and r["category"] == "ads"
    imp = client.post("/api/dns/lists", json={"name": "school", "category": "games",
                                              "content": "0.0.0.0 game.example\n"}, headers=H).json()
    assert imp["ok"] and imp["count"] == 1
    assert client.get("/api/config").json()["dns_filter"]["lists"] == ["school"]
    assert client.post("/api/dns/check", json={"name": "game.example"}, headers=H).json()["category"] == "games"
    assert client.get("/api/dns/lists").json()[0]["name"] == "school"
    bad = client.post("/api/dns/lists", json={"name": "x", "path": "/etc/shadow"}, headers=H)
    assert bad.status_code == 400
    assert client.delete("/api/dns/lists/school", headers=H).json()["ok"]
    assert client.get("/api/config").json()["dns_filter"]["lists"] == []
    prev = client.get("/api/dns/preview?target=lab").json()
    assert "server=203.0.113.50" in prev["conf"] and prev["blocked_entries"] > 5
    s = client.get("/api/dns/stats?target=lab").json()
    assert s["queries"] == 0 and s["recent"] == []


def test_qos_plan_and_capabilities(client):
    cfg = client.get("/api/config").json()
    cfg["qos"] = {"enabled": True, "interface": "ens33", "bandwidth_mbit": 50,
                  "classes": [{"name": "Web", "rate_mbit": 20, "match_service": ["HTTPS"]}]}
    client.put("/api/config", json=cfg, headers=H)
    p = client.get("/api/qos/plan?caps=ideal").json()
    assert p["leaf"] == "fq_codel" and p["classes"] == [{"name": "Web", "classid": "1:a"}]
    assert client.get("/api/qos/stats?target=lab").json()["active"] is False


def test_network_plan_host_readonly(client):
    r = client.post("/api/net/plan", json={"target": "host"}, headers=H).json()
    assert "ops" in r and r["changes"] == 0  # factory config manages no interfaces
    assert "links" in client.get("/api/net/state?target=host").json()


@pytest.mark.skipif(not shutil.which("wg"), reason="wireguard-tools not installed")
def test_vpn_peer_lifecycle(client):
    assert client.post("/api/vpn/zone", headers=H).json()["zone"] == "VPN"
    r = client.post("/api/vpn/peers", json={"name": "alice"}, headers=H).json()
    assert r["private_key_included"] and "PrivateKey = " in r["client_config"]
    assert r["peer"]["allowed_ips"] == ["10.99.0.2/32"]
    assert "Endpoint = 203.0.113.1:51820" in r["client_config"]
    r2 = client.post("/api/vpn/peers", json={"name": "bob"}, headers=H).json()
    assert r2["peer"]["allowed_ips"] == ["10.99.0.3/32"]
    assert client.post("/api/vpn/peers", json={"name": "bob"}, headers=H).status_code == 400
    conf = client.get("/api/vpn/peers/alice/config").text
    assert "<the private key" in conf  # never stored, never re-sent
    pub = client.get("/api/vpn/pubkey?target=lab").json()["public_key"]
    assert pub in conf
    st = client.get("/api/vpn/status?target=lab").json()
    assert st["in_zone"] == "VPN" and len(st["peers"]) == 2 and "PrivateKey" not in str(st)
    u = client.put("/api/vpn/peers/bob", json={"enabled": False, "keepalive": 25}, headers=H).json()
    assert u["peer"]["enabled"] is False and u["peer"]["keepalive"] == 25
    assert client.delete("/api/vpn/peers/bob", headers=H).json()["ok"]
    assert client.delete("/api/vpn/peers/bob", headers=H).status_code == 404
    full = client.get("/api/config").json()
    assert "private_key" not in str([p for p in full["wireguard"]["peers"]])
