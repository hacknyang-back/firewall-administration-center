"""DNS filter applier (SEC-05/06): renders the dnsmasq configuration, checks it
with ``dnsmasq --test``, (re)starts the FAC resolver and restores the previous
files/process state on rollback. Order 60: after nftables (redirect rules)."""
from __future__ import annotations

from ..engine import dnsfilter
from ..engine.apply import Applier


class DnsApplier(Applier):
    name = "dns"
    order = 60
    sections = ("dns_filter", "zones", "app_control")

    def validate(self, cfg, target, ns):
        return dnsfilter.validate(cfg, target)

    def snapshot(self, target, ns, ctx):
        dnsfilter.set_data_dir(ctx.data_dir)
        return dnsfilter.snapshot(target, ctx.data_dir)

    def apply(self, cfg, target, ns, ctx):
        return dnsfilter.apply(cfg, target, ctx.data_dir)

    def restore(self, snap, target, ns, ctx):
        return dnsfilter.restore(snap, target, ctx.data_dir)

    def drifted(self, cfg, target, ns, ctx):
        # resolver died / Lab re-created, or an imported list changed on disk
        if dnsfilter.needed(cfg) != dnsfilter.running(target, ctx.data_dir):
            return True
        return dnsfilter.needed(cfg) and dnsfilter.lists_changed(cfg, target, ctx.data_dir)


APPLIER = DnsApplier()
