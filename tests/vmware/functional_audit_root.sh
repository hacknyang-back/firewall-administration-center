#!/usr/bin/env bash
# Root part of the functional audit (docs/verification/). Practice Lab only: every
# step uses its own FAC_LAB_PREFIX (never the default "fac" of the installed service),
# the host target is never applied.
# Host state (nft ruleset hash, routes, addresses, forwarding, netns) is recorded
# before and after and compared at the end.
#
#   sudo bash tests/vmware/functional_audit_root.sh [OUT_DIR]     (~25-40 min)
set -uo pipefail
[ "$(id -u)" -eq 0 ] || { echo "run with sudo" >&2; exit 2; }
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-$ROOT/docs/verification/evidence/root-$(date +%Y%m%d-%H%M)}"
PY="$ROOT/.venv/bin/python"; [ -x "$PY" ] || PY=python3
mkdir -p "$OUT"
export PYTHONPATH="$ROOT/backend" PYTHONDONTWRITEBYTECODE=1
cd "$ROOT"

host_state() {  # read-only snapshot of everything FAC must not change on the host
  {
    echo "nft_ruleset_sha256 $(nft list ruleset 2>&1 | sha256sum | cut -c1-16)"
    echo "nft_tables:"; nft list tables 2>&1
    echo "ip_forward $(cat /proc/sys/net/ipv4/ip_forward)"
    # host-wide; the Lab sets nf_log_all_netns=1 (install.sh already does in /etc/sysctl.d/90-fac.conf)
    echo "nf_log_all_netns $(cat /proc/sys/net/netfilter/nf_log_all_netns 2>&1)"
    echo "nf_conntrack_acct $(cat /proc/sys/net/netfilter/nf_conntrack_acct 2>&1)"
    echo "routes:"; ip route show table main
    echo "addresses:"; ip -br addr
    echo "netns:"; ip netns list
  }
}
step() { echo; echo "=== $1 ($(date +%T))"; }

# leftovers of an interrupted run would make the before/after host comparison meaningless;
# they are only reported here, never deleted automatically
left=$(ip netns list | awk '{print $1}' | grep -E '^(fa|fs|fv|fe|edu|edu2|ge|gv)-' || true)
if [ -n "$left" ]; then
  echo "audit Lab namespaces from an earlier run exist:" $left >&2
  echo "remove them with (per prefix P):" >&2
  echo "  sudo env FAC_LAB_PREFIX=P PYTHONPATH=backend $PY -c \"from pathlib import Path; from fac.engine import lab; print(lab.destroy(Path('/tmp/fac-cleanup')))\"" >&2
  exit 3
fi

step "environment"
{ uname -a; nft --version; suricata -V 2>&1 | head -1; dnsmasq --version | head -1; wg --version; tc -V;
  systemctl is-active fac.service; "$PY" --version; } > "$OUT/environment.txt" 2>&1
host_state > "$OUT/host_before.txt"
"$PY" -m fac.doctor --json > "$OUT/doctor.json" 2>&1

step "backend tests as root (kernel + Practice Lab integration)"
FAC_LAB_PREFIX=fa "$PY" -m pytest tests/backend tests/test_content.py -p no:cacheprovider -q -rs \
  --junitxml="$OUT/backend-junit.xml" > "$OUT/backend.txt" 2>&1; echo "rc=$?" >> "$OUT/backend.txt"
tail -5 "$OUT/backend.txt"

step "GUI e2e as root (real lab data, engines) + education labs"
FAC_LAB_PREFIX=fs FAC_EDU_LAB=1 FAC_SHOTS="$OUT/shots-gui-engines" FAC_EDU_SHOTS="$OUT/shots-edu" "$PY" -m pytest tests/e2e -p no:cacheprovider -q -rs \
  --junitxml="$OUT/e2e-junit.xml" > "$OUT/e2e.txt" 2>&1; echo "rc=$?" >> "$OUT/e2e.txt"
tail -5 "$OUT/e2e.txt"

step "VMware checks (WireGuard mode, QoS + iperf3, VLAN auto-rollback, 10k sessions)"
FAC_LAB_PREFIX=fv "$PY" tests/vmware/verify_vm.py "$OUT/verify_vm.json" > "$OUT/verify_vm.txt" 2>&1; echo "rc=$?" >> "$OUT/verify_vm.txt"
tail -3 "$OUT/verify_vm.txt"

step "GUI/API vs kernel evidence"
"$PY" tests/vmware/audit_evidence.py "$OUT" > "$OUT/audit_evidence.txt" 2>&1; echo "rc=$?" >> "$OUT/audit_evidence.txt"
tail -3 "$OUT/audit_evidence.txt"

step "host state after"
host_state > "$OUT/host_after.txt"
# netns from a test that failed mid-way would show up here; FAC's own lab names are prefixed
if diff -u "$OUT/host_before.txt" "$OUT/host_after.txt" > "$OUT/host_diff.txt"; then
  echo "host state unchanged" | tee -a "$OUT/host_diff.txt"
else
  echo "HOST STATE CHANGED - see host_diff.txt"; cat "$OUT/host_diff.txt"
fi

[ -n "${SUDO_USER:-}" ] && chown -R "$SUDO_USER:" "$OUT"
echo; echo "evidence: $OUT"
