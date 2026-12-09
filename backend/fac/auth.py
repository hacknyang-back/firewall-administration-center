"""Minimal local administrator authentication (scrypt hashes, session cookie)."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import time
from pathlib import Path

SESSION_TTL = 8 * 3600
LOGIN_MAX_FAILS = 10        # failed logins per client address ...
LOGIN_WINDOW_SEC = 300      # ... within this window, then 429 until the oldest failure ages out
INITIAL_PW_FILE = "initial-admin-password"
_DUMMY_SALT = secrets.token_bytes(16)


def _hash(password: str, salt: bytes) -> str:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1).hex()


class Auth:
    def __init__(self, data_dir: Path):
        self.path = Path(data_dir) / "users.json"
        self.sessions: dict[str, dict] = {}
        self.fails: dict[str, list[float]] = {}
        if not self.path.exists():
            pw = os.environ.get("FAC_ADMIN_PASSWORD")
            if not pw:
                # no built-in default: a random first password, readable by root only
                pw = secrets.token_urlsafe(12)
                f = Path(data_dir) / INITIAL_PW_FILE
                fd = os.open(f, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                with os.fdopen(fd, "w") as fh:
                    fh.write(pw + "\n")
            self.set_password("admin", pw)

    def _users(self) -> dict:
        return json.loads(self.path.read_text())

    def set_password(self, user: str, password: str) -> None:
        if len(password) < 8:
            raise ValueError("password must be at least 8 characters")
        users = json.loads(self.path.read_text()) if self.path.exists() else {}
        salt = secrets.token_bytes(16)
        users[user] = {"salt": salt.hex(), "hash": _hash(password, salt), "role": "admin"}
        self.path.write_text(json.dumps(users))
        os.chmod(self.path, 0o600)

    def throttled(self, client: str) -> int:
        """Seconds until ``client`` may try again (0 = allowed)."""
        now = time.time()
        f = [t for t in self.fails.get(client, []) if t > now - LOGIN_WINDOW_SEC]
        self.fails[client] = f
        return int(f[0] + LOGIN_WINDOW_SEC - now) + 1 if len(f) >= LOGIN_MAX_FAILS else 0

    def note_fail(self, client: str) -> None:
        if len(self.fails) > 10_000:  # forget addresses whose failures have aged out
            old = time.time() - LOGIN_WINDOW_SEC
            self.fails = {k: v for k, v in self.fails.items() if v and v[-1] > old}
        self.fails.setdefault(client, []).append(time.time())

    def login(self, user: str, password: str) -> str | None:
        u = self._users().get(user)
        # unknown users cost one scrypt too, so timing does not reveal valid names
        h = _hash(password, bytes.fromhex(u["salt"]) if u else _DUMMY_SALT)
        if not u or not hmac.compare_digest(u["hash"], h):
            return None
        tok = secrets.token_urlsafe(32)
        self.sessions[tok] = {"user": user, "exp": time.time() + SESSION_TTL}
        return tok

    def check(self, tok: str | None) -> str | None:
        s = self.sessions.get(tok or "")
        if not s or s["exp"] < time.time():
            return None
        s["exp"] = time.time() + SESSION_TTL
        return s["user"]

    def logout(self, tok: str | None) -> None:
        self.sessions.pop(tok or "", None)
