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


def _hash(password: str, salt: bytes) -> str:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1).hex()


class Auth:
    def __init__(self, data_dir: Path):
        self.path = Path(data_dir) / "users.json"
        self.sessions: dict[str, dict] = {}
        if not self.path.exists():
            pw = os.environ.get("FAC_ADMIN_PASSWORD", "hacknyang")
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

    def login(self, user: str, password: str) -> str | None:
        u = self._users().get(user)
        if not u or not hmac.compare_digest(u["hash"], _hash(password, bytes.fromhex(u["salt"]))):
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
