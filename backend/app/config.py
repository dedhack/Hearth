"""Configuration settings for Hearth self-hosted household management."""

from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = BASE_DIR / "data"

DATA_DIR = Path(os.environ.get("HEARTH_DATA_DIR", str(DEFAULT_DATA_DIR)))
DB_PATH = Path(os.environ.get("HEARTH_DB_PATH", str(DATA_DIR / "hearth.db")))
STATIC_DIR = Path(os.environ.get("HEARTH_STATIC_DIR", str(BASE_DIR.parent / "frontend" / "dist")))

# Optional explicit secret; if omitted, a persistent secret is generated and stored in SQLite app_meta.
ENV_SECRET_KEY = os.environ.get("HEARTH_SECRET_KEY", "").strip()
TOKEN_TTL_SECONDS = int(os.environ.get("HEARTH_TOKEN_TTL_SECONDS", str(60 * 60 * 24 * 30)))  # 30 days
EXPIRING_SOON_DAYS = int(os.environ.get("HEARTH_EXPIRING_SOON_DAYS", "14"))
