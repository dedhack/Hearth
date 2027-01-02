"""CSV and JSON export/import backup endpoints for self-hosted NAS backups."""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response, status

from .. import auth, database
from .inventory import ITEM_SELECT_SQL, enrich_item

router = APIRouter(prefix="/api/backup", tags=["backup"])


@router.get("/csv")
def export_inventory_csv(_: dict[str, Any] = Depends(auth.get_current_user)) -> Response:
    with database.get_conn() as conn:
        rows = conn.execute(ITEM_SELECT_SQL + " ORDER BY LOWER(i.name) ASC").fetchall()

    items = [enrich_item(r) for r in rows]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Name",
            "Brand",
            "Barcode",
            "Category",
            "Location",
            "Preferred Store",
            "Quantity",
            "Unit",
            "Min Stock",
            "Target Stock",
            "Estimated Price",
            "Stock Status",
            "Suggested Buy Qty",
            "Expiry Date",
            "Expiry Status",
            "Notes",
            "Last Updated By",
            "Updated At",
        ]
    )
    for item in items:
        writer.writerow(
            [
                item["name"],
                item["brand"],
                item["barcode"] or "",
                item["category_name"] or "",
                item["location_name"] or "",
                item["store_name"] or "",
                item["quantity"],
                item["unit"],
                item["min_quantity"],
                item["target_quantity"],
                item["estimated_price"] if item["estimated_price"] is not None else "",
                item["stock_status"],
                item["suggested_buy_qty"],
                item["expiry_date"] or "",
                item["expiry_status"],
                item["notes"],
                item["updated_by_name"] or "",
                item["updated_at"],
            ]
        )

    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="hearth-inventory-{stamp}.csv"'},
    )


@router.get("/json")
def export_backup_json(_: dict[str, Any] = Depends(auth.get_current_user)) -> Response:
    with database.get_conn() as conn:
        categories = [dict(r) for r in conn.execute("SELECT * FROM categories ORDER BY id ASC").fetchall()]
        locations = [dict(r) for r in conn.execute("SELECT * FROM locations ORDER BY id ASC").fetchall()]
        stores = [dict(r) for r in conn.execute("SELECT * FROM stores ORDER BY id ASC").fetchall()]
        items = [dict(r) for r in conn.execute(ITEM_SELECT_SQL + " ORDER BY i.id ASC").fetchall()]
        extras = [dict(r) for r in conn.execute("SELECT * FROM shopping_extras ORDER BY id ASC").fetchall()]
        chores = [
            dict(r)
            for r in conn.execute(
                """
                SELECT ch.*, au.username AS assigned_to_username, au.display_name AS assigned_to_name
                FROM chores ch
                LEFT JOIN users au ON au.id = ch.assigned_to
                ORDER BY ch.id ASC
                """
            ).fetchall()
        ]

        barcode_catalog = [
            dict(r) for r in conn.execute("SELECT * FROM barcode_catalog ORDER BY updated_at DESC").fetchall()
        ]

    payload = {
        "app": "hearth",
        "version": 1,
        "exported_at": database.utc_now_iso(),
        "categories": categories,
        "locations": locations,
        "stores": stores,
        "items": items,
        "shopping_extras": extras,
        "chores": chores,
        "barcode_catalog": barcode_catalog,
    }
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return Response(
        content=json.dumps(payload, indent=2),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="hearth-backup-{stamp}.json"'},
    )


@router.post("/json")
def import_backup_json(
    payload: dict[str, Any],
    user: dict[str, Any] = Depends(auth.require_admin),
) -> dict[str, Any]:
    if payload.get("app") != "hearth" or not isinstance(payload.get("items"), list):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid Hearth JSON backup file",
        )

    imported_items = 0
    imported_chores = 0
    now = database.utc_now_iso()

    with database.get_conn() as conn:
        for cat in payload.get("categories", []):
            name = str(cat.get("name", "")).strip()
            if name:
                conn.execute(
                    "INSERT OR IGNORE INTO categories (name, icon, color, sort_order) VALUES (?, ?, ?, ?)",
                    (name, cat.get("icon", "package"), cat.get("color", "#2F6B56"), int(cat.get("sort_order", 0))),
                )

        for loc in payload.get("locations", []):
            name = str(loc.get("name", "")).strip()
            if name:
                conn.execute(
                    "INSERT OR IGNORE INTO locations (name, sort_order) VALUES (?, ?)",
                    (name, int(loc.get("sort_order", 0))),
                )

        for st in payload.get("stores", []):
            name = str(st.get("name", "")).strip()
            if name:
                conn.execute(
                    "INSERT OR IGNORE INTO stores (name, sort_order) VALUES (?, ?)",
                    (name, int(st.get("sort_order", 0))),
                )

        cats_by_name = {r["name"].lower(): r["id"] for r in conn.execute("SELECT id, name FROM categories").fetchall()}
        locs_by_name = {r["name"].lower(): r["id"] for r in conn.execute("SELECT id, name FROM locations").fetchall()}
        stores_by_name = {r["name"].lower(): r["id"] for r in conn.execute("SELECT id, name FROM stores").fetchall()}
        user_rows = conn.execute("SELECT id, username FROM users").fetchall()
        users_by_username = {r["username"].lower(): r["id"] for r in user_rows}
        valid_user_ids = {r["id"] for r in user_rows}

        for item in payload.get("items", []):
            name = str(item.get("name", "")).strip()
            if not name:
                continue
            cat_id = cats_by_name.get(str(item.get("category_name") or "").lower())
            loc_id = locs_by_name.get(str(item.get("location_name") or "").lower())
            store_id = stores_by_name.get(str(item.get("store_name") or "").lower())

            raw_price = item.get("estimated_price")
            est_price = None
            if raw_price is not None and raw_price != "":
                try:
                    est_price = round(max(0.0, float(raw_price)), 2)
                except (TypeError, ValueError):
                    est_price = None

            barcode = str(item.get("barcode") or "").strip()

            conn.execute(
                """
                INSERT INTO items (
                    name, brand, category_id, location_id, store_id,
                    quantity, unit, min_quantity, target_quantity,
                    expiry_date, notes, force_shopping, estimated_price, barcode,
                    updated_by, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    name,
                    str(item.get("brand") or "").strip(),
                    cat_id,
                    loc_id,
                    store_id,
                    max(0.0, float(item.get("quantity", 0))),
                    str(item.get("unit") or "pcs").strip(),
                    max(0.0, float(item.get("min_quantity", 1))),
                    max(0.0, float(item.get("target_quantity", 2))),
                    item.get("expiry_date") or None,
                    str(item.get("notes") or "").strip(),
                    1 if item.get("force_shopping") else 0,
                    est_price,
                    barcode,
                    user["id"],
                    now,
                    now,
                ),
            )
            imported_items += 1

        if isinstance(payload.get("chores"), list):
            for ch in payload["chores"]:
                title = str(ch.get("title", "")).strip()
                if not title:
                    continue
                assigned_to = None
                uname = str(ch.get("assigned_to_username") or "").strip().lower()
                if uname and uname in users_by_username:
                    assigned_to = users_by_username[uname]
                elif ch.get("assigned_to") in valid_user_ids:
                    assigned_to = ch["assigned_to"]

                raw_freq = ch.get("frequency_days")
                freq_days = None
                if raw_freq is not None and raw_freq != "":
                    try:
                        parsed_freq = int(raw_freq)
                        if parsed_freq > 0:
                            freq_days = parsed_freq
                    except (TypeError, ValueError):
                        freq_days = None

                conn.execute(
                    """
                    INSERT INTO chores (
                        title, category, assigned_to, frequency_days,
                        due_date, last_completed_at, notes, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        title,
                        str(ch.get("category") or "Cleaning").strip() or "Cleaning",
                        assigned_to,
                        freq_days,
                        ch.get("due_date") or None,
                        ch.get("last_completed_at") or None,
                        str(ch.get("notes") or "").strip(),
                        str(ch.get("created_at") or now),
                    ),
                )
                imported_chores += 1

        details = f"Imported {imported_items} items"
        if imported_chores:
            details += f" and {imported_chores} chores"
        details += " from backup"

        database.log_activity(
            conn,
            user_id=user["id"],
            user_name=user["display_name"],
            action="created",
            item_name="JSON Backup Import",
            details=details,
        )

    return {"imported_items": imported_items, "imported_chores": imported_chores}
