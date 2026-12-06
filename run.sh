#!/usr/bin/env bash
# Run HackNyang FAC.
#   ./run.sh --dev     http://127.0.0.1:8080, data in ./data, login disabled (development)
#   ./run.sh           http (or https if FAC_TLS_CERT/KEY set) on 0.0.0.0:${FAC_PORT:-8443}
#   ./run.sh --prod    same as default; used by fac.service
#   ./run.sh --test    run the automated test suite
#   ./run.sh --doctor  self-check: binaries, kernel features per engine, ports, permissions,
#                      systemd (ko/en report; --lang ko|en, --json, --data DIR)
# Engine features (nftables, conntrack, Practice Lab) require root.
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(pwd)"
PY=python3
[ -x "$ROOT/.venv/bin/python" ] && PY="$ROOT/.venv/bin/python"
export PYTHONPATH="$ROOT/backend${PYTHONPATH:+:$PYTHONPATH}"
export FAC_FRONTEND="${FAC_FRONTEND:-$ROOT/frontend}"

MODE="${1:-}"
if [ "$(id -u)" -ne 0 ] && [ "$MODE" != "--test" ] && [ "$MODE" != "--doctor" ]; then
  echo "[FAC] warning: not root - reading/applying firewall state and the Practice Lab will fail" >&2
fi

case "$MODE" in
  --dev)
    export FAC_DATA_DIR="${FAC_DATA_DIR:-$ROOT/data}" FAC_AUTH="${FAC_AUTH:-off}"
    exec "$PY" -m uvicorn --factory fac.app:create_app --host "${FAC_HOST:-127.0.0.1}" --port "${FAC_PORT:-8080}" --reload --reload-dir "$ROOT/backend"
    ;;
  --test)
    exec "$PY" -m pytest "$ROOT/tests" -q "${@:2}"
    ;;
  --doctor)
    exec "$PY" -m fac.doctor "${@:2}"
    ;;
  ""|--prod)
    export FAC_DATA_DIR="${FAC_DATA_DIR:-/var/lib/fac}"
    ARGS=(--factory fac.app:create_app --host "${FAC_HOST:-0.0.0.0}" --port "${FAC_PORT:-8443}" --proxy-headers)
    if [ -n "${FAC_TLS_CERT:-}" ] && [ -f "${FAC_TLS_CERT}" ]; then
      export FAC_TLS=1
      ARGS+=(--ssl-certfile "$FAC_TLS_CERT" --ssl-keyfile "$FAC_TLS_KEY")
    fi
    exec "$PY" -m uvicorn "${ARGS[@]}"
    ;;
  *) sed -n 2,9p "$0"; exit 2 ;;
esac
