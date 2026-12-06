"""Unit tests for WireGuard: model validation, dump parser, address allocation,
config generators, wg-quick parsing, key handling."""
import os
import shutil

import pytest

from fac.compiler import services
from fac.defaults import DEFAULT_CONFIG
from fac.engine import lab, vpn
from fac.models import FacConfig

K1 = "0CTjAikoO3OK/8KpWbsCYjgSpqphH9W29KUNmf+huGU="
K2 = "DJLjTyURl23I6RaqGiAC0aP4rpEd2CByKwjtJXTAAgc="


def cfg(**w):
    return FacConfig.model_validate({**DEFAULT_CONFIG, "wireguard": {"enabled": True, **w}})


def test_model_validation():
    with pytest.raises(ValueError):
        cfg(peers=[{"name": "a", "public_key": "short", "allowed_ips": ["10.99.0.2/32"]}])
    with pytest.raises(ValueError):
        cfg(peers=[{"name": "a", "public_key": K1, "allowed_ips": ["10.99.0.2/32"]},
                   {"name": "b", "public_key": K2, "allowed_ips": ["10.99.0.0/30"]}])
    with pytest.raises(ValueError):
        cfg(peers=[{"name": "a", "public_key": K1, "allowed_ips": ["10.99.0.2/32"]},
                   {"name": "b", "public_key": K1, "allowed_ips": ["10.99.0.3/32"]}])
    with pytest.raises(ValueError):
        cfg(peers=[{"name": "a", "public_key": K1, "allowed_ips": ["10.99.0.2/32"], "endpoint": "nohost"}])
    c = cfg(peers=[{"name": "a", "public_key": K1, "allowed_ips": ["10.99.0.2"]}])
    assert c.wireguard.peers[0].allowed_ips == ["10.99.0.2/32"]


def test_next_free_ip_and_peer_routes():
    c = cfg(peers=[{"name": "a", "public_key": K1, "allowed_ips": ["10.99.0.2/32", "192.168.77.0/24"]}])
    assert vpn.next_free_ip(c) == "10.99.0.3/32"
    assert vpn.peer_routes(c) == ["192.168.77.0/24"]


DUMP = (f"PRIVATEKEYSHOULDNOTLEAK=\t{K2}\t51820\toff\n"
        f"{K1}\t(none)\t203.0.113.80:45005\t10.99.0.2/32\t1000\t692\t700\toff\n"
        f"{K2}\t(none)\t(none)\t10.99.0.3/32\t0\t0\t0\t25\n")


def test_parse_dump():
    d = vpn.parse_dump(DUMP, now=1060)
    assert "PRIVATE" not in str(d)
    assert d["interface"] == {"public_key": K2, "listen_port": 51820, "fwmark": None}
    p1, p2 = d["peers"]
    assert p1["endpoint"] == "203.0.113.80:45005" and p1["handshake_age"] == 60 and p1["connected"]
    assert (p1["rx_bytes"], p1["tx_bytes"]) == (692, 700)
    assert p2["endpoint"] is None and p2["latest_handshake"] is None and not p2["connected"]
    assert p2["keepalive"] == 25


def test_server_and_client_conf():
    c = cfg(endpoint_host="vpn.example.com", client_dns="192.168.10.1",
            peers=[{"name": "road", "public_key": K1, "allowed_ips": ["10.99.0.2/32"], "keepalive": 25},
                   {"name": "off", "public_key": K2, "allowed_ips": ["10.99.0.3/32"], "enabled": False}])
    s = services.wireguard_conf(c, "SERVERPRIV")
    assert "PrivateKey = SERVERPRIV" in s and f"PublicKey = {K1}" in s and K2 not in s
    assert "Address" not in s  # wg setconf does not accept wg-quick keys (F-26)
    cl = services.wireguard_client_conf(c, "road", K2, "CLIENTPRIV", lan_networks=["192.168.10.0/24"])
    assert "Address = 10.99.0.2/32" in cl and "DNS = 192.168.10.1" in cl
    assert "Endpoint = vpn.example.com:51820" in cl
    assert "AllowedIPs = 10.99.0.0/24, 192.168.10.0/24" in cl
    no_key = services.wireguard_client_conf(c, "road", K2)
    assert "CLIENTPRIV" not in no_key and "<the private key" in no_key


def test_parse_wg_quick_strips_wg_quick_keys():
    p = lab.parse_wg_quick("[Interface]\nPrivateKey = X\nAddress = 10.99.0.2/32\nDNS = 1.1.1.1\n\n[Peer]\n"
                           f"PublicKey = {K1}\nEndpoint = 203.0.113.1:51820\nAllowedIPs = 10.99.0.0/24, 192.168.10.0/24\n")
    assert p["addresses"] == ["10.99.0.2/32"]
    assert p["allowed_ips"] == ["10.99.0.0/24", "192.168.10.0/24"]
    assert "Address" not in p["wg"] and "DNS" not in p["wg"] and "PrivateKey = X" in p["wg"]


@pytest.mark.skipif(not shutil.which("wg"), reason="wireguard-tools not installed")
def test_keys_are_private(tmp_path):
    from fac.engine import runner
    before = len(runner.history(300))
    c = cfg()
    priv, pub = vpn.server_key(c, tmp_path, "lab")
    assert len(pub) == 44 and vpn.pubkey(priv) == pub
    kp = tmp_path / "vpn" / "lab" / "wg0.key"
    assert oct(os.stat(kp).st_mode & 0o777) == "0o600"
    assert vpn.server_key(c, tmp_path, "lab") == (priv, pub)  # stable
    assert vpn.server_public_key(c, tmp_path, "lab") == pub
    hist = str(runner.history(300))
    assert priv not in hist
    assert len(runner.history(300)) == before  # genkey/pubkey are not recorded
    new = vpn.rotate_server_key(c, tmp_path, "lab")
    assert new != pub
