"""SQLite database initialization, connection helper, and default seeding."""

from __future__ import annotations

import secrets
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Iterator

from . import config

DEFAULT_CATEGORIES = [
    ("Groceries", "shopping-basket", "#2F6B56", 1),
    ("Baby Items", "baby", "#B66A43", 2),
    ("Toiletries", "sparkles", "#3B6E8C", 3),
    ("Cleaning & Laundry", "spray-can", "#4E7B6D", 4),
    ("Medicine & First Aid", "pill", "#B24A42", 5),
    ("Household Staples", "home", "#7D6B4F", 6),
    ("Pet Supplies", "paw-print", "#8A5E4B", 7),
]

DEFAULT_LOCATIONS = [
    ("Pantry", 1),
    ("Fridge", 2),
    ("Freezer", 3),
    ("Nursery", 4),
    ("Bathroom", 5),
    ("Kitchen Cabinets", 6),
    ("Laundry Room", 7),
    ("Storage Closet", 8),
]

DEFAULT_STORES = [
    ("Supermarket", 1),
    ("Costco", 2),
    ("Target", 3),
    ("Pharmacy", 4),
    ("Amazon", 5),
    ("Local Market", 6),
]

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
    avatar_color TEXT NOT NULL DEFAULT '#2F6B56',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    icon TEXT NOT NULL DEFAULT 'package',
    color TEXT NOT NULL DEFAULT '#2F6B56',
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS stores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
    store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL,
    quantity REAL NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT 'pcs',
    min_quantity REAL NOT NULL DEFAULT 1,
    target_quantity REAL NOT NULL DEFAULT 2,
    expiry_date TEXT,
    notes TEXT NOT NULL DEFAULT '',
    force_shopping INTEGER NOT NULL DEFAULT 0,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_items_category ON items(category_id);
CREATE INDEX IF NOT EXISTS idx_items_location ON items(location_id);
CREATE INDEX IF NOT EXISTS idx_items_store ON items(store_id);
CREATE INDEX IF NOT EXISTS idx_items_expiry ON items(expiry_date);

CREATE TABLE IF NOT EXISTS shopping_extras (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    quantity REAL NOT NULL DEFAULT 1,
    unit TEXT NOT NULL DEFAULT 'pcs',
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL,
    notes TEXT NOT NULL DEFAULT '',
    checked INTEGER NOT NULL DEFAULT 0,
    added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    user_name TEXT NOT NULL,
    action TEXT NOT NULL,
    item_id INTEGER,
    item_name TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at DESC);
"""


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def get_db_path() -> Path:
    return config.DB_PATH


def connect(db_path: Path | None = None) -> sqlite3.Connection:
    path = db_path or get_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    return conn


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    conn = connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(SCHEMA_SQL)

        # Ensure persistent signing secret exists when no env override is supplied
        row = conn.execute("SELECT value FROM app_meta WHERE key = 'secret_key'").fetchone()
        if row is None:
            conn.execute(
                "INSERT INTO app_meta (key, value) VALUES ('secret_key', ?)",
                (secrets.token_urlsafe(48),),
            )

        # Seed default taxonomy only on a fresh database
        cat_count = conn.execute("SELECT COUNT(*) FROM categories").fetchone()[0]
        if cat_count == 0:
            conn.executemany(
                "INSERT OR IGNORE INTO categories (name, icon, color, sort_order) VALUES (?, ?, ?, ?)",
                DEFAULT_CATEGORIES,
            )

        loc_count = conn.execute("SELECT COUNT(*) FROM locations").fetchone()[0]
        if loc_count == 0:
            conn.executemany(
                "INSERT OR IGNORE INTO locations (name, sort_order) VALUES (?, ?)",
                DEFAULT_LOCATIONS,
            )

        store_count = conn.execute("SELECT COUNT(*) FROM stores").fetchone()[0]
        if store_count == 0:
            conn.executemany(
                "INSERT OR IGNORE INTO stores (name, sort_order) VALUES (?, ?)",
                DEFAULT_STORES,
            )


def get_secret_key(conn: sqlite3.Connection) -> str:
    if config.ENV_SECRET_KEY:
        return config.ENV_SECRET_KEY
    row = conn.execute("SELECT value FROM app_meta WHERE key = 'secret_key'").fetchone()
    if row is not None:
        return str(row["value"])
    generated = secrets.token_urlsafe(48)
    conn.execute("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('secret_key', ?)", (generated,))
    return generated


def log_activity(
    conn: sqlite3.Connection,
    *,
    user_id: int | None,
    user_name: str,
    action: str,
    item_name: str,
    item_id: int | None = None,
    details: str = "",
) -> None:
    conn.execute(
        """
        INSERT INTO activity_log (user_id, user_name, action, item_id, item_name, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (user_id, user_name, action, item_id, item_name, details, utc_now_iso()),
    )


def seed_starter_items(conn: sqlite3.Connection, user_id: int, user_name: str) -> None:
    """Populate realistic starter household items so new households can explore immediately."""
    existing = conn.execute("SELECT COUNT(*) FROM items").fetchone()[0]
    if existing > 0:
        return

    cats = {r["name"]: r["id"] for r in conn.execute("SELECT id, name FROM categories").fetchall()}
    locs = {r["name"]: r["id"] for r in conn.execute("SELECT id, name FROM locations").fetchall()}
    stores = {r["name"]: r["id"] for r in conn.execute("SELECT id, name FROM stores").fetchall()}

    today = date.today()
    now = utc_now_iso()

    samples = [
        # (name, brand, category, location, store, qty, unit, min_qty, target_qty, expiry_offset_days, notes)
        ("Whole Milk", "Organic Valley", "Groceries", "Fridge", "Supermarket", 1, "carton", 1, 2, 4, "Half gallon — check date before buying"),
        ("Greek Yogurt", "Fage 5%", "Groceries", "Fridge", "Supermarket", 0, "tubs", 1, 2, None, "Plain unsweetened"),
        ("Jasmine Rice", "Three Ladies", "Groceries", "Pantry", "Costco", 1, "bag", 1, 2, 240, "10 lb bag"),
        ("Rolled Oats", "Bob's Red Mill", "Groceries", "Pantry", "Supermarket", 2, "bags", 1, 2, 120, "Breakfast staple"),
        ("Baby Formula", "Kendamil Stage 1", "Baby Items", "Pantry", "Target", 1, "tins", 2, 4, 25, "Keep at least 2 tins in reserve"),
        ("Diapers Size 3", "Pampers Swaddlers", "Baby Items", "Nursery", "Costco", 1, "boxes", 1, 3, None, "Check size fit next month"),
        ("Water Wipes", "WaterWipes", "Baby Items", "Nursery", "Costco", 5, "packs", 2, 6, None, "Fragrance-free"),
        ("Baby Vitamin D Drops", "Mommy's Bliss", "Baby Items", "Nursery", "Pharmacy", 1, "bottle", 1, 2, 9, "Daily drop — expires soon"),
        ("Toilet Paper", "Kirkland", "Toiletries", "Storage Closet", "Costco", 8, "rolls", 6, 24, None, "30-roll bulk pack"),
        ("Hand Soap Refill", "Method", "Toiletries", "Bathroom", "Target", 0, "bottles", 1, 2, None, "Sweet water or unscented"),
        ("Toothpaste", "Sensodyne", "Toiletries", "Bathroom", "Pharmacy", 2, "tubes", 1, 3, 180, ""),
        ("Dishwasher Pods", "Cascade Platinum", "Cleaning & Laundry", "Kitchen Cabinets", "Costco", 1, "tub", 1, 2, None, "Running low on current tub"),
        ("Laundry Detergent", "Tide Free & Gentle", "Cleaning & Laundry", "Laundry Room", "Costco", 2, "jugs", 1, 2, None, "Safe for baby clothes"),
        ("Children's Ibuprofen", "Motrin", "Medicine & First Aid", "Bathroom", "Pharmacy", 1, "bottle", 1, 1, -3, "Expired — replace at pharmacy"),
    ]

    for (
        name,
        brand,
        cat_name,
        loc_name,
        store_name,
        qty,
        unit,
        min_qty,
        target_qty,
        exp_offset,
        notes,
    ) in samples:
        exp_str = (today + timedelta(days=exp_offset)).isoformat() if exp_offset is not None else None
        conn.execute(
            """
            INSERT INTO items (
                name, brand, category_id, location_id, store_id,
                quantity, unit, min_quantity, target_quantity,
                expiry_date, notes, force_shopping, updated_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
            """,
            (
                name,
                brand,
                cats.get(cat_name),
                locs.get(loc_name),
                stores.get(store_name),
                qty,
                unit,
                min_qty,
                target_qty,
                exp_str,
                notes,
                user_id,
                now,
                now,
            ),
        )

    log_activity(
        conn,
        user_id=user_id,
        user_name=user_name,
        action="created",
        item_name="Starter Household Inventory",
        details=f"Added {len(samples)} starter items across groceries, baby items, toiletries, and cleaning",
    )
