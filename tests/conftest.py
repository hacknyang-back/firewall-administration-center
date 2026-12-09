import os
import shutil
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
# Tests log in with a known password; production has no default (random first password).
os.environ.setdefault("FAC_ADMIN_PASSWORD", "hacknyang")


def _can_netns() -> bool:
    if os.geteuid() != 0 or not shutil.which("ip") or not shutil.which("nft"):
        return False
    import subprocess
    r = subprocess.run(["ip", "netns", "add", "fac-probe-check"], capture_output=True)
    subprocess.run(["ip", "netns", "del", "fac-probe-check"], capture_output=True)
    return r.returncode == 0


NETNS = _can_netns()
needs_root = pytest.mark.skipif(not NETNS, reason="needs root + nftables + network namespaces")


@pytest.fixture
def data_dir(tmp_path):
    return tmp_path / "data"
