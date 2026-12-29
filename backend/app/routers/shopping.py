"""Auto-generated and manual shopping list routes with one-tap restock, budget estimates, and purchase history."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Response, status

from .. import auth, database, models
from .inventory import ITEM_SELECT_SQL, _fmt_qty, enrich_item

router = APIRouter(prefix="/api/shopping", tags=["shopping"])

EXTRA_SELECT_SQL = """
SELECT
    e.*,
    c.name AS category_name,
    c.color AS category_color,
    s.name AS store_name,
    u.display_name AS added_by_name
FROM shopping_extras e
LEFT JOIN categories c ON c.id = e.category_id
LEFT JOIN stores s ON s.id = e.store_id
LEFT JOIN users u ON u.id = e.added_by
"""


def _enrich_extra(row) -> dict[str, Any]:
    extra = dict(row)
    extra["checked"] = bool(extra["checked"])
    price = extra.get("estimated_price")
    extra["estimated_price"] = round(float(price), 2) if price is not None else None
    extra["estimated_line_cost"] = (
        round(float(extra["quantity"]) * float(price), 2) if price else None
    )
    return extra


def _record_purchase(
    conn,
    *,
    item_id: int | None,
    item_name: str,
    store_name: str | None,
    quantity: float,
    unit: str,
    unit_price: float | None,
    user: dict[str, Any],
    purchased_at: str,
) -> None:
    clean_unit_price = round(float(unit_price), 2) if unit_price is not None else None
    total_cost = round(float(quantity) * clean_unit_price, 2) if clean_unit_price is not None else None
    conn.execute(
        """
        INSERT INTO purchase_history (
            item_id, item_name, store_name, quantity, unit,
            unit_price, total_cost, purchased_by, purchased_by_name, purchased_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            item_id,
            item_name,
            (store_name or "").strip() or "Any Store",
            quantity,
            unit,
            clean_unit_price,
            total_cost,
            user["id"],
            user["display_name"],
            purchased_at,
        ),
    )


@router.get("")
def get_shopping_list(
    store_id: int | None = Query(default=None),
    _: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    with database.get_conn() as conn:
        item_sql = ITEM_SELECT_SQL + " WHERE (i.quantity <= i.min_quantity OR i.force_shopping = 1)"
        item_params: list[Any] = []
        if store_id is not None:
            item_sql += " AND i.store_id = ?"
            item_params.append(store_id)
        item_sql += " ORDER BY COALESCE(s.name, 'zzz') ASC, LOWER(i.name) ASC"
        inv_rows = conn.execute(item_sql, item_params).fetchall()

        extra_sql = EXTRA_SELECT_SQL
        extra_params: list[Any] = []
        if store_id is not None:
            extra_sql += " WHERE e.store_id = ?"
            extra_params.append(store_id)
        extra_sql += " ORDER BY e.checked ASC, e.id DESC"
        extra_rows = conn.execute(extra_sql, extra_params).fetchall()

    auto_items: list[dict[str, Any]] = []
    store_totals: dict[str, float] = {}
    estimated_total = 0.0

    for r in inv_rows:
        item = enrich_item(r)
        price = item.get("estimated_price")
        line_cost = round(float(item["suggested_buy_qty"]) * float(price), 2) if price else None
        item["estimated_line_cost"] = line_cost
        auto_items.append(item)
        if line_cost is not None:
            store_label = item.get("store_name") or "Any Store"
            store_totals[store_label] = round(store_totals.get(store_label, 0.0) + line_cost, 2)
            estimated_total += line_cost

    extras: list[dict[str, Any]] = []
    for r in extra_rows:
        extra = _enrich_extra(r)
        extras.append(extra)
        if not extra["checked"] and extra["estimated_line_cost"] is not None:
            store_label = extra.get("store_name") or "Any Store"
            store_totals[store_label] = round(
                store_totals.get(store_label, 0.0) + extra["estimated_line_cost"], 2
            )
            estimated_total += extra["estimated_line_cost"]

    return {
        "inventory_items": auto_items,
        "extra_items": extras,
        "total_needed": len(auto_items) + sum(1 for e in extras if not e["checked"]),
        "estimated_total": round(estimated_total, 2),
        "store_totals": store_totals,
    }


@router.get("/spend-summary")
def spend_summary(_: dict[str, Any] = Depends(auth.get_current_user)) -> dict[str, Any]:
    cutoff = (datetime.now(timezone.utc) - timedelta(days=30)).replace(microsecond=0).isoformat()
    with database.get_conn() as conn:
        totals_row = conn.execute(
            """
            SELECT
                COALESCE(SUM(COALESCE(total_cost, 0)), 0) AS total_30d,
                COUNT(*) AS purchase_count_30d
            FROM purchase_history
            WHERE purchased_at >= ?
            """,
            (cutoff,),
        ).fetchone()

        by_store_rows = conn.execute(
            """
            SELECT
                CASE WHEN store_name IS NULL OR store_name = '' THEN 'Any Store' ELSE store_name END AS store_name,
                ROUND(SUM(COALESCE(total_cost, 0)), 2) AS total
            FROM purchase_history
            WHERE purchased_at >= ?
            GROUP BY CASE WHEN store_name IS NULL OR store_name = '' THEN 'Any Store' ELSE store_name END
            HAVING SUM(COALESCE(total_cost, 0)) > 0
            ORDER BY total DESC, store_name ASC
            """,
            (cutoff,),
        ).fetchall()

        recent_rows = conn.execute(
            """
            SELECT *
            FROM purchase_history
            ORDER BY id DESC
            LIMIT 20
            """
        ).fetchall()

    return {
        "total_30d": round(float(totals_row["total_30d"] or 0.0), 2),
        "purchase_count_30d": int(totals_row["purchase_count_30d"] or 0),
        "by_store": [
            {"store_name": r["store_name"], "total": round(float(r["total"] or 0.0), 2)}
            for r in by_store_rows
        ],
        "recent_purchases": [dict(r) for r in recent_rows],
    }


@router.post("/extras", status_code=status.HTTP_201_CREATED)
def add_extra_item(
    payload: models.ShoppingExtraCreate,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    now = database.utc_now_iso()
    est_price = round(float(payload.estimated_price), 2) if payload.estimated_price is not None else None
    with database.get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO shopping_extras (
                name, quantity, unit, category_id, store_id, notes, checked, estimated_price, added_by, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
            """,
            (
                payload.name.strip(),
                payload.quantity,
                payload.unit.strip() or "pcs",
                payload.category_id,
                payload.store_id,
                payload.notes.strip(),
                est_price,
                user["id"],
                now,
            ),
        )
        extra_id = int(cur.lastrowid)
        database.log_activity(
            conn,
            user_id=user["id"],
            user_name=user["display_name"],
            action="shopping_added",
            item_name=payload.name.strip(),
            details=f"Added one-off item ({_fmt_qty(payload.quantity)} {payload.unit.strip() or 'pcs'}) to shopping list",
        )
        row = conn.execute(EXTRA_SELECT_SQL + " WHERE e.id = ?", (extra_id,)).fetchone()
    return _enrich_extra(row)


@router.patch("/extras/{extra_id}/toggle")
def toggle_extra_item(
    extra_id: int,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    with database.get_conn() as conn:
        row = conn.execute("SELECT * FROM shopping_extras WHERE id = ?", (extra_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shopping item not found")
        new_checked = 0 if row["checked"] else 1
        conn.execute("UPDATE shopping_extras SET checked = ? WHERE id = ?", (new_checked, extra_id))
        if new_checked:
            database.log_activity(
                conn,
                user_id=user["id"],
                user_name=user["display_name"],
                action="shopping_bought",
                item_name=row["name"],
                details=f"Checked off one-off item ({_fmt_qty(row['quantity'])} {row['unit']})",
            )
        updated = conn.execute(EXTRA_SELECT_SQL + " WHERE e.id = ?", (extra_id,)).fetchone()
    return _enrich_extra(updated)


@router.delete("/extras/{extra_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_extra_item(
    extra_id: int,
    _: dict[str, Any] = Depends(auth.get_current_user),
) -> Response:
    with database.get_conn() as conn:
        cur = conn.execute("DELETE FROM shopping_extras WHERE id = ?", (extra_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shopping item not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _purchase_inventory_item_in_tx(
    conn,
    item_id: int,
    user: dict[str, Any],
    purchased_quantity: float | None,
    new_expiry_date: str | None,
    unit_price: float | None = None,
) -> dict[str, Any]:
    existing = conn.execute(ITEM_SELECT_SQL + " WHERE i.id = ?", (item_id,)).fetchone()
    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Inventory item {item_id} not found")

    old_qty = float(existing["quantity"])
    target_qty = float(existing["target_quantity"])
    add_qty = purchased_quantity if purchased_quantity is not None else max(1.0, round(target_qty - old_qty, 2))
    new_qty = round(old_qty + add_qty, 2)
    now = database.utc_now_iso()

    expiry_val = new_expiry_date if new_expiry_date is not None else existing["expiry_date"]
    effective_price = unit_price if unit_price is not None else existing["estimated_price"]

    conn.execute(
        """
        UPDATE items
        SET quantity = ?, force_shopping = 0, expiry_date = ?, updated_by = ?, updated_at = ?
        WHERE id = ?
        """,
        (new_qty, expiry_val, user["id"], now, item_id),
    )

    _record_purchase(
        conn,
        item_id=item_id,
        item_name=existing["name"],
        store_name=existing["store_name"],
        quantity=add_qty,
        unit=existing["unit"],
        unit_price=effective_price,
        user=user,
        purchased_at=now,
    )

    detail = f"Bought +{_fmt_qty(add_qty)} ({_fmt_qty(old_qty)} → {_fmt_qty(new_qty)} {existing['unit']})"
    if effective_price is not None:
        detail += f" · ${round(add_qty * float(effective_price), 2):.2f}"
    if new_expiry_date:
        detail += f" · Expiry {new_expiry_date}"

    database.log_activity(
        conn,
        user_id=user["id"],
        user_name=user["display_name"],
        action="restocked",
        item_id=item_id,
        item_name=existing["name"],
        details=detail,
    )
    row = conn.execute(ITEM_SELECT_SQL + " WHERE i.id = ?", (item_id,)).fetchone()
    return enrich_item(row)


@router.post("/purchase/{item_id}")
def purchase_inventory_item(
    item_id: int,
    payload: models.PurchaseInventoryItemRequest = Body(default_factory=models.PurchaseInventoryItemRequest),
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    exp_str = payload.new_expiry_date.isoformat() if payload.new_expiry_date else None
    with database.get_conn() as conn:
        return _purchase_inventory_item_in_tx(
            conn,
            item_id,
            user,
            payload.purchased_quantity,
            exp_str,
            payload.unit_price,
        )


@router.post("/batch-purchase")
def batch_purchase(
    payload: models.BatchPurchaseRequest,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    restocked_items: list[dict[str, Any]] = []
    completed_extras: list[int] = []

    with database.get_conn() as conn:
        for entry in payload.entries:
            if entry.kind == "inventory":
                exp_str = entry.new_expiry_date.isoformat() if entry.new_expiry_date else None
                item = _purchase_inventory_item_in_tx(
                    conn,
                    entry.id,
                    user,
                    entry.purchased_quantity,
                    exp_str,
                    entry.unit_price,
                )
                restocked_items.append(item)
            elif entry.kind == "extra":
                row = conn.execute(EXTRA_SELECT_SQL + " WHERE e.id = ?", (entry.id,)).fetchone()
                if row is not None:
                    now = database.utc_now_iso()
                    qty = entry.purchased_quantity if entry.purchased_quantity is not None else float(row["quantity"])
                    effective_price = entry.unit_price if entry.unit_price is not None else row["estimated_price"]
                    _record_purchase(
                        conn,
                        item_id=None,
                        item_name=row["name"],
                        store_name=row["store_name"],
                        quantity=qty,
                        unit=row["unit"],
                        unit_price=effective_price,
                        user=user,
                        purchased_at=now,
                    )
                    conn.execute("DELETE FROM shopping_extras WHERE id = ?", (entry.id,))
                    database.log_activity(
                        conn,
                        user_id=user["id"],
                        user_name=user["display_name"],
                        action="shopping_bought",
                        item_name=row["name"],
                        details=f"Purchased one-off item ({_fmt_qty(qty)} {row['unit']})",
                    )
                    completed_extras.append(entry.id)

    return {
        "restocked_count": len(restocked_items),
        "completed_extras_count": len(completed_extras),
        "items": restocked_items,
    }

