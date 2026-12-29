"""Auto-generated and manual shopping list routes with one-tap restock."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from .. import auth, database, models
from .inventory import ITEM_SELECT_SQL, _fmt_qty, enrich_item

router = APIRouter(prefix="/api/shopping", tags=["shopping"])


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

        extra_sql = """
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
        extra_params: list[Any] = []
        if store_id is not None:
            extra_sql += " WHERE e.store_id = ?"
            extra_params.append(store_id)
        extra_sql += " ORDER BY e.checked ASC, e.id DESC"
        extra_rows = conn.execute(extra_sql, extra_params).fetchall()

    auto_items = [enrich_item(r) for r in inv_rows]
    extras = [
        {
            **dict(r),
            "checked": bool(r["checked"]),
        }
        for r in extra_rows
    ]

    return {
        "inventory_items": auto_items,
        "extra_items": extras,
        "total_needed": len(auto_items) + sum(1 for e in extras if not e["checked"]),
    }


@router.post("/extras", status_code=status.HTTP_201_CREATED)
def add_extra_item(
    payload: models.ShoppingExtraCreate,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    now = database.utc_now_iso()
    with database.get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO shopping_extras (name, quantity, unit, category_id, store_id, notes, checked, added_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
            """,
            (
                payload.name.strip(),
                payload.quantity,
                payload.unit.strip() or "pcs",
                payload.category_id,
                payload.store_id,
                payload.notes.strip(),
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
        row = conn.execute(
            """
            SELECT e.*, c.name AS category_name, c.color AS category_color, s.name AS store_name, u.display_name AS added_by_name
            FROM shopping_extras e
            LEFT JOIN categories c ON c.id = e.category_id
            LEFT JOIN stores s ON s.id = e.store_id
            LEFT JOIN users u ON u.id = e.added_by
            WHERE e.id = ?
            """,
            (extra_id,),
        ).fetchone()
    return {**dict(row), "checked": bool(row["checked"])}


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
        updated = conn.execute(
            """
            SELECT e.*, c.name AS category_name, c.color AS category_color, s.name AS store_name, u.display_name AS added_by_name
            FROM shopping_extras e
            LEFT JOIN categories c ON c.id = e.category_id
            LEFT JOIN stores s ON s.id = e.store_id
            LEFT JOIN users u ON u.id = e.added_by
            WHERE e.id = ?
            """,
            (extra_id,),
        ).fetchone()
    return {**dict(updated), "checked": bool(updated["checked"])}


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
) -> dict[str, Any]:
    existing = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Inventory item {item_id} not found")

    old_qty = float(existing["quantity"])
    target_qty = float(existing["target_quantity"])
    add_qty = purchased_quantity if purchased_quantity is not None else max(1.0, round(target_qty - old_qty, 2))
    new_qty = round(old_qty + add_qty, 2)
    now = database.utc_now_iso()

    expiry_val = new_expiry_date if new_expiry_date is not None else existing["expiry_date"]

    conn.execute(
        """
        UPDATE items
        SET quantity = ?, force_shopping = 0, expiry_date = ?, updated_by = ?, updated_at = ?
        WHERE id = ?
        """,
        (new_qty, expiry_val, user["id"], now, item_id),
    )

    detail = f"Bought +{_fmt_qty(add_qty)} ({_fmt_qty(old_qty)} → {_fmt_qty(new_qty)} {existing['unit']})"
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
    payload: models.PurchaseInventoryItemRequest,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    exp_str = payload.new_expiry_date.isoformat() if payload.new_expiry_date else None
    with database.get_conn() as conn:
        return _purchase_inventory_item_in_tx(conn, item_id, user, payload.purchased_quantity, exp_str)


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
                )
                restocked_items.append(item)
            elif entry.kind == "extra":
                row = conn.execute("SELECT * FROM shopping_extras WHERE id = ?", (entry.id,)).fetchone()
                if row is not None:
                    conn.execute("DELETE FROM shopping_extras WHERE id = ?", (entry.id,))
                    database.log_activity(
                        conn,
                        user_id=user["id"],
                        user_name=user["display_name"],
                        action="shopping_bought",
                        item_name=row["name"],
                        details=f"Purchased one-off item ({_fmt_qty(row['quantity'])} {row['unit']})",
                    )
                    completed_extras.append(entry.id)

    return {
        "restocked_count": len(restocked_items),
        "completed_extras_count": len(completed_extras),
        "items": restocked_items,
    }
