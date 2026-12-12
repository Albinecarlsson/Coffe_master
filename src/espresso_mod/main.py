from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles

from espresso_mod.api import close_runtime, get_runtime, router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Start the machine at boot, not on the first request.

    The runtime owns the control loop, the telemetry sampler and the history
    database. Creating it here means an unattended Pi is controlling the boiler
    from the moment uvicorn is up rather than waiting for the first UI poll. It
    also makes a hardware configuration error fail the service at startup, which
    systemd surfaces loudly and restarts.
    """
    get_runtime()
    try:
        yield
    finally:
        close_runtime()


app = FastAPI(title="Espresso Mod API", version="0.1.0", lifespan=lifespan)
app.include_router(router)

UI_DIST_DIR = Path(__file__).resolve().parent / "ui" / "dist"
UI_INDEX_PATH = UI_DIST_DIR / "index.html"

app.mount(
    "/assets",
    StaticFiles(directory=UI_DIST_DIR / "assets", check_dir=False),
    name="ui-assets",
)


def _serve_spa() -> Response:
    """Serve the built React SPA, or a clear 503 if it has not been built yet."""
    if not UI_INDEX_PATH.is_file():
        return PlainTextResponse(
            "Frontend build not found. Run: cd frontend && npm install && npm run build\n",
            status_code=503,
        )
    return FileResponse(UI_INDEX_PATH)


@app.get("/")
def ui() -> Response:
    """Engineer dashboard (React SPA)."""
    return _serve_spa()


@app.get("/kiosk")
def kiosk() -> Response:
    """The touchscreen drink picker (React SPA). See docs/renovation.md, Phase 6."""
    return _serve_spa()
