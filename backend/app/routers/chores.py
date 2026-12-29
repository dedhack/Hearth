"""Household chores and recurring home maintenance routes."""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from .. import auth, database, models

router = APIRouter(prefix="/api/chores", tags=["chores"])

CHORE_SELECT_SQL = """
SELECT
    ch.*,
    au.display_name AS assigned_to_name,
    au.avatar_color AS assigned_to_color,
    cu.display_name AS last_completed_by_name
FROM chores ch
LEFT JOIN users au ON au.id = ch.assigned_to
LEFT JOIN users cu ON cu.id = ch.last_completed_by
"""


def enrich_chore(row: sqlite3.Row) -> dict[str, Any]:
    chore = dict(row)
    days_until_due: int | None = None
    due_status = "none"

    if chore.get("due_date"):
        try:
            due = date.fromisoformat(str(chore["due_date"]))
            days_until_due = (due - date.today()).days
            if days_until_due < 0:
                due_status = "overdue"
            elif days_until_due == 0:
                due_status = "today"
            elif days_until_due <= 3:
                due_status = "soon"
            else:
                due_status = "ok"
        except ValueError:
            days_until_due = None
            due_status = "none"

    chore["days_until_due"] = days_until_due
    chore["due_status"] = due_status
    return chore


def get_chore_counts(conn: sqlite3.Connection) -> dict[str, int]:
    rows = conn.execute(CHORE_SELECT_SQL).fetchall()
    chores = [enrich_chore(r) for r in rows]
    return {
        "total": len(chores),
        "overdue": sum(1 for c in chores if c["due_status"] == "overdue"),
        "due_today": sum(1 for c in chores if c["due_status"] == "today"),
        "upcoming": sum(1 for c in chores if c["due_status"] in ("soon", "ok")),
    }


@router.get("/summary")
def chores_summary(_: dict[str, Any] = Depends(auth.get_current_user)) -> dict[str, int]:
    with database.get_conn() as conn:
        return get_chore_counts(conn)


@router.get("")
def list_chores(
    assigned_to: int | None = Query(default=None),
    status_filter: str | None = Query(default=None),
    _: dict[str, Any] = Depends(auth.get_current_user),
) -> list[dict[str, Any]]:
    sql = CHORE_SELECT_SQL
    params: list[Any] = []
    if assigned_to is not None:
        sql += " WHERE ch.assigned_to = ?"
        params.append(assigned_to)
    sql += " ORDER BY CASE WHEN ch.due_date IS NULL THEN 1 ELSE 0 END, ch.due_date ASC, LOWER(ch.title) ASC"

    with database.get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()

    chores = [enrich_chore(r) for r in rows]
    if status_filter == "overdue":
        chores = [c for c in chores if c["due_status"] == "overdue"]
    elif status_filter == "today":
        chores = [c for c in chores if c["due_status"] == "today"]
    elif status_filter == "upcoming":
        chores = [c for c in chores if c["due_status"] in ("soon", "ok")]

    return chores


@router.post("", status_code=status.HTTP_201_CREATED)
def create_chore(
    payload: models.ChoreCreate,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    now = database.utc_now_iso()
    due_str = payload.due_date.isoformat() if payload.due_date else None
    title = payload.title.strip()
    category = payload.category.strip() or "Cleaning"
    notes = payload.notes.strip()

    with database.get_conn() as conn:
        if payload.assigned_to is not None:
            member = conn.execute("SELECT id FROM users WHERE id = ?", (payload.assigned_to,)).fetchone()
            if member is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Assigned household member not found",
                )
        cur = conn.execute(
            """
            INSERT INTO chores (title, category, assigned_to, frequency_days, due_date, notes, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (title, category, payload.assigned_to, payload.frequency_days, due_str, notes, now),
        )
        chore_id = int(cur.lastrowid)
        database.log_activity(
            conn,
            user_id=user["id"],
            user_name=user["display_name"],
            action="created",
            item_id=chore_id,
            item_name=title,
            details=f"Added chore ({category})" + (f" · Due {due_str}" if due_str else ""),
        )
        row = conn.execute(CHORE_SELECT_SQL + " WHERE ch.id = ?", (chore_id,)).fetchone()
    return enrich_chore(row)


@router.patch("/{chore_id}")
def update_chore(
    chore_id: int,
    payload: models.ChoreUpdate,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    with database.get_conn() as conn:
        existing = conn.execute("SELECT * FROM chores WHERE id = ?", (chore_id,)).fetchone()
        if existing is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chore not found")

        data = payload.model_dump(exclude_unset=True)
        clear_due = data.pop("clear_due_date", False)

        updates: dict[str, Any] = {}
        for field in ("title", "category", "assigned_to", "frequency_days", "notes"):
            if field in data:
                val = data[field]
                if isinstance(val, str):
                    val = val.strip()
                if field == "category" and not val:
                    val = "Cleaning"
                updates[field] = val

        if "assigned_to" in updates and updates["assigned_to"] is not None:
            member = conn.execute("SELECT id FROM users WHERE id = ?", (updates["assigned_to"],)).fetchone()
            if member is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Assigned household member not found",
                )

        if clear_due:
            updates["due_date"] = None
        elif "due_date" in data:
            updates["due_date"] = data["due_date"].isoformat() if data["due_date"] else None

        if updates:
            set_clause = ", ".join(f"{k} = ?" for k in updates)
            conn.execute(
                f"UPDATE chores SET {set_clause} WHERE id = ?",
                [*updates.values(), chore_id],
            )
            database.log_activity(
                conn,
                user_id=user["id"],
                user_name=user["display_name"],
                action="updated",
                item_id=chore_id,
                item_name=updates.get("title", existing["title"]),
                details="Updated chore details",
            )

        row = conn.execute(CHORE_SELECT_SQL + " WHERE ch.id = ?", (chore_id,)).fetchone()
    return enrich_chore(row)


@router.delete("/{chore_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_chore(
    chore_id: int,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> Response:
    with database.get_conn() as conn:
        existing = conn.execute("SELECT id, title FROM chores WHERE id = ?", (chore_id,)).fetchone()
        if existing is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chore not found")
        conn.execute("DELETE FROM chores WHERE id = ?", (chore_id,))
        database.log_activity(
            conn,
            user_id=user["id"],
            user_name=user["display_name"],
            action="deleted",
            item_id=chore_id,
            item_name=existing["title"],
            details="Removed household chore",
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{chore_id}/complete")
def complete_chore(
    chore_id: int,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    with database.get_conn() as conn:
        existing = conn.execute("SELECT * FROM chores WHERE id = ?", (chore_id,)).fetchone()
        if existing is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chore not found")

        now = database.utc_now_iso()
        freq = existing["frequency_days"]
        if freq is not None and int(freq) > 0:
            next_due = (date.today() + timedelta(days=int(freq))).isoformat()
            details = f"Completed chore · Next due {next_due}"
        else:
            next_due = None
            details = "Completed one-time chore"

        conn.execute(
            """
            UPDATE chores
            SET last_completed_at = ?, last_completed_by = ?, due_date = ?
            WHERE id = ?
            """,
            (now, user["id"], next_due, chore_id),
        )
        database.log_activity(
            conn,
            user_id=user["id"],
            user_name=user["display_name"],
            action="completed",
            item_id=chore_id,
            item_name=existing["title"],
            details=details,
        )
        row = conn.execute(CHORE_SELECT_SQL + " WHERE ch.id = ?", (chore_id,)).fetchone()
    return enrich_chore(row)
