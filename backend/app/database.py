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
    estimated_price REAL,
    barcode TEXT NOT NULL DEFAULT '',
    package_size TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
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
    estimated_price REAL,
    added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS purchase_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
    item_name TEXT NOT NULL,
    store_name TEXT NOT NULL DEFAULT '',
    quantity REAL NOT NULL DEFAULT 1,
    unit TEXT NOT NULL DEFAULT 'pcs',
    unit_price REAL,
    total_cost REAL,
    purchased_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    purchased_by_name TEXT NOT NULL DEFAULT '',
    purchased_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_purchase_history_at ON purchase_history(purchased_at DESC);

CREATE TABLE IF NOT EXISTS chores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Cleaning',
    assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
    frequency_days INTEGER,
    due_date TEXT,
    last_completed_at TEXT,
    last_completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chores_due_date ON chores(due_date);
CREATE INDEX IF NOT EXISTS idx_chores_assigned_to ON chores(assigned_to);

CREATE TABLE IF NOT EXISTS barcode_catalog (
    barcode TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT 'pcs',
    package_size TEXT NOT NULL DEFAULT '',
    suggested_category TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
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


def _ensure_column(conn: sqlite3.Connection, table: str, column: str, definition: str) -> None:
    cols = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def run_migrations(conn: sqlite3.Connection) -> None:
    """Idempotent schema migrations for existing SQLite databases."""
    _ensure_column(conn, "items", "estimated_price", "REAL")
    _ensure_column(conn, "items", "barcode", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "items", "package_size", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "items", "image_url", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "shopping_extras", "estimated_price", "REAL")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_items_barcode ON items(barcode)")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS barcode_catalog (
            barcode TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            brand TEXT NOT NULL DEFAULT '',
            unit TEXT NOT NULL DEFAULT 'pcs',
            package_size TEXT NOT NULL DEFAULT '',
            suggested_category TEXT NOT NULL DEFAULT '',
            image_url TEXT NOT NULL DEFAULT '',
            source TEXT NOT NULL DEFAULT 'manual',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(SCHEMA_SQL)
        run_migrations(conn)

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
    """Populate realistic starter household items and chores so new households can explore immediately."""
    today = date.today()
    now = utc_now_iso()

    existing_items = conn.execute("SELECT COUNT(*) FROM items").fetchone()[0]
    if existing_items == 0:
        cats = {r["name"]: r["id"] for r in conn.execute("SELECT id, name FROM categories").fetchall()}
        locs = {r["name"]: r["id"] for r in conn.execute("SELECT id, name FROM locations").fetchall()}
        stores = {r["name"]: r["id"] for r in conn.execute("SELECT id, name FROM stores").fetchall()}

        samples = [
            # (name, brand, category, location, store, qty, unit, min_qty, target_qty, expiry_offset_days, notes, estimated_price)
            ("Whole Milk", "Organic Valley", "Groceries", "Fridge", "Supermarket", 1, "carton", 1, 2, 4, "Half gallon — check date before buying", 5.49),
            ("Greek Yogurt", "Fage 5%", "Groceries", "Fridge", "Supermarket", 0, "tubs", 1, 2, None, "Plain unsweetened", 6.29),
            ("Jasmine Rice", "Three Ladies", "Groceries", "Pantry", "Costco", 1, "bag", 1, 2, 240, "10 lb bag", 18.99),
            ("Rolled Oats", "Bob's Red Mill", "Groceries", "Pantry", "Supermarket", 2, "bags", 1, 2, 120, "Breakfast staple", 5.99),
            ("Baby Formula", "Kendamil Stage 1", "Baby Items", "Pantry", "Target", 1, "tins", 2, 4, 25, "Keep at least 2 tins in reserve", 33.99),
            ("Diapers Size 3", "Pampers Swaddlers", "Baby Items", "Nursery", "Costco", 1, "boxes", 1, 3, None, "Check size fit next month", 44.99),
            ("Water Wipes", "WaterWipes", "Baby Items", "Nursery", "Costco", 5, "packs", 2, 6, None, "Fragrance-free", 4.50),
            ("Baby Vitamin D Drops", "Mommy's Bliss", "Baby Items", "Nursery", "Pharmacy", 1, "bottle", 1, 2, 9, "Daily drop — expires soon", 11.49),
            ("Toilet Paper", "Kirkland", "Toiletries", "Storage Closet", "Costco", 8, "rolls", 6, 24, None, "30-roll bulk pack", 0.85),
            ("Hand Soap Refill", "Method", "Toiletries", "Bathroom", "Target", 0, "bottles", 1, 2, None, "Sweet water or unscented", 6.99),
            ("Toothpaste", "Sensodyne", "Toiletries", "Bathroom", "Pharmacy", 2, "tubes", 1, 3, 180, "", 7.49),
            ("Dishwasher Pods", "Cascade Platinum", "Cleaning & Laundry", "Kitchen Cabinets", "Costco", 1, "tub", 1, 2, None, "Running low on current tub", 22.99),
            ("Laundry Detergent", "Tide Free & Gentle", "Cleaning & Laundry", "Laundry Room", "Costco", 2, "jugs", 1, 2, None, "Safe for baby clothes", 24.99),
            ("Children's Ibuprofen", "Motrin", "Medicine & First Aid", "Bathroom", "Pharmacy", 1, "bottle", 1, 1, -3, "Expired — replace at pharmacy", 9.99),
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
            est_price,
        ) in samples:
            exp_str = (today + timedelta(days=exp_offset)).isoformat() if exp_offset is not None else None
            conn.execute(
                """
                INSERT INTO items (
                    name, brand, category_id, location_id, store_id,
                    quantity, unit, min_quantity, target_quantity,
                    expiry_date, notes, force_shopping, estimated_price, barcode,
                    updated_by, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, '', ?, ?, ?)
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
                    est_price,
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

    existing_chores = conn.execute("SELECT COUNT(*) FROM chores").fetchone()[0]
    if existing_chores == 0:
        starter_chores = [
            # (title, category, frequency_days, due_offset_days, notes)
            ("Sanitize baby bottles", "Baby Care", 1, 0, "Run sterilizer cycle after evening feed"),
            ("Take out trash & recycling", "Cleaning", 7, -1, "Curbside pickup tomorrow morning"),
            ("Restock nursery diaper caddy", "Baby Care", 3, 2, "Check wipes, diapers, and cream"),
            ("Wash bedsheets", "Laundry", 7, 4, "Hot cycle with gentle detergent"),
            ("Replace fridge water filter", "Maintenance", 90, 20, "Reset filter indicator light on fridge door"),
        ]
        for title, category, freq_days, due_offset, notes in starter_chores:
            due_str = (today + timedelta(days=due_offset)).isoformat()
            conn.execute(
                """
                INSERT INTO chores (
                    title, category, assigned_to, frequency_days, due_date, notes, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (title, category, user_id, freq_days, due_str, notes, now),
            )

