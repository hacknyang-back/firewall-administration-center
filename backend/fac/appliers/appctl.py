"""Application control applier (order 55).

The enforcement itself is compiled into the nftables table (fragment
``compiler/fragments/appctl.py``, loaded by the nftables applier) and into
Suricata rules (``ips`` applier). This applier validates the app rules
against the catalogue/config and reports which enforcement layers are live
in the target, so the operator sees *why* a block may be partial.
"""
from __future__ import annotations

from ..engine import appctl
from ..engine.apply import Applier


class AppControlApplier(Applier):
    name = "appctl"
    order = 55
    sections = ("app_control",)

    def validate(self, cfg, target, ns):
        ac = cfg.app_control
        errors: list[str] = []
        warnings: list[str] = []
        if not ac.enabled:
            return {"errors": errors, "warnings": warnings}
        idx = appctl.app_index(cfg)
        errors += [f"catalogue: {e}" for e in appctl.validate_catalog(list(idx.values()))]
        zones = {z.name for z in cfg.zones} | {"any"}
        addrs = {a.name for a in cfg.addresses} | {"any"}
        for r in ac.rules:
            if r.app not in idx:
                errors.append(f"rule for unknown application {r.app!r}")
            if r.src_zone not in zones:
                errors.append(f"app {r.app}: unknown zone {r.src_zone}")
            for s in r.src:
                if s not in addrs:
                    try:
                        import ipaddress
                        ipaddress.ip_network(s, strict=False)
                    except ValueError:
                        errors.append(f"app {r.app}: unknown address {s}")
        ids_on = cfg.ips.enabled
        for a in appctl.controlled_apps(cfg):
            layers = []
            if a["ips"]:
                layers.append("ip")
            if a.get("port_exclusive"):
                layers.append("port")
            if a["domains"]:
                layers.append("dns-learning" if ac.dns_learning and appctl.dnsmasq_nftset_supported() else "")
                if ids_on:
                    layers.append("sni/http/dns detection")
            layers = [x for x in layers if x]
            if not layers or (layers == ["dns-learning"] and not ids_on):
                warnings.append(f"app {a['id']}: only DNS learning applies (needs FAC dnsmasq with nftset); "
                                "enable IDS/IPS for TLS SNI / HTTP host detection")
        if ac.dns_learning and appctl.controlled_apps(cfg) and not appctl.dnsmasq_nftset_supported():
            warnings.append("dnsmasq was built without nftset: DNS learning is off (IP/port/SNI layers still apply)")
        if any(appctl.controlled_apps(cfg)) and not ids_on:
            warnings.append("IDS/IPS is off: application control uses address/port/DNS layers only (no SNI visibility)")
        return {"errors": errors, "warnings": warnings}

    def apply(self, cfg, target, ns, ctx):
        apps = appctl.controlled_apps(cfg) if cfg.app_control.enabled else []
        cmds = [f"# app control: {len(apps)} application(s) controlled; nft sets/chains loaded by the nftables step"]
        if apps and cfg.ips.enabled:
            cmds.append(f"# {len(appctl.suricata_rules(cfg))} Suricata app rules (fac-app.rules)")
        lines = appctl.dnsmasq_nftset_lines(cfg)
        if lines:
            cmds.append(f"# {len(lines)} dnsmasq nftset line(s) provided to the DNS engine")
        return {"ok": True, "error": None, "commands": cmds}


APPLIER = AppControlApplier()
