#!/usr/bin/env bash
# SHA-256 integrity manifest for a FAC build.
#   integrity.sh make <git-rev> <out.sha256>   manifest of every file in that commit (git archive)
#   integrity.sh check <manifest> <dir>        verify an install (e.g. /opt/fac) against it
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
case "${1:-}" in
  make)
    T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
    git -C "$ROOT" archive "$2" | tar -x -C "$T"
    (cd "$T" && find . -type f -print0 | sort -z | xargs -0 sha256sum | sed 's#  \./#  #') > "$3"
    echo "$(wc -l < "$3") files, manifest sha256 $(sha256sum "$3" | cut -d' ' -f1)" ;;
  check)
    M="$(realpath "$2")"; cd "$3"
    n=$(LC_ALL=C sha256sum -c "$M" 2>/dev/null | grep -vc ": OK$" || true)
    LC_ALL=C sha256sum --quiet -c "$M" 2>/dev/null || true
    echo "$n of $(wc -l < "$M") files differ or are missing"; [ "$n" = 0 ] ;;
  *) echo "usage: $0 make <rev> <out> | check <manifest> <dir>"; exit 2 ;;
esac
