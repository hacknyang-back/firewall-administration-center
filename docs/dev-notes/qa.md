# v0.2.0 QA report — backend integration, hardening, install, performance

Scope: every backend engine added in v0.2.0 (Suricata IDS/IPS + active response, application control,
DNS filter, WireGuard, QoS, interface/route management with rollback, analytics/reports), the apply
pipeline that combines them, `install.sh` / `run.sh` / `deploy/`, and `run.sh --doctor`.

Environment: cloud container, Linux 6.18, root, no systemd as PID 1, Suricata 7.0.3, dnsmasq,
wireguard-tools + wireguard-go (no kernel module), no `nft_queue`, no `8021q`, no `sch_fq_codel`/`cake`/`flower`.
All lab runs used `FAC_LAB_PREFIX=qa` (namespaces `qa-fw`, `qa-lan`, …); nothing was applied to the host.

## 1. Test matrix

| Suite | Tests | Kind | Result |
|---|---|---|---|
| `tests/backend/test_models.py`, `test_compiler.py`, `test_parsers.py`, `test_simulator.py` | 31 | unit (v0.1 + v0.2 models) | pass |
| `tests/backend/test_ips_engine.py`, `test_appctl.py`, `test_analytics.py` | 39 | unit (security engines) | pass |
| `tests/backend/test_dns_engine.py`, `test_vpn_engine.py`, `test_qos_engine.py`, `test_network_engine.py` | 35 | unit (network engines) | pass |
| `tests/backend/test_api.py`, `test_dns_api.py` | 9 | API | pass |
| `tests/backend/test_ips_integration.py`, `test_appctl_integration.py` | 14 | integration, real Suricata/nft in the lab | pass |
| `tests/backend/test_network_integration.py`, `test_lab_integration.py` | 25 | integration, real kernel (dnsmasq, wireguard-go, tc, routes) | pass |
| `tests/backend/test_v02_integration.py` | 10 | **cross-engine** integration (all engines at once) | pass |
| `tests/backend/test_v02_hardening.py` | 33 | security regression (review findings) | pass |
| **backend total** (`FAC_LAB_PREFIX=qa python3 -m pytest tests/backend -q`) | **196** | | **196 passed** (~105 s) |
| `tests/test_content.py` + `tests/e2e/*` (Playwright GUI, edu) | ~225 | UI / e2e | 1 failure (see §7), 3 skipped (`FAC_EDU_LAB=1` lab runs) |
| Whole tree `pytest tests` | 421 | | 417 passed, 1 failed, 3 skipped (301 s) |

### Cross-engine integration (`test_v02_integration.py`, one lab, run in file order)
1. `test_validate_all_engines_ok` — candidate with policies + NAT + IDS + active response + app block
   (meowtalk) + DNS filter (categories + custom domain) + WireGuard road-warrior zone/peer + QoS (HTB class)
   + interface addresses/MTU on ens35 + static route validates with every engine `ok`.
2. `test_apply_everything_and_probe_real_effects` — apply with confirm timeout; probes: Suricata running and
   alerting, attacker blocked by active response, app traffic rejected, DNS NXDOMAIN for a blocked domain,
   WireGuard handshake + TCP through the tunnel to LAN, HTB qdisc/class present, new address and route live.
3. `test_manual_rollback_restores_every_engine` — fingerprint (nft table, links/routes, wg showconf hash,
   dnsmasq config hash, qdiscs, suricata.yaml hash) equals the pre-apply fingerprint exactly.
4. `test_reapply_confirm_and_idempotent` — re-apply + confirm; a second identical apply restarts nothing
   (same PIDs for suricata/dnsmasq/wireguard-go).
5. `test_drift_is_repaired_on_apply` — manual tampering (qdisc/route removed) is repaired by the next apply.
6. `test_auto_rollback_restores_every_engine` — every engine changed (`touch_every_engine`), not confirmed;
   the timer restores the confirmed fingerprint.
7. `test_failure_mid_apply_restores_previous_engines` — injected failure in a later engine: engines applied
   before it are restored, the result names the failing engine and its error.
8. `test_validation_error_reported_per_engine` — errors are attributed per engine, nothing is applied.
9. `test_server_restart_keeps_engines_and_status` — a new app instance (server restart) sees the same engine
   state; all status endpoints answer 200.
10. `test_unconfirmed_apply_rolled_back_after_crash` — a pending apply left by a "crash" is rolled back at start.

## 2. Verification status for every feature

Legend: **Cloud** = verified here with the real engine/kernel · **Partial** = code + unit tests, a fallback
path verified here · **VMware** = needs the VM (steps: `network-engines.md` §4.3, `security-engines.md` §5).

| Area | Feature | Status | Evidence / reason |
|---|---|---|---|
| Firewall | Zones, policies, NAT (SNAT/DNAT/masquerade), nft compile + apply + rollback | Cloud | v0.1 suites, `test_v02_integration` |
| Firewall | Confirm timer, auto rollback, crash recovery, boot restore (`FAC_RESTORE_ON_START`) | Cloud (lab) / VMware (host reboot) | `test_v02_integration` 6, 10; reboot on VM |
| IDS | Suricata AF_PACKET in the lab, generated yaml passes `suricata -T`, unix-socket status, hot rule reload | Cloud | `test_ips_integration` |
| IDS | EVE ingestion, alert DB, web-attack and C2 detection | Cloud | `test_ips_integration` |
| IPS | Active response (block src / dst sets, timeouts, never-block protection) | Cloud | `test_ips_integration`, hardening |
| IPS | Inline NFQUEUE drop (`queue num 0 bypass`) | VMware | no `nft_queue` here; fallback warning verified |
| IPS | ET Open download via suricata-update (~50k rules), RAM/load time | VMware | proxy blocks rules.emergingthreats.net (graceful failure verified) |
| IPS | `fac-suricata.service` for target host | VMware | no systemd PID 1 |
| App control | Block by address, TLS SNI, DNS-learned sets; monitor mode; nft fragment for all apps | Cloud | `test_appctl*` |
| App control | nDPI offline report (`ndpiReader`) | Cloud | `test_ndpi_offline_report` |
| App control | Real Internet apps (YouTube etc., QUIC block) | VMware | needs Internet DNS/SNI |
| DNS filter | dnsmasq in lab: categories, custom block/allow, redirect of foreign resolvers, DoT block, query stats | Cloud | `test_network_integration` |
| DNS filter | URL blocklist import (SSRF guard, size/line limits) | Cloud (local server) / VMware (real list) | hardening tests |
| DNS filter | Host mode `fac-dnsmasq.service` enabled after first successful host apply | Partial | code path `dnsfilter.start()` (restart → enable); no systemd here |
| DNS filter | Safe search CNAME pinning | Partial | generator unit-tested; needs Internet |
| WireGuard | Keys (0600), interface, syncconf, peers, road-warrior handshake + tunnel traffic, rollback | Cloud (wireguard-go) | `test_network_integration`, `test_v02_integration` |
| WireGuard | Kernel module mode, real client (phone/laptop) | VMware | module absent |
| QoS | HTB egress shaping measured, IFB download shaping, rollback | Cloud | `test_qos_*` (pfifo leaf, u32) |
| QoS | fq_codel / sfq / cake leaf, flower classifier | Partial / VMware | modules absent |
| Network | Address/MTU/route change, verify, auto rollback, unreachable gateway rejected | Cloud | `test_network_change_auto_rollback` |
| Network | VLAN create/restore | VMware | no `8021q` |
| Network | Management-address protection on a real NIC; netplan coexistence | VMware | needs VM NICs |
| Analytics | Sampler (sessions, throughput counted once, top talkers/apps), reports JSON/HTML/CSV ko/en | Cloud | `test_analytics*`, hardening |
| Analytics | 24 h retention / 7-day report on real traffic | VMware | long run |
| Install | `install.sh --with-all`, re-run idempotent, `--uninstall`, `--uninstall --purge` | Cloud (no systemd) | §5 |
| Install | systemd units start/enable, reboot persistence, modules-load | VMware | no systemd PID 1 |
| Doctor | `run.sh --doctor` ko/en/json | Cloud | §5 |

## 3. Code review findings and fixes

Round 1 (checkpoint 35bcf89, regression tests in `test_v02_hardening.py`):

| # | Finding | Fix |
|---|---|---|
| 1 | IPv6 scope ids (`fe80::1%x\nPreUp=…`) accepted in WireGuard addresses/AllowedIPs/DNS → config-file injection | strict address parsing, scope ids rejected |
| 2 | WireGuard client text fields (endpoint, DNS) could carry newlines | validated host/IP |
| 3 | Custom app names were interpolated into Suricata rules (`msg`) | name pattern validation |
| 4 | App rule `src` accepted arbitrary strings | address object / CIDR validation |
| 5 | DNS list import from URL could reach internal addresses (SSRF), unbounded size | resolves and refuses private/loopback/link-local unless allowed, size + line limits |
| 6 | `procs.stop()` could signal a recycled PID | PID identity check (start time / cmdline) |
| 7 | Supervised children became zombies until FAC exited | children tracked and reaped (`procs.track`, reap after every runner call) |
| 8 | Concurrent active-response updates (EVE poller vs API) could lose blocks | file lock + read-modify-write under lock |
| 9 | Active response could block the firewall/gateway/management addresses | protected set always excluded |
| 10 | Confirm timer could fire for an older apply or race with extend | generation + deadline check in `_auto_rollback` |
| 11 | Background engines read the running config instead of the pending one | `live_config()` prefers pending |
| 12 | Throughput double counted (forwarded traffic on in + out interfaces) | counted once on WAN |
| 13 | Two concurrent samples produced tiny-dt spikes | sampler lock + min interval |
| 14 | wireguard-go control socket collides across namespaces (`/run/wireguard` is global) | wg/wireguard-go run in a private mount namespace with a per-netns socket dir (`runner.ns_argv`) |
| 15 | nDPI captures accumulated forever | keep the newest 5 |

Round 2 (this run):

| # | Finding | Fix | Test |
|---|---|---|---|
| 16 | **tcpdump option injection**: capture filter allowed `-`, so `"-G 1 -z /bin/sh"` became tcpdump options (command execution as root) | tokens starting with `-` refused; filter passed after `--` | `test_capture_filter_cannot_inject_tcpdump_options` |
| 17 | Custom Suricata rules could use `lua:`/`luajit:` scripts, `dataset … save/load/state` (file write/read) and `filestore` | refused at validation (`RULE_FORBIDDEN_RE`) | `test_custom_rules_cannot_run_scripts_or_write_files` |
| 18 | Deprecated inline `wireguard.private_key` (v0.1) was returned by `GET /api/config`, `/api/config/running`, `/api/revisions/{n}` and mutation responses | replaced by `********`; a PUT with the marker keeps the stored key | `test_wireguard_server_key_validated_and_never_returned` |
| 19 | `wireguard.private_key`/`public_key` were not validated (newline → extra `[Peer]` in wg config) | 44-char base64 check; invalid informational `public_key` is dropped instead of failing a stored config | same |
| 20 | QoS rates unbounded (1e12 Mbit/s → tc error at apply instead of validation) | `le=400000` on all rates | `test_qos_rates_are_bounded` |
| 21 | `GET /api/*` had no `Cache-Control` (edu saw stale `/api/cli/history`) | `Cache-Control: no-store` middleware for `/api/` | `test_history_newest_started_first_and_api_not_cached` |
| 22 | `runner.history(limit)` took the last *completed* N, not the newest started | sort by start time first; additive `ts_end` | same |
| 23 | `GET /api/lab` `servers` includes extra hosts (fac-road …), edu misread "3/3" | additive `core_servers` (LAN/WAN/DMZ only) | same |
| 24 | `install.sh` wrote `FAC_RESTORE_ON_START=1   # comment` — systemd `EnvironmentFile` keeps inline comments in the value, so boot restore never ran under systemd | comment on its own line; old files repaired on re-run | install re-run |
| 25 | `install.sh --uninstall` deleted every `ifb*` device incl. the kernel's `ifb0/ifb1` | only FAC's `ifb<iface>` names | uninstall run |

Checked and found OK: every API route requires login (`test_every_api_route_requires_login`), every
mutating route requires `X-FAC-Request: 1` (`test_mutating_routes_need_csrf_header`); WireGuard private keys
are 0600 files, `wg genkey/pubkey/showconf/dump` run with `record=False` (never in CLI history, verified by a
test); domains, upstreams, list names (no traversal), interface names, route gateways, DNS/IPS/QoS interface
fields are validated; capture download path is confined to `captures/`; all subprocesses go through
`runner.run` with a timeout; EVE poller and analytics sampler are stopped on shutdown (`on_shutdown`);
`ValueError` → 400, validation → 422 consistently. Polling `/api/lab`, `/api/dashboard`,
`/api/security/status` 60× created no child processes, no zombies and no fd growth (10 fds).

## 4. Performance (cloud container, lab target)

| Measurement | Result |
|---|---|
| Baseline apply (factory defaults) | 181 ms |
| First apply with **all engines** (network, nftables, appctl, vpn, dns, ips with Suricata start, qos) | 2.6 s |
| Idempotent re-apply of all engines (no restarts) | 187–211 ms |
| Apply with confirm + manual rollback of all engines | 2.2 s |
| `/api/dashboard?target=lab` (in-process) | p50 49 ms, max 60 ms |
| `/api/analytics/live` | p50 8.5 ms |
| With **2000 conntrack entries** in `qa-fw` (uvicorn): `/api/sessions` (685 KiB) | p50 127 ms, max 192 ms |
| same: `/api/dashboard` | p50 86 ms; 8 concurrent clients × 10 requests: p50 404 ms, max 479 ms, all 200 |
| same: `/api/security/status` / `/api/analytics/top` | p50 112 ms / 2 ms |

## 5. Install verification (this container)

* `bash -n install.sh run.sh` OK.
* `sudo ./install.sh --no-service --with-all` → rc 0 in 20 s (packages already present): copied to `/opt/fac`,
  venv, `/etc/sysctl.d/90-fac.conf`, `/etc/modules-load.d/fac{,-net}.conf`, `/etc/iproute2/rt_protos.d/fac.conf`,
  self-signed TLS, `fac.env` (0600), initial admin password (0600); missing modules reported as warnings
  (8021q, wireguard, sch_htb module, fq_codel, ifb, nft_queue …); wireguard-go fallback installed;
  `security-engines.sh` ran; ET Open download failed gracefully (proxy 403).
* Re-run (`--skip-packages --no-rules`) → rc 0, `fac.env` unchanged except the repaired restore line,
  TLS key and password kept.
* `run.sh --prod` with `fac.env` (port 8313): HTTPS login 200; `/api/dashboard`, `/api/analytics/live`,
  `/api/ids/status`, `/api/security/status|capability|apps`, `/api/dns/status`, `/api/vpn/status`,
  `/api/qos/status`, `/api/net/state`, `/api/apply/status`, `/api/lab`, `/api/sessions`, `/api/system` all 200;
  unauthenticated 401; POST without `X-FAC-Request` 403. No host nft table was created.
* `run.sh --doctor --lang en`: 28 OK, 3 warnings (no inline IPS, wireguard-go, no VLAN), 0 failures, rc 0;
  `LANG=ko_KR.UTF-8` Korean report; `--json` machine readable.
* `./install.sh --uninstall` removed `/opt/fac` + system files and kept data; `--uninstall --purge` removed
  `/var/lib/fac`, `/etc/fac`, `/var/log/fac`. Runtime sysctls restored by hand (ip_forward=0, acct=0).

## 6. Known issues status

| Issue | Status |
|---|---|
| procs zombie reaping | fixed (finding 7), `test_spawned_process_reaped_no_zombie` |
| wireguard-go global socket path collision | mitigated (finding 14); host target keeps the global `/run/wireguard` so `wg show` works for the admin |
| analytics throughput double counting | fixed (finding 12) |
| `/api/lab` "extra processes" | by design (extra lab hosts); `core_servers` added |
| enable `fac-dnsmasq.service` after first successful host apply | implemented in `dnsfilter.start()` (restart OK → `systemctl enable`); VMware check |
| edu notes 1–2 (lab DNS default server, prefixed command string) | already fixed in `lab.dns_probe` / `runner.labns` |

## 7. Remaining risks

* **E2E**: `tests/e2e/test_gui_engines.py::test_qos_live_classes_caps_plan_and_lab_test` times out waiting
  for the bandwidth-test output (`[data-mbps], .bw-out …`, 40 s) — the QoS page is being reworked by the UI
  agent at the time of the run; backend QoS tests and `/api/lab/bulk` pass. Not fixed here (frontend).
* Inline IPS, kernel WireGuard, VLAN, fq_codel/cake/flower, systemd units and reboot persistence are verified
  only by code/unit tests here and must be run through the VMware checklists.
* Active response is reactive (first offending packet passes); inline IPS is VMware-only.
* `custom_rules` still accept any other Suricata keyword; a rule that loads but is very expensive (pcre on all
  traffic) can degrade throughput — admin-only feature.
* The sampler/`/api/sessions` cost grows linearly with conntrack size (127 ms at 2000); 10k+ sessions should
  be measured on the VM (V-SEC-09).
* `wireguard.private_key` (v0.1 inline key) still lives in the config store (redacted on the API); removing it
  from the config moves the server to the 0600 key file.
