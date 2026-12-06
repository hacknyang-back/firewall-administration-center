"""Feature routers, discovered automatically by ``app.create_app``.

Each module exposes ``router = APIRouter(prefix="/api/...")`` and optionally
``def setup(app)`` (called once by create_app; e.g. start a background sampler;
register shutdown with ``app.router.on_shutdown.append(fn)``). Use
``from ..deps import current_user, ctx`` for authentication and shared state
(store, apply manager, data_dir).
"""
