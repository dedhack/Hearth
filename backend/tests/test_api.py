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
