"""End-to-end API tests for Hearth household inventory, auth, shopping list, and backups."""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import config, database
from app.main import app


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_hearth.db"
    monkeypatch.setattr(config, "DB_PATH", db_file)
    database.init_db()
    with TestClient(app) as test_client:
        yield test_client


def _setup_admin(client: TestClient, seed_starter: bool = False) -> dict[str, str]:
    resp = client.post(
        "/api/auth/setup",
        json={
            "username": "alex",
            "display_name": "Alex",
            "password": "strongpassword",
            "seed_starter_data": seed_starter,
        },
    )
    assert resp.status_code == 201, resp.text
    token = resp.json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_setup_multi_user_and_auth(client: TestClient):
    status_resp = client.get("/api/auth/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["initialized"] is False

    admin_headers = _setup_admin(client, seed_starter=True)

    # Second setup attempt is blocked
    dup = client.post(
        "/api/auth/setup",
        json={"username": "other", "display_name": "Other", "password": "password123"},
    )
    assert dup.status_code == 409

    # Admin creates partner account
    member_resp = client.post(
        "/api/auth/members",
        headers=admin_headers,
        json={
            "username": "sam",
            "display_name": "Sam",
            "password": "partnerpassword",
            "role": "member",
            "avatar_color": "#B66A43",
        },
    )
    assert member_resp.status_code == 201

    # Partner logs in
    login_resp = client.post("/api/auth/login", json={"username": "sam", "password": "partnerpassword"})
    assert login_resp.status_code == 200
    partner_headers = {"Authorization": f"Bearer {login_resp.json()['token']}"}

    # Partner cannot create members (admin-only)
    forbidden = client.post(
        "/api/auth/members",
        headers=partner_headers,
        json={"username": "kid", "display_name": "Kid", "password": "kidpassword"},
    )
    assert forbidden.status_code == 403

    # Starter data seeded
    items = client.get("/api/inventory/items", headers=partner_headers).json()
    assert len(items) >= 10


def test_inventory_shopping_restock_and_expiry(client: TestClient):
    headers = _setup_admin(client, seed_starter=False)
    meta = client.get("/api/inventory/meta", headers=headers).json()
    baby_cat = next(c for c in meta["categories"] if c["name"] == "Baby Items")
    nursery_loc = next(l for l in meta["locations"] if l["name"] == "Nursery")
    costco = next(s for s in meta["stores"] if s["name"] == "Costco")

    soon_date = (date.today() + timedelta(days=5)).isoformat()

    created = client.post(
        "/api/inventory/items",
        headers=headers,
        json={
            "name": "Baby Formula",
            "brand": "Kendamil",
            "category_id": baby_cat["id"],
            "location_id": nursery_loc["id"],
            "store_id": costco["id"],
            "quantity": 2,
            "unit": "tins",
            "min_quantity": 1,
            "target_quantity": 4,
            "expiry_date": soon_date,
            "notes": "Stage 1",
        },
    )
    assert created.status_code == 201
    item = created.json()
    assert item["stock_status"] == "ok"
    assert item["expiry_status"] == "soon"
    assert item["needs_restock"] is False

    # Decrement by 1 -> quantity=1 <= min_quantity=1 -> auto-appears in shopping list!
    adj = client.post(f"/api/inventory/items/{item['id']}/adjust", headers=headers, json={"delta": -1})
    assert adj.status_code == 200
    assert adj.json()["stock_status"] == "low"
    assert adj.json()["needs_restock"] is True
    assert adj.json()["suggested_buy_qty"] == 3

    shopping = client.get(f"/api/shopping?store_id={costco['id']}", headers=headers).json()
    assert len(shopping["inventory_items"]) == 1
    assert shopping["inventory_items"][0]["id"] == item["id"]

    # Add a one-off extra shopping item
    extra = client.post(
        "/api/shopping/extras",
        headers=headers,
        json={"name": "Birthday Candles", "quantity": 1, "unit": "pack", "store_id": costco["id"]},
    )
    assert extra.status_code == 201
    extra_id = extra.json()["id"]

    # Batch purchase both the inventory item and extra item
    future_exp = (date.today() + timedelta(days=180)).isoformat()
    batch = client.post(
        "/api/shopping/batch-purchase",
        headers=headers,
        json={
            "entries": [
                {"kind": "inventory", "id": item["id"], "purchased_quantity": 3, "new_expiry_date": future_exp},
                {"kind": "extra", "id": extra_id},
            ]
        },
    )
    assert batch.status_code == 200
    assert batch.json()["restocked_count"] == 1
    assert batch.json()["completed_extras_count"] == 1

    # Verify inventory updated and shopping list cleared
    refreshed = client.get("/api/inventory/items", headers=headers).json()
    assert refreshed[0]["quantity"] == 4
    assert refreshed[0]["stock_status"] == "ok"
    assert refreshed[0]["expiry_status"] == "ok"
    assert refreshed[0]["updated_by_name"] == "Alex"

    shopping_after = client.get("/api/shopping", headers=headers).json()
    assert shopping_after["total_needed"] == 0


def test_csv_and_json_backup_roundtrip(client: TestClient):
    headers = _setup_admin(client, seed_starter=True)

    csv_resp = client.get("/api/backup/csv", headers=headers)
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers["content-type"]
    assert "Baby Formula" in csv_resp.text

    json_resp = client.get("/api/backup/json", headers=headers)
    assert json_resp.status_code == 200
    backup = json_resp.json()
    assert backup["app"] == "hearth"
    assert len(backup["items"]) >= 10

    # Import back into database
    imp = client.post("/api/backup/json", headers=headers, json=backup)
    assert imp.status_code == 200
    assert imp.json()["imported_items"] == len(backup["items"])
    assert imp.json()["imported_chores"] == len(backup["chores"])
    assert len(backup["chores"]) == 5


def test_backward_compatible_migrations(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Verify init_db idempotently migrates an older SQLite database without losing existing rows."""
    import sqlite3

    db_file = tmp_path / "legacy_hearth.db"
    conn = sqlite3.connect(str(db_file))
    conn.executescript(
        """
        CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE COLLATE NOCASE,
            display_name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'member',
            avatar_color TEXT NOT NULL DEFAULT '#2F6B56',
            created_at TEXT NOT NULL
        );
        CREATE TABLE categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE COLLATE NOCASE,
            icon TEXT NOT NULL DEFAULT 'package',
            color TEXT NOT NULL DEFAULT '#2F6B56',
            sort_order INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE locations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE COLLATE NOCASE,
            sort_order INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE stores (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE COLLATE NOCASE,
            sort_order INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            brand TEXT NOT NULL DEFAULT '',
            category_id INTEGER,
            location_id INTEGER,
            store_id INTEGER,
            quantity REAL NOT NULL DEFAULT 0,
            unit TEXT NOT NULL DEFAULT 'pcs',
            min_quantity REAL NOT NULL DEFAULT 1,
            target_quantity REAL NOT NULL DEFAULT 2,
            expiry_date TEXT,
            notes TEXT NOT NULL DEFAULT '',
            force_shopping INTEGER NOT NULL DEFAULT 0,
            updated_by INTEGER,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE shopping_extras (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            quantity REAL NOT NULL DEFAULT 1,
            unit TEXT NOT NULL DEFAULT 'pcs',
            category_id INTEGER,
            store_id INTEGER,
            notes TEXT NOT NULL DEFAULT '',
            checked INTEGER NOT NULL DEFAULT 0,
            added_by INTEGER,
            created_at TEXT NOT NULL
        );
        CREATE TABLE activity_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            user_name TEXT NOT NULL,
            action TEXT NOT NULL,
            item_id INTEGER,
            item_name TEXT NOT NULL,
            details TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );
        INSERT INTO items (name, brand, quantity, unit, min_quantity, target_quantity, created_at, updated_at)
        VALUES ('Legacy Oat Milk', 'Oatly', 2, 'cartons', 1, 3, '2025-01-01T00:00:00+00:00', '2025-01-01T00:00:00+00:00');
        """
    )
    conn.commit()
    conn.close()

    monkeypatch.setattr(config, "DB_PATH", db_file)
    # Run twice to confirm idempotency
    database.init_db()
    database.init_db()

    with database.get_conn() as migrated:
        item_cols = {r["name"] for r in migrated.execute("PRAGMA table_info(items)").fetchall()}
        assert "estimated_price" in item_cols
        assert "barcode" in item_cols
        assert "package_size" in item_cols
        assert "image_url" in item_cols

        extra_cols = {r["name"] for r in migrated.execute("PRAGMA table_info(shopping_extras)").fetchall()}
        assert "estimated_price" in extra_cols

        tables = {
            r["name"]
            for r in migrated.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        assert "purchase_history" in tables
        assert "chores" in tables
        assert "barcode_catalog" in tables

        legacy_item = migrated.execute("SELECT * FROM items WHERE name = 'Legacy Oat Milk'").fetchone()
        assert legacy_item is not None
        assert legacy_item["estimated_price"] is None
        assert legacy_item["barcode"] == ""
        assert legacy_item["package_size"] == ""
        assert legacy_item["image_url"] == ""


def test_budget_prices_purchase_history_and_spend_summary(client: TestClient):
    headers = _setup_admin(client, seed_starter=False)
    meta = client.get("/api/inventory/meta", headers=headers).json()
    costco = next(s for s in meta["stores"] if s["name"] == "Costco")
    target = next(s for s in meta["stores"] if s["name"] == "Target")

    # Create two items needing restock (qty <= min_quantity) with estimated_price and barcode
    item1 = client.post(
        "/api/inventory/items",
        headers=headers,
        json={
            "name": "Diapers Size 3",
            "brand": "Pampers",
            "store_id": costco["id"],
            "quantity": 1,
            "unit": "boxes",
            "min_quantity": 1,
            "target_quantity": 3,
            "estimated_price": 42.50,
            "barcode": "037000765432",
        },
    ).json()
    assert item1["estimated_price"] == 42.50
    assert item1["barcode"] == "037000765432"

    item2 = client.post(
        "/api/inventory/items",
        headers=headers,
        json={
            "name": "Hand Soap",
            "store_id": target["id"],
            "quantity": 0,
            "unit": "bottles",
            "min_quantity": 1,
            "target_quantity": 2,
            "estimated_price": 6.25,
            "barcode": "817939011119",
        },
    ).json()

    # Search by barcode works
    search_res = client.get("/api/inventory/items?search=037000765", headers=headers).json()
    assert len(search_res) == 1
    assert search_res[0]["id"] == item1["id"]

    # Add a priced one-off extra at Costco and an unpriced one at Any Store
    extra_priced = client.post(
        "/api/shopping/extras",
        headers=headers,
        json={
            "name": "Rotisserie Chicken",
            "quantity": 2,
            "unit": "pcs",
            "store_id": costco["id"],
            "estimated_price": 4.99,
        },
    )
    assert extra_priced.status_code == 201
    extra_priced_data = extra_priced.json()
    assert extra_priced_data["estimated_price"] == 4.99
    assert extra_priced_data["estimated_line_cost"] == 9.98

    extra_unpriced = client.post(
        "/api/shopping/extras",
        headers=headers,
        json={"name": "Tape", "quantity": 1, "unit": "roll"},
    ).json()
    assert extra_unpriced["estimated_line_cost"] is None

    # Verify GET /api/shopping totals:
    # item1: suggested_buy_qty = 2 * 42.50 = 85.00 (Costco)
    # extra_priced: 2 * 4.99 = 9.98 (Costco) -> Costco subtotal = 94.98
    # item2: suggested_buy_qty = 2 * 6.25 = 12.50 (Target)
    # Total = 107.48
    shopping = client.get("/api/shopping", headers=headers).json()
    inv_map = {i["id"]: i for i in shopping["inventory_items"]}
    assert inv_map[item1["id"]]["estimated_line_cost"] == 85.00
    assert inv_map[item2["id"]]["estimated_line_cost"] == 12.50
    assert shopping["store_totals"]["Costco"] == 94.98
    assert shopping["store_totals"]["Target"] == 12.50
    assert shopping["estimated_total"] == 107.48

    # Single purchase with explicit unit_price override (40.00 instead of 42.50)
    p1 = client.post(
        f"/api/shopping/purchase/{item1['id']}",
        headers=headers,
        json={"purchased_quantity": 2, "unit_price": 40.00},
    )
    assert p1.status_code == 200

    # Batch purchase item2 (fallback to item's estimated_price=6.25) + extra_priced (fallback to 4.99)
    batch = client.post(
        "/api/shopping/batch-purchase",
        headers=headers,
        json={
            "entries": [
                {"kind": "inventory", "id": item2["id"], "purchased_quantity": 2},
                {"kind": "extra", "id": extra_priced_data["id"]},
            ]
        },
    )
    assert batch.status_code == 200

    # Insert an older purchase (> 30 days ago) directly to verify 30-day window filtering
    with database.get_conn() as conn:
        conn.execute(
            """
            INSERT INTO purchase_history (
                item_id, item_name, store_name, quantity, unit,
                unit_price, total_cost, purchased_by, purchased_by_name, purchased_at
            ) VALUES (NULL, 'Old Purchase', 'Costco', 1, 'pcs', 99.0, 99.0, 1, 'Alex', '2020-01-01T00:00:00+00:00')
            """
        )

    summary = client.get("/api/shopping/spend-summary", headers=headers).json()
    # 30d total = (2*40.00) + (2*6.25) + (2*4.99) = 80.00 + 12.50 + 9.98 = 102.48
    assert summary["total_30d"] == 102.48
    assert summary["purchase_count_30d"] == 3
    by_store = {row["store_name"]: row["total"] for row in summary["by_store"]}
    assert by_store["Costco"] == 89.98
    assert by_store["Target"] == 12.50
    assert len(summary["recent_purchases"]) == 4


def test_barcode_lookup_local_off_and_failure(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    from app.routers import inventory as inventory_router

    headers = _setup_admin(client, seed_starter=False)

    created = client.post(
        "/api/inventory/items",
        headers=headers,
        json={"name": "Whole Milk", "brand": "Organic Valley", "barcode": "093966000016", "estimated_price": 5.49},
    ).json()

    # 1. Local match
    local_resp = client.get("/api/inventory/barcode/093966000016", headers=headers)
    assert local_resp.status_code == 200
    local_data = local_resp.json()
    assert local_data["found"] is True
    assert local_data["source"] == "local"
    assert local_data["item"]["id"] == created["id"]

    # 2. Open Food Facts match (mocked) -> stored automatically in SQLite barcode_catalog
    monkeypatch.setattr(
        inventory_router,
        "_lookup_openfoodfacts",
        lambda code: {
            "barcode": code,
            "name": "Rolled Oats",
            "brand": "Quaker",
            "unit": "box",
            "package_size": "500 g",
            "suggested_category": "Groceries",
            "image_url": "https://example.com/oats.jpg",
            "source": "openfoodfacts",
        },
    )
    off_resp = client.get("/api/inventory/barcode/030000010204", headers=headers)
    assert off_resp.status_code == 200
    off_data = off_resp.json()
    assert off_data["found"] is True
    assert off_data["source"] == "openfoodfacts"
    assert off_data["suggestion"]["name"] == "Rolled Oats"
    assert off_data["suggestion"]["package_size"] == "500 g"
    assert off_data["suggestion"]["suggested_category_id"] is not None

    # 3. Subsequent lookup of same barcode hits local SQLite barcode_catalog even when network fails!
    def _boom(_code: str):
        raise TimeoutError("simulated timeout")

    monkeypatch.setattr(inventory_router, "_lookup_openfoodfacts", _boom)
    cached_resp = client.get("/api/inventory/barcode/030000010204", headers=headers)
    assert cached_resp.status_code == 200
    cached_data = cached_resp.json()
    assert cached_data["found"] is True
    assert cached_data["source"] == "catalog"
    assert cached_data["suggestion"]["name"] == "Rolled Oats"
    assert cached_data["suggestion"]["brand"] == "Quaker"

    # Barcode catalog endpoint includes both the manually created item and the scanned product
    catalog_list = client.get("/api/inventory/barcode-catalog", headers=headers).json()
    barcodes_in_catalog = {row["barcode"] for row in catalog_list}
    assert "093966000016" in barcodes_in_catalog
    assert "030000010204" in barcodes_in_catalog

    # 4. Unknown barcode with network failure returns cleanly (never 500)
    fail_resp = client.get("/api/inventory/barcode/999999999999", headers=headers)
    assert fail_resp.status_code == 200
    assert fail_resp.json() == {"found": False, "source": "none", "suggestion": None}


def test_chores_crud_filters_and_recurring_rollover(client: TestClient):
    headers = _setup_admin(client, seed_starter=True)

    # Starter chores seeded (5 realistic chores)
    starter_chores = client.get("/api/chores", headers=headers).json()
    assert len(starter_chores) == 5

    # Inventory summary exposes overdue_chores and due_today_chores
    inv_summary = client.get("/api/inventory/summary", headers=headers).json()
    assert inv_summary["overdue_chores"] >= 1
    assert inv_summary["due_today_chores"] >= 1

    # Chores summary
    chore_summary = client.get("/api/chores/summary", headers=headers).json()
    assert chore_summary["total"] == 5
    assert chore_summary["overdue"] == inv_summary["overdue_chores"]
    assert chore_summary["due_today"] == inv_summary["due_today_chores"]
    assert chore_summary["upcoming"] == 3

    # Create a partner member to test assignment filter
    partner = client.post(
        "/api/auth/members",
        headers=headers,
        json={"username": "sam", "display_name": "Sam", "password": "partnerpassword"},
    ).json()

    yesterday = (date.today() - timedelta(days=2)).isoformat()
    today_str = date.today().isoformat()

    # Create recurring chore assigned to Sam
    recurring = client.post(
        "/api/chores",
        headers=headers,
        json={
            "title": "Clean dryer lint trap",
            "category": "Maintenance",
            "assigned_to": partner["id"],
            "frequency_days": 14,
            "due_date": yesterday,
            "notes": "Vacuum behind vent too",
        },
    )
    assert recurring.status_code == 201
    rec_data = recurring.json()
    assert rec_data["assigned_to_name"] == "Sam"
    assert rec_data["due_status"] == "overdue"
    assert rec_data["days_until_due"] == -2

    # Create one-time chore due today
    one_time = client.post(
        "/api/chores",
        headers=headers,
        json={
            "title": "Assemble high chair",
            "category": "Baby Care",
            "due_date": today_str,
        },
    ).json()
    assert one_time["due_status"] == "today"
    assert one_time["frequency_days"] is None

    # Filter by assigned_to and status_filter
    sam_chores = client.get(f"/api/chores?assigned_to={partner['id']}&status_filter=overdue", headers=headers).json()
    assert len(sam_chores) == 1
    assert sam_chores[0]["id"] == rec_data["id"]

    # Update chore
    patched = client.patch(
        f"/api/chores/{rec_data['id']}",
        headers=headers,
        json={"notes": "Check exhaust hose", "frequency_days": 7},
    )
    assert patched.status_code == 200
    assert patched.json()["frequency_days"] == 7
    assert patched.json()["notes"] == "Check exhaust hose"

    # Complete recurring chore -> advances due_date by frequency_days from today & logs activity
    completed = client.post(f"/api/chores/{rec_data['id']}/complete", headers=headers)
    assert completed.status_code == 200
    comp_data = completed.json()
    assert comp_data["due_date"] == (date.today() + timedelta(days=7)).isoformat()
    assert comp_data["due_status"] == "ok"
    assert comp_data["last_completed_by_name"] == "Alex"
    assert comp_data["last_completed_at"] is not None

    # Verify activity log recorded action="completed"
    activities = client.get("/api/inventory/activity?limit=10", headers=headers).json()
    assert any(a["action"] == "completed" and a["item_name"] == "Clean dryer lint trap" for a in activities)

    # Complete one-time chore -> clears due_date
    comp_once = client.post(f"/api/chores/{one_time['id']}/complete", headers=headers).json()
    assert comp_once["due_date"] is None
    assert comp_once["due_status"] == "none"

    # Delete chore -> 204
    deleted = client.delete(f"/api/chores/{one_time['id']}", headers=headers)
    assert deleted.status_code == 204


def test_updated_backup_includes_prices_barcodes_and_chores(client: TestClient):
    headers = _setup_admin(client, seed_starter=False)

    client.post(
        "/api/inventory/items",
        headers=headers,
        json={
            "name": "Espresso Beans",
            "brand": "Lavazza",
            "estimated_price": 15.75,
            "barcode": "8000070020573",
        },
    )
    client.post(
        "/api/chores",
        headers=headers,
        json={
            "title": "Descale espresso machine",
            "category": "Kitchen",
            "frequency_days": 30,
            "due_date": (date.today() + timedelta(days=5)).isoformat(),
        },
    )

    csv_resp = client.get("/api/backup/csv", headers=headers)
    assert csv_resp.status_code == 200
    assert "Estimated Price" in csv_resp.text
    assert "Barcode" in csv_resp.text
    assert "15.75" in csv_resp.text
    assert "8000070020573" in csv_resp.text

    json_resp = client.get("/api/backup/json", headers=headers)
    assert json_resp.status_code == 200
    backup = json_resp.json()
    assert backup["items"][0]["estimated_price"] == 15.75
    assert backup["items"][0]["barcode"] == "8000070020573"
    assert len(backup["chores"]) == 1
    assert backup["chores"][0]["title"] == "Descale espresso machine"

    # Re-import JSON backup and verify items + chores restored with new fields
    imp = client.post("/api/backup/json", headers=headers, json=backup)
    assert imp.status_code == 200
    assert imp.json()["imported_items"] == 1
    assert imp.json()["imported_chores"] == 1

    items = client.get("/api/inventory/items", headers=headers).json()
    assert len(items) == 2
    assert all(i["estimated_price"] == 15.75 and i["barcode"] == "8000070020573" for i in items)

    chores = client.get("/api/chores", headers=headers).json()
    assert len(chores) == 2
    assert all(c["title"] == "Descale espresso machine" and c["frequency_days"] == 30 for c in chores)

