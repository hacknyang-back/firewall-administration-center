"""Unit tests for engine/network.py (diff, validation, restore, parsers) - no kernel needed."""
import pytest

from fac.defaults import DEFAULT_CONFIG
from fac.engine import network
from fac.models import FacConfig


def cfg(**kw):
    return FacConfig.model_validate({**DEFAULT_CONFIG, **kw})


def state(links=None, routes=None):
    base = {
        "lo": {"name": "lo", "addresses": ["127.0.0.1/8"], "mtu": 65536, "up": True, "kind": None, "alias": None},
        "ens33": {"name": "ens33", "addresses": ["203.0.113.1/24"], "mtu": 1500, "up": True, "kind": "veth",
                  "alias": None},
        "ens34": {"name": "ens34", "addresses": ["192.168.10.1/24"], "mtu": 1500, "up": True, "kind": "veth",
                  "alias": None},
    }
    base.update(links or {})
    return {"links": base, "routes": routes or [], "main": []}


IP_ADDR_JSON = [
    {"ifindex": 1, "ifname": "lo", "flags": ["LOOPBACK", "UP"], "mtu": 65536, "operstate": "UNKNOWN",
     "addr_info": [{"family": "inet", "local": "127.0.0.1", "prefixlen": 8, "scope": "host"}]},
    {"ifindex": 5, "ifname": "ens34.10", "link": "ens34", "flags": ["BROADCAST", "UP"], "mtu": 1500,
     "operstate": "UP", "ifalias": "fac:vlan",
     "linkinfo": {"info_kind": "vlan", "info_data": {"protocol": "802.1Q", "id": 10}},
     "addr_info": [{"family": "inet", "local": "10.10.0.1", "prefixlen": 24, "scope": "global"},
                   {"family": "inet6", "local": "fe80::1", "prefixlen": 64, "scope": "link"}]},
]


def test_parse_links_and_routes():
    l = network.parse_links(IP_ADDR_JSON)
    assert l["ens34.10"]["kind"] == "vlan" and l["ens34.10"]["vlan_id"] == 10
    assert l["ens34.10"]["addresses"] == ["10.10.0.1/24"]  # link-local skipped
    assert l["ens34.10"]["alias"] == "fac:vlan" and l["ens34.10"]["up"]
    r = network.parse_routes([{"dst": "10.50.0.0/16", "gateway": "172.16.10.10", "dev": "ens35", "metric": 50,
                               "protocol": "250"}, {"dst": "default", "gateway": "203.0.113.50", "dev": "ens33"},
                              {"dst": "10.9.9.9", "dev": "ens33"}])
    assert r[0] == {"destination": "10.50.0.0/16", "gateway": "172.16.10.10", "interface": "ens35", "metric": 50}
    assert r[1]["destination"] == "0.0.0.0/0" and r[2]["destination"] == "10.9.9.9/32"


def test_diff_only_changes():
    c = cfg(interfaces=[{"name": "ens34", "addresses": ["192.168.10.1/24", "192.168.11.1/24"], "mtu": 1400}],
            routes=[{"destination": "10.50.0.0/16", "gateway": "192.168.10.254"}])
    ops = network.diff(c, state())
    cmds = [o["cmd"] for o in ops]
    assert "ip link set dev ens34 mtu 1400" in cmds
    assert "ip address add 192.168.11.1/24 dev ens34" in cmds
    assert not any("192.168.10.1/24" in x for x in cmds)  # unchanged address untouched
    assert "ip route replace 10.50.0.0/16 via 192.168.10.254 metric 100 proto 250" in cmds
    # applying again on the resulting state is a no-op
    st2 = state({"ens34": {"name": "ens34", "addresses": ["192.168.10.1/24", "192.168.11.1/24"], "mtu": 1400,
                           "up": True, "kind": "veth", "alias": None}},
                [{"destination": "10.50.0.0/16", "gateway": "192.168.10.254", "interface": "ens34", "metric": 100}])
    assert network.diff(c, st2) == []


def test_diff_removes_unlisted_addresses_and_stale_routes_and_fac_vlans():
    c = cfg(interfaces=[{"name": "ens34", "addresses": ["192.168.20.1/24"]}])
    st = state({"ens34.10": {"name": "ens34.10", "addresses": [], "mtu": 1500, "up": True, "kind": "vlan",
                             "vlan_id": 10, "parent": "ens34", "alias": "fac:vlan"}},
               [{"destination": "10.1.0.0/16", "gateway": "192.168.10.9", "interface": "ens34", "metric": 100}])
    cmds = [o["cmd"] for o in network.diff(c, st)]
    assert "ip address del 192.168.10.1/24 dev ens34" in cmds
    assert "ip address add 192.168.20.1/24 dev ens34" in cmds
    assert "ip link del dev ens34.10" in cmds
    assert "ip route del 10.1.0.0/16 metric 100 proto 250" in cmds


def test_diff_empty_address_list_means_unmanaged_and_vlan_create():
    c = cfg(interfaces=[{"name": "ens34", "mtu": 1500},
                        {"name": "v20", "vlan_parent": "ens34", "vlan_id": 20, "addresses": ["10.20.0.1/24"]}])
    cmds = [o["cmd"] for o in network.diff(c, state())]
    assert not any("address del" in x for x in cmds)
    assert cmds[:2] == ["ip link add link ens34 name v20 type vlan id 20", "ip link set dev v20 alias fac:vlan"]
    assert "ip address add 10.20.0.1/24 dev v20" in cmds


def test_validate_rules():
    c = cfg(interfaces=[{"name": "ens99", "addresses": ["10.1.1.1/24"]},
                        {"name": "ens34", "addresses": ["203.0.113.1/24"]},
                        {"name": "v5", "vlan_parent": "nope", "vlan_id": 5}],
            routes=[{"destination": "10.70.0.0/16", "gateway": "8.8.8.8"},
                    {"destination": "10.71.0.0/16", "gateway": "203.0.113.50"},
                    {"destination": "10.72.0.0/16", "gateway": "203.0.113.1"}])
    v = network.validate_against(c, state(), {"vlan": False})
    e = " | ".join(v["errors"])
    assert "interface ens99 does not exist" in e
    assert "VLAN parent nope does not exist" in e
    assert "no 802.1Q VLAN support" in e
    assert "203.0.113.1 (ens34) is already used by ens33" in e
    assert "gateway 8.8.8.8 is not on a connected subnet" in e
    assert "10.71.0.0/16" not in e
    assert "gateway 203.0.113.1 is an address of this firewall" in e


def test_validate_gateway_on_new_subnet_and_mgmt_protection():
    c = cfg(interfaces=[{"name": "ens34", "addresses": ["192.168.50.1/24"]}],
            routes=[{"destination": "10.80.0.0/16", "gateway": "192.168.50.254"}])
    v = network.validate_against(c, state(), mgmt_ips=["192.168.10.1"], confirm_timeout=60)
    assert not v["errors"]
    assert any("GUI session" in w for w in v["warnings"])
    v0 = network.validate_against(c, state(), mgmt_ips=["192.168.10.1"], confirm_timeout=0)
    assert any("no auto-rollback" in e for e in v0["errors"])
    off = cfg(interfaces=[{"name": "ens34", "enabled": False}])
    assert any("management interface down" in e
               for e in network.validate_against(off, state(), mgmt_ips=["192.168.10.1"])["errors"])


def test_restore_ops_roundtrip():
    snap = state(routes=[{"destination": "10.1.0.0/16", "gateway": "192.168.10.9", "interface": "ens34",
                          "metric": 100}])
    now = state({"ens34": {"name": "ens34", "addresses": ["192.168.10.1/24", "192.168.11.1/24"], "mtu": 1400,
                           "up": True, "kind": "veth", "alias": None},
                 "v7": {"name": "v7", "addresses": ["10.7.0.1/24"], "mtu": 1500, "up": True, "kind": "vlan",
                        "vlan_id": 7, "parent": "ens34", "alias": "fac:vlan"}})
    cmds = [o["cmd"] for o in network.restore_ops(snap, now, {"ens34", "v7"})]
    assert "ip link del dev v7" in cmds
    assert "ip link set dev ens34 mtu 1500" in cmds
    assert "ip address del 192.168.11.1/24 dev ens34" in cmds
    assert cmds[-2:] == ["ip route flush proto 250",
                         "ip route replace 10.1.0.0/16 via 192.168.10.9 dev ens34 metric 100 proto 250"]


def test_mgmt_hint():
    network.note_mgmt_ip("testserver")  # ignored
    network.note_mgmt_ip("10.0.0.5")
    assert "10.0.0.5" in network.mgmt_ips()


def test_route_model_normalises_and_checks():
    c = cfg(routes=[{"destination": "10.50.1.0/16", "interface": "ens34"}])
    assert c.routes[0].destination == "10.50.0.0/16"
    with pytest.raises(ValueError):
        cfg(routes=[{"destination": "10.0.0.0/8"}])
