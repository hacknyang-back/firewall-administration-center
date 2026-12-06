"""nftables fragment providers, discovered automatically by ``compiler.nft``.

Each module defines ``def fragment(cfg: FacConfig) -> dict`` returning any of:

    sets          list[str]  full set/map definitions, e.g. 'set fac_block4 { type ipv4_addr; flags timeout; }'
    chains        list[str]  full extra chains (body text incl. "chain x { ... }")
    input_pre     list[str]  rules at the very top of the input chain (before ct state)
    input         list[str]  rules before the input default drop
    forward_pre   list[str]  rules at the very top of forward (before established accept)
    forward_post  list[str]  rules after all policies, before the default verdict
    prerouting    list[str]  nat prerouting rules evaluated before DNAT policies
    postrouting   list[str]  nat postrouting rules evaluated before SNAT policies
    warnings      list[str]

Every rule must carry a ``comment "fac:<module>:<id>"`` so counters map back.
Providers are called in module-name order. Keep them pure (no I/O).
"""
