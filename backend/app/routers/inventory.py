"""Household inventory, categories, storage locations, preferred stores, and activity log routes."""

from __future__ import annotations

import json
import sqlite3
import urllib.parse
import urllib.request
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from .. import auth, config, database, models
from .chores import get_chore_counts

router = APIRouter(prefix="/api/inventory", tags=["inventory"])

ITEM_SELECT_SQL = """
SELECT
    i.*,
    c.name AS category_name,
    c.color AS category_color,
    c.icon AS category_icon,
    l.name AS location_name,
    s.name AS store_name,
    u.display_name AS updated_by_name,
    u.avatar_color AS updated_by_color
FROM items i
LEFT JOIN categories c ON c.id = i.category_id
LEFT JOIN locations l ON l.id = i.location_id
LEFT JOIN stores s ON s.id = i.store_id
LEFT JOIN users u ON u.id = i.updated_by
"""


def enrich_item(row: sqlite3.Row) -> dict[str, Any]:
    item = dict(row)
    qty = float(item["quantity"])
    min_qty = float(item["min_quantity"])
    target_qty = float(item["target_quantity"])
    force_shopping = bool(item["force_shopping"])

    if qty <= 0:
        stock_status = "out"
    elif qty <= min_qty:
        stock_status = "low"
    else:
        stock_status = "ok"

    needs_restock = (qty <= min_qty) or force_shopping
    suggested_buy = max(1.0, round(target_qty - qty, 2)) if needs_restock else 0.0
    if suggested_buy.is_integer():
        suggested_buy = int(suggested_buy)

    days_until_expiry: int | None = None
    expiry_status = "none"
    if item["expiry_date"]:
        try:
            exp = date.fromisoformat(item["expiry_date"])
            days_until_expiry = (exp - date.today()).days
            if days_until_expiry < 0:
                expiry_status = "expired"
            elif days_until_expiry <= config.EXPIRING_SOON_DAYS:
                expiry_status = "soon"
            else:
                expiry_status = "ok"
        except ValueError:
            expiry_status = "none"

    est_price = item.get("estimated_price")
    item["estimated_price"] = round(float(est_price), 2) if est_price is not None else None
    item["barcode"] = str(item.get("barcode") or "")
    item["force_shopping"] = force_shopping
    item["stock_status"] = stock_status
    item["needs_restock"] = needs_restock
    item["suggested_buy_qty"] = suggested_buy
    item["days_until_expiry"] = days_until_expiry
    item["expiry_status"] = expiry_status
    return item


def _fmt_qty(val: float) -> str:
    return str(int(val)) if float(val).is_integer() else f"{val:g}"


def _infer_unit_from_off(product: dict[str, Any]) -> str:
    raw = f"{product.get('packaging') or ''} {product.get('quantity') or ''}".lower()
    for unit in ("bottle", "carton", "can", "box", "bag", "pack", "jar", "tub", "tube", "tin", "roll", "pouch"):
        if unit in raw:
            return unit
    return "pcs"


def _infer_category_name(source: str, product: dict[str, Any]) -> str:
    tags = " ".join(
        [
            str(product.get("categories") or ""),
            " ".join(product.get("categories_tags") or []) if isinstance(product.get("categories_tags"), list) else "",
            str(product.get("product_name") or ""),
        ]
    ).lower()

    if any(k in tags for k in ("baby", "infant", "diaper", "nappy", "formula", "wipes", "toddler")):
        return "Baby Items"
    if any(k in tags for k in ("medicine", "ibuprofen", "paracetamol", "vitamin", "pharmacy", "bandage", "first aid")):
        return "Medicine & First Aid"
    if any(k in tags for k in ("detergent", "dishwash", "bleach", "cleaner", "laundry", "softener", "disinfect")):
        return "Cleaning & Laundry"
    if any(k in tags for k in ("pet", "dog food", "cat food", "litter")):
        return "Pet Supplies"
    if source == "openbeautyfacts" or any(
        k in tags for k in ("shampoo", "soap", "toothpaste", "lotion", "body wash", "deodorant", "cleanser", "toilet paper", "tissue")
    ):
        return "Toiletries"
    if source == "openproductsfacts":
        return "Household Staples"
    return "Groceries"


OPEN_FACTS_PROVIDERS = [
    ("openfoodfacts", "https://world.openfoodfacts.org/api/v2/product/{code}.json"),
    ("openbeautyfacts", "https://world.openbeautyfacts.org/api/v2/product/{code}.json"),
    ("openproductsfacts", "https://world.openproductsfacts.org/api/v2/product/{code}.json"),
]


def _lookup_openfoodfacts(code: str) -> dict[str, str] | None:
    """Query Open Food Facts, Open Beauty Facts, and Open Products Facts for product metadata."""
    encoded = urllib.parse.quote(code, safe="")
    for source_name, url_template in OPEN_FACTS_PROVIDERS:
        url = url_template.format(code=encoded)
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "HearthHousehold/1.0 (+https://github.com/dedhack/Hearth)",
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=3.5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except Exception:
            continue

        if data.get("status") != 1 or not isinstance(data.get("product"), dict):
            continue

        product = data["product"]
        name = str(
            product.get("product_name")
            or product.get("product_name_en")
            or product.get("generic_name")
            or ""
        ).strip()
        if not name:
            continue

        brands_raw = str(product.get("brands") or "").strip()
        brand = brands_raw.split(",")[0].strip() if brands_raw else ""
        unit = _infer_unit_from_off(product)
        package_size = str(product.get("quantity") or "").strip()[:64]
        image_url = str(
            product.get("image_front_small_url")
            or product.get("image_small_url")
            or product.get("image_url")
            or ""
        ).strip()[:500]
        suggested_category = _infer_category_name(source_name, product)
        return {
            "barcode": code,
            "name": name[:120],
            "brand": brand[:80],
            "unit": unit,
            "package_size": package_size,
            "suggested_category": suggested_category,
            "image_url": image_url,
            "source": source_name,
        }
    return None


def _upsert_barcode_catalog(
    conn: sqlite3.Connection,
    *,
    barcode: str,
    name: str,
    brand: str = "",
    unit: str = "pcs",
    package_size: str = "",
    suggested_category: str = "",
    image_url: str = "",
    source: str = "manual",
) -> None:
    cleaned = barcode.strip()
    if not cleaned or not name.strip():
        return
    now = database.utc_now_iso()
    conn.execute(
        """
        INSERT INTO barcode_catalog (
            barcode, name, brand, unit, package_size, suggested_category, image_url, source, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(barcode) DO UPDATE SET
            name = excluded.name,
            brand = CASE WHEN excluded.brand != '' THEN excluded.brand ELSE barcode_catalog.brand END,
            unit = CASE WHEN excluded.unit != '' THEN excluded.unit ELSE barcode_catalog.unit END,
            package_size = CASE WHEN excluded.package_size != '' THEN excluded.package_size ELSE barcode_catalog.package_size END,
            suggested_category = CASE WHEN excluded.suggested_category != '' THEN excluded.suggested_category ELSE barcode_catalog.suggested_category END,
            image_url = CASE WHEN excluded.image_url != '' THEN excluded.image_url ELSE barcode_catalog.image_url END,
            source = excluded.source,
            updated_at = excluded.updated_at
        """,
        (
            cleaned,
            name.strip()[:120],
            brand.strip()[:80],
            (unit.strip() or "pcs")[:24],
            package_size.strip()[:64],
            suggested_category.strip()[:50],
            image_url.strip()[:500],
            source,
            now,
            now,
        ),
    )


def _match_category_id(conn: sqlite3.Connection, category_name: str) -> int | None:
    if not category_name:
        return None
    row = conn.execute(
        "SELECT id FROM categories WHERE LOWER(name) = LOWER(?) LIMIT 1",
        (category_name.strip(),),
    ).fetchone()
    return int(row["id"]) if row is not None else None


@router.get("/barcode/{code}")
def lookup_barcode(
    code: str,
    _: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    cleaned = code.strip()
    if not cleaned:
        return {"found": False, "source": "none", "suggestion": None}

    with database.get_conn() as conn:
        row = conn.execute(
            ITEM_SELECT_SQL + " WHERE i.barcode = ? AND i.barcode != '' LIMIT 1",
            (cleaned,),
        ).fetchone()
        if row is not None:
            return {"found": True, "source": "local", "item": enrich_item(row)}

        cat_row = conn.execute(
            "SELECT * FROM barcode_catalog WHERE barcode = ? LIMIT 1",
            (cleaned,),
        ).fetchone()
        if cat_row is not None:
            suggestion = dict(cat_row)
            suggestion["suggested_category_id"] = _match_category_id(conn, suggestion.get("suggested_category", ""))
            return {"found": True, "source": "catalog", "suggestion": suggestion}

    try:
        external = _lookup_openfoodfacts(cleaned)
        if external is not None:
            source_name = external.get("source") or "openfoodfacts"
            with database.get_conn() as conn:
                _upsert_barcode_catalog(
                    conn,
                    barcode=cleaned,
                    name=external["name"],
                    brand=external.get("brand", ""),
                    unit=external.get("unit", "pcs"),
                    package_size=external.get("package_size", ""),
                    suggested_category=external.get("suggested_category", ""),
                    image_url=external.get("image_url", ""),
                    source=source_name,
                )
                external["suggested_category_id"] = _match_category_id(
                    conn, external.get("suggested_category", "")
                )
            return {"found": True, "source": source_name, "suggestion": external}
    except Exception:
        pass

    return {"found": False, "source": "none", "suggestion": None}


@router.get("/barcode-catalog")
def list_barcode_catalog(
    limit: int = Query(default=100, ge=1, le=500),
    _: dict[str, Any] = Depends(auth.get_current_user),
) -> list[dict[str, Any]]:
    with database.get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM barcode_catalog ORDER BY updated_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


@router.get("/summary")
def inventory_summary(_: dict[str, Any] = Depends(auth.get_current_user)) -> dict[str, Any]:
    with database.get_conn() as conn:
        rows = conn.execute(ITEM_SELECT_SQL).fetchall()
        extras_count = conn.execute("SELECT COUNT(*) FROM shopping_extras WHERE checked = 0").fetchone()[0]
        chore_counts = get_chore_counts(conn)

    items = [enrich_item(r) for r in rows]
    total_items = len(items)
    out_of_stock = sum(1 for i in items if i["stock_status"] == "out")
    low_stock = sum(1 for i in items if i["stock_status"] == "low")
    needs_restock = sum(1 for i in items if i["needs_restock"])
    expired = sum(1 for i in items if i["expiry_status"] == "expired")
    expiring_soon = sum(1 for i in items if i["expiry_status"] == "soon")

    return {
        "total_items": total_items,
        "out_of_stock": out_of_stock,
        "low_stock": low_stock,
        "to_buy_count": needs_restock + extras_count,
        "expired": expired,
        "expiring_soon": expiring_soon,
        "overdue_chores": chore_counts["overdue"],
        "due_today_chores": chore_counts["due_today"],
    }


@router.get("/items")
def list_items(
    search: str | None = Query(default=None),
    category_id: int | None = Query(default=None),
    location_id: int | None = Query(default=None),
    store_id: int | None = Query(default=None),
    status_filter: str | None = Query(default=None),
    sort: str = Query(default="name"),
    _: dict[str, Any] = Depends(auth.get_current_user),
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []

    if search:
        like = f"%{search.strip()}%"
        clauses.append("(i.name LIKE ? OR i.brand LIKE ? OR i.notes LIKE ? OR i.barcode LIKE ?)")
        params.extend([like, like, like, like])
    if category_id is not None:
        clauses.append("i.category_id = ?")
        params.append(category_id)
    if location_id is not None:
        clauses.append("i.location_id = ?")
        params.append(location_id)
    if store_id is not None:
        clauses.append("i.store_id = ?")
        params.append(store_id)

    sql = ITEM_SELECT_SQL
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)

    order_map = {
        "name": "LOWER(i.name) ASC",
        "updated": "i.updated_at DESC",
        "quantity_asc": "i.quantity ASC, LOWER(i.name) ASC",
        "expiry": "CASE WHEN i.expiry_date IS NULL THEN 1 ELSE 0 END, i.expiry_date ASC, LOWER(i.name) ASC",
    }
    sql += " ORDER BY " + order_map.get(sort, "LOWER(i.name) ASC")

    with database.get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()

    items = [enrich_item(r) for r in rows]

    if status_filter == "low":
        items = [i for i in items if i["stock_status"] in ("low", "out")]
    elif status_filter == "out":
        items = [i for i in items if i["stock_status"] == "out"]
    elif status_filter == "expiring":
        items = [i for i in items if i["expiry_status"] in ("expired", "soon")]
    elif status_filter == "to_buy":
        items = [i for i in items if i["needs_restock"]]

    return items


@router.post("/items", status_code=status.HTTP_201_CREATED)
def create_item(
    payload: models.ItemCreate,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    now = database.utc_now_iso()
    exp_str = payload.expiry_date.isoformat() if payload.expiry_date else None
    est_price = round(float(payload.estimated_price), 2) if payload.estimated_price is not None else None
    barcode = payload.barcode.strip()
    package_size = payload.package_size.strip()
    image_url = payload.image_url.strip()
    with database.get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO items (
                name, brand, category_id, location_id, store_id,
                quantity, unit, min_quantity, target_quantity,
                expiry_date, notes, force_shopping, estimated_price, barcode,
                package_size, image_url, updated_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.name.strip(),
                payload.brand.strip(),
                payload.category_id,
                payload.location_id,
                payload.store_id,
                payload.quantity,
                payload.unit.strip() or "pcs",
                payload.min_quantity,
                payload.target_quantity,
                exp_str,
                payload.notes.strip(),
                1 if payload.force_shopping else 0,
                est_price,
                barcode,
                package_size,
                image_url,
                user["id"],
                now,
                now,
            ),
        )
        item_id = int(cur.lastrowid)
        row = conn.execute(ITEM_SELECT_SQL + " WHERE i.id = ?", (item_id,)).fetchone()
        if barcode:
            _upsert_barcode_catalog(
                conn,
                barcode=barcode,
                name=row["name"],
                brand=row["brand"],
                unit=row["unit"],
                package_size=row["package_size"],
                suggested_category=row["category_name"] or "",
                image_url=row["image_url"],
                source="manual",
            )
        database.log_activity(
            conn,
            user_id=user["id"],
            user_name=user["display_name"],
            action="created",
            item_id=item_id,
            item_name=payload.name.strip(),
            details=f"Initial stock: {_fmt_qty(payload.quantity)} {payload.unit.strip() or 'pcs'}",
        )
    return enrich_item(row)


@router.patch("/items/{item_id}")
def update_item(
    item_id: int,
    payload: models.ItemUpdate,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    with database.get_conn() as conn:
        existing = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
        if existing is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")

        data = payload.model_dump(exclude_unset=True)
        clear_expiry = data.pop("clear_expiry_date", False)
        clear_price = data.pop("clear_estimated_price", False)

        updates: dict[str, Any] = {}
        for field in (
            "name",
            "brand",
            "category_id",
            "location_id",
            "store_id",
            "quantity",
            "unit",
            "min_quantity",
            "target_quantity",
            "notes",
            "barcode",
            "package_size",
            "image_url",
        ):
            if field in data:
                val = data[field]
                if isinstance(val, str):
                    val = val.strip()
                elif field in ("barcode", "package_size", "image_url") and val is None:
                    val = ""
                updates[field] = val

        if clear_price:
            updates["estimated_price"] = None
        elif "estimated_price" in data:
            updates["estimated_price"] = (
                round(float(data["estimated_price"]), 2) if data["estimated_price"] is not None else None
            )

        if "force_shopping" in data:
            updates["force_shopping"] = 1 if data["force_shopping"] else 0

        if clear_expiry:
            updates["expiry_date"] = None
        elif "expiry_date" in data:
            updates["expiry_date"] = data["expiry_date"].isoformat() if data["expiry_date"] else None

        updates["updated_by"] = user["id"]
        updates["updated_at"] = database.utc_now_iso()

        set_clause = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(
            f"UPDATE items SET {set_clause} WHERE id = ?",
            [*updates.values(), item_id],
        )

        item_name = updates.get("name", existing["name"])
        detail_parts = []
        if "quantity" in updates and updates["quantity"] != existing["quantity"]:
            unit = updates.get("unit", existing["unit"])
            detail_parts.append(
                f"Stock {_fmt_qty(existing['quantity'])} → {_fmt_qty(updates['quantity'])} {unit}"
            )
        if "expiry_date" in updates and updates["expiry_date"] != existing["expiry_date"]:
            detail_parts.append(f"Expiry set to {updates['expiry_date'] or 'none'}")
        if not detail_parts:
            detail_parts.append("Updated item details")

        database.log_activity(
            conn,
            user_id=user["id"],
            user_name=user["display_name"],
            action="updated",
            item_id=item_id,
            item_name=item_name,
            details=" · ".join(detail_parts),
        )
        row = conn.execute(ITEM_SELECT_SQL + " WHERE i.id = ?", (item_id,)).fetchone()
        if row["barcode"]:
            _upsert_barcode_catalog(
                conn,
                barcode=row["barcode"],
                name=row["name"],
                brand=row["brand"],
                unit=row["unit"],
                package_size=row["package_size"],
                suggested_category=row["category_name"] or "",
                image_url=row["image_url"],
                source="manual",
            )
    return enrich_item(row)


@router.post("/items/{item_id}/adjust")
def adjust_stock(
    item_id: int,
    payload: models.AdjustStockRequest,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    with database.get_conn() as conn:
        existing = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
        if existing is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")

        old_qty = float(existing["quantity"])
        new_qty = max(0.0, round(old_qty + payload.delta, 2))
        now = database.utc_now_iso()
        # Clear manual shopping flag if user manually increased stock above min_quantity
        force_shopping = int(existing["force_shopping"])
        if payload.delta > 0 and new_qty > float(existing["min_quantity"]):
            force_shopping = 0

        conn.execute(
            "UPDATE items SET quantity = ?, force_shopping = ?, updated_by = ?, updated_at = ? WHERE id = ?",
            (new_qty, force_shopping, user["id"], now, item_id),
        )
        sign = "+" if payload.delta >= 0 else ""
        database.log_activity(
            conn,
            user_id=user["id"],
            user_name=user["display_name"],
            action="adjusted",
            item_id=item_id,
            item_name=existing["name"],
            details=f"{sign}{_fmt_qty(payload.delta)} ({_fmt_qty(old_qty)} → {_fmt_qty(new_qty)} {existing['unit']})",
        )
        row = conn.execute(ITEM_SELECT_SQL + " WHERE i.id = ?", (item_id,)).fetchone()
    return enrich_item(row)


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_item(
    item_id: int,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> Response:
    with database.get_conn() as conn:
        existing = conn.execute("SELECT id, name FROM items WHERE id = ?", (item_id,)).fetchone()
        if existing is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
        conn.execute("DELETE FROM items WHERE id = ?", (item_id,))
        database.log_activity(
            conn,
            user_id=user["id"],
            user_name=user["display_name"],
            action="deleted",
            item_id=item_id,
            item_name=existing["name"],
            details="Removed from household inventory",
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Taxonomy: Categories, Locations, Stores ---


@router.get("/meta")
def get_taxonomy(_: dict[str, Any] = Depends(auth.get_current_user)) -> dict[str, Any]:
    with database.get_conn() as conn:
        categories = [
            dict(r)
            for r in conn.execute("SELECT * FROM categories ORDER BY sort_order ASC, LOWER(name) ASC").fetchall()
        ]
        locations = [
            dict(r)
            for r in conn.execute("SELECT * FROM locations ORDER BY sort_order ASC, LOWER(name) ASC").fetchall()
        ]
        stores = [
            dict(r)
            for r in conn.execute("SELECT * FROM stores ORDER BY sort_order ASC, LOWER(name) ASC").fetchall()
        ]
    return {"categories": categories, "locations": locations, "stores": stores}


@router.post("/categories", status_code=status.HTTP_201_CREATED)
def create_category(
    payload: models.CategoryIn,
    _: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    with database.get_conn() as conn:
        try:
            next_order = conn.execute("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories").fetchone()[0]
            cur = conn.execute(
                "INSERT INTO categories (name, icon, color, sort_order) VALUES (?, ?, ?, ?)",
                (payload.name.strip(), payload.icon.strip() or "package", payload.color.strip() or "#2F6B56", next_order),
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Category already exists") from exc
        row = conn.execute("SELECT * FROM categories WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


@router.delete("/categories/{category_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_category(category_id: int, _: dict[str, Any] = Depends(auth.get_current_user)) -> Response:
    with database.get_conn() as conn:
        cur = conn.execute("DELETE FROM categories WHERE id = ?", (category_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/locations", status_code=status.HTTP_201_CREATED)
def create_location(
    payload: models.SimpleTaxonomyIn,
    _: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    with database.get_conn() as conn:
        try:
            next_order = conn.execute("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM locations").fetchone()[0]
            cur = conn.execute(
                "INSERT INTO locations (name, sort_order) VALUES (?, ?)",
                (payload.name.strip(), next_order),
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Location already exists") from exc
        row = conn.execute("SELECT * FROM locations WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


@router.delete("/locations/{location_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_location(location_id: int, _: dict[str, Any] = Depends(auth.get_current_user)) -> Response:
    with database.get_conn() as conn:
        cur = conn.execute("DELETE FROM locations WHERE id = ?", (location_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Location not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/stores", status_code=status.HTTP_201_CREATED)
def create_store(
    payload: models.SimpleTaxonomyIn,
    _: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    with database.get_conn() as conn:
        try:
            next_order = conn.execute("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM stores").fetchone()[0]
            cur = conn.execute(
                "INSERT INTO stores (name, sort_order) VALUES (?, ?)",
                (payload.name.strip(), next_order),
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Store already exists") from exc
        row = conn.execute("SELECT * FROM stores WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


@router.delete("/stores/{store_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_store(store_id: int, _: dict[str, Any] = Depends(auth.get_current_user)) -> Response:
    with database.get_conn() as conn:
        cur = conn.execute("DELETE FROM stores WHERE id = ?", (store_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Store not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/activity")
def list_activity(
    limit: int = Query(default=40, ge=1, le=200),
    _: dict[str, Any] = Depends(auth.get_current_user),
) -> list[dict[str, Any]]:
    with database.get_conn() as conn:
        rows = conn.execute(
            """
            SELECT a.*, u.avatar_color
            FROM activity_log a
            LEFT JOIN users u ON u.id = a.user_id
            ORDER BY a.id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]
