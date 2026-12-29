"""FastAPI application entry point for Hearth self-hosted household management."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import config, database
from .routers import auth as auth_router
from .routers import backup as backup_router
from .routers import chores as chores_router
from .routers import inventory as inventory_router
from .routers import shopping as shopping_router


@asynccontextmanager
async def lifespan(_: FastAPI):
    database.init_db()
    yield


app = FastAPI(
    title="Hearth Household Management",
    description="Self-hosted household inventory, shopping planner, and home management API.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router.router)
app.include_router(inventory_router.router)
app.include_router(shopping_router.router)
app.include_router(chores_router.router)
app.include_router(backup_router.router)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "app": "hearth"}


# Serve built React SPA when present (production / Docker container on UGREEN NAS)
if config.STATIC_DIR.exists() and (config.STATIC_DIR / "index.html").exists():
    assets_dir = config.STATIC_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        candidate = (config.STATIC_DIR / full_path).resolve()
        if full_path and candidate.is_file() and str(candidate).startswith(str(config.STATIC_DIR.resolve())):
            return FileResponse(candidate)
        return FileResponse(config.STATIC_DIR / "index.html")
