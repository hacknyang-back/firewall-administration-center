"""Application control, DNS-learning layer, end to end in the Practice Lab:
dnsmasq (owned by the DNS engine) loads ``fac.engine.appctl.dnsmasq_nftset_lines``;
a LAN client resolves an app domain through the firewall; dnsmasq puts the
answer into ``app_<id>_4``; the next connection to that address is rejected by
the ``app_control`` chain. No Suricata involved."""
import importlib.util
import shutil

import pytest

from conftest import needs_root
from fac.engine import appctl, ids, lab
from fac.engine.apply import ApplyManager
from fac.models import FacConfig
from fac.store import Store

pytestmark = [needs_root,
              pytest.mark.skipif(not shutil.which("dnsmasq"), reason="dnsmasq not installed"),
              pytest.mark.skipif(not appctl.dnsmasq_nftset_supported(),
                                 reason="dnsmasq built without nftset (Ubuntu package)"),
              pytest.mark.skipif(importlib.util.find_spec("fac.engine.dnsfilter") is None,
                                 reason="DNS engine (fac.engine.dnsfilter) not present")]


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    d = tmp_path_factory.mktemp("appdns")
    store = Store(d)
    am = ApplyManager(store)
    assert lab.create(d)["ok"]
    data = store.candidate().model_dump()
    data["dns_filter"].update(enabled=True, upstream=["203.0.113.50"])
    data["app_control"] = {"enabled": True,
                           "custom_apps": [{"id": "catvideo", "domains": ["streamcat.example"]}],
                           "rules": [{"app": "catvideo", "action": "block"}]}
    store.save_candidate(FacConfig.model_validate(data))
    r = am.apply(target="lab", confirm_timeout=0)
    assert r["ok"], r
    yield d
    from fac.engine import dnsfilter
    try:
        dnsfilter.stop("lab", d)
    except Exception:
        pass
    lab.destroy(d)


def test_dns_learning_fills_app_set_and_blocks(env):
    assert lab.http_probe("fac-lan", "203.0.113.62", 80)["result"]["ok"]  # unknown address: allowed
    before = ids.kernel_set_elements("fac-fw").get("app_catvideo_4", set())
    assert "203.0.113.62" not in before
    q = lab.dns_probe("fac-lan", "video.streamcat.example")  # via the firewall (192.168.10.1)
    assert q["result"]["answers"] == ["203.0.113.62"]
    assert "203.0.113.62" in ids.kernel_set_elements("fac-fw")["app_catvideo_4"]
    p = lab.http_probe("fac-lan", "203.0.113.62", 80, timeout=1.5)
    assert not p["result"]["ok"] and "fac:app:catvideo" in {h["rule"] for h in p["rule_hits"]}
    assert lab.http_probe("fac-lan", "203.0.113.60", 80)["result"]["ok"]  # other sites unaffected
