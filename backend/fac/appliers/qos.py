"""QoS applier (QOS-01/02): HTB tree via tc, snapshot/restore of the qdisc tree.

Order 70: after nftables (the classification chain ``qos`` lives in the FAC table).
"""
from __future__ import annotations

from ..engine import qos
from ..engine.apply import Applier


class QosApplier(Applier):
    name = "qos"
    order = 70
    sections = ("qos", "services", "addresses")

    def validate(self, cfg, target, ns):
        return qos.validate(cfg, ns)

    def snapshot(self, target, ns, ctx):
        cand = ctx.store.candidate() if ctx.store else None
        return qos.snapshot(ctx.prev, cand.qos.interface if cand else None, ctx.data_dir, target, ns)

    def apply(self, cfg, target, ns, ctx):
        return qos.apply(cfg, ctx.data_dir, target, ns, ctx.prev)

    def restore(self, snap, target, ns, ctx):
        return qos.restore(snap, ctx.data_dir, target, ns)

    def drifted(self, cfg, target, ns, ctx):
        return qos.drifted(cfg, ctx.data_dir, target, ns)


APPLIER = QosApplier()
