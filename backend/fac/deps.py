"""Shared FastAPI dependencies for feature routers (``fac/api/*.py``)."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from fastapi import HTTPException, Request

Target = Literal["host", "lab"]


def current_user(request: Request) -> str:
    """Authenticated user; mutating requests must carry ``X-FAC-Request: 1`` (CSRF)."""
    st = request.app.state
    if st.auth_disabled:
        return "admin"
    u = st.auth.check(request.cookies.get("fac_session"))
    if not u:
        raise HTTPException(401, "login required")
    if request.method not in ("GET", "HEAD") and request.headers.get("x-fac-request") != "1":
        raise HTTPException(403, "missing X-FAC-Request header")
    if request.client:
        from .engine import network
        network.note_mgmt_client(request.client.host)
    return u


@dataclass
class Ctx:
    store: object       # fac.store.Store
    am: object          # fac.engine.apply.ApplyManager
    data_dir: Path


def ctx(request: Request) -> Ctx:
    st = request.app.state
    return Ctx(st.store, st.am, st.data_dir)
