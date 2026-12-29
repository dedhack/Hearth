"""Authentication and household member account routes."""

from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response, status

from .. import auth, config, database, models

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key="hearth_token",
        value=token,
        max_age=config.TOKEN_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        path="/",
    )


@router.get("/status")
def auth_status() -> dict[str, Any]:
    with database.get_conn() as conn:
        user_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    return {"initialized": user_count > 0, "member_count": user_count}


@router.post("/setup", status_code=status.HTTP_201_CREATED)
def setup_first_admin(payload: models.SetupRequest, response: Response) -> dict[str, Any]:
    with database.get_conn() as conn:
        existing = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        if existing > 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Household is already initialized. Please sign in instead.",
            )

        pw_hash = auth.hash_password(payload.password)
        now = database.utc_now_iso()
        cur = conn.execute(
            """
            INSERT INTO users (username, display_name, password_hash, role, avatar_color, created_at)
            VALUES (?, ?, ?, 'admin', '#2F6B56', ?)
            """,
            (payload.username, payload.display_name.strip(), pw_hash, now),
        )
        user_id = int(cur.lastrowid)

        if payload.seed_starter_data:
            database.seed_starter_items(conn, user_id, payload.display_name.strip())

        secret = database.get_secret_key(conn)
        token = auth.create_access_token(user_id, payload.username, "admin", secret)
        user_row = conn.execute(
            "SELECT id, username, display_name, role, avatar_color, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()

    _set_session_cookie(response, token)
    return {"token": token, "user": dict(user_row)}


@router.post("/login")
def login(payload: models.LoginRequest, response: Response) -> dict[str, Any]:
    username = payload.username.strip().lower()
    with database.get_conn() as conn:
        row = conn.execute(
            "SELECT id, username, display_name, password_hash, role, avatar_color, created_at FROM users WHERE username = ?",
            (username,),
        ).fetchone()
        if row is None or not auth.verify_password(payload.password, row["password_hash"]):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid username or password",
            )
        secret = database.get_secret_key(conn)
        token = auth.create_access_token(int(row["id"]), row["username"], row["role"], secret)
        user = {
            "id": row["id"],
            "username": row["username"],
            "display_name": row["display_name"],
            "role": row["role"],
            "avatar_color": row["avatar_color"],
            "created_at": row["created_at"],
        }

    _set_session_cookie(response, token)
    return {"token": token, "user": user}


@router.post("/logout")
def logout(response: Response) -> dict[str, str]:
    response.delete_cookie("hearth_token", path="/")
    return {"status": "signed_out"}


@router.get("/me")
def get_me(user: dict[str, Any] = Depends(auth.get_current_user)) -> dict[str, Any]:
    return user


@router.patch("/me")
def update_me(
    payload: models.UpdateProfileRequest,
    user: dict[str, Any] = Depends(auth.get_current_user),
) -> dict[str, Any]:
    with database.get_conn() as conn:
        if payload.new_password:
            row = conn.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
            if not payload.current_password or not auth.verify_password(payload.current_password, row["password_hash"]):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Current password is incorrect",
                )
            conn.execute(
                "UPDATE users SET password_hash = ? WHERE id = ?",
                (auth.hash_password(payload.new_password), user["id"]),
            )

        if payload.display_name is not None:
            conn.execute(
                "UPDATE users SET display_name = ? WHERE id = ?",
                (payload.display_name.strip(), user["id"]),
            )
        if payload.avatar_color is not None:
            conn.execute(
                "UPDATE users SET avatar_color = ? WHERE id = ?",
                (payload.avatar_color.strip(), user["id"]),
            )

        updated = conn.execute(
            "SELECT id, username, display_name, role, avatar_color, created_at FROM users WHERE id = ?",
            (user["id"],),
        ).fetchone()
        return dict(updated)


@router.get("/members")
def list_members(_: dict[str, Any] = Depends(auth.get_current_user)) -> list[dict[str, Any]]:
    with database.get_conn() as conn:
        rows = conn.execute(
            "SELECT id, username, display_name, role, avatar_color, created_at FROM users ORDER BY id ASC"
        ).fetchall()
    return [dict(r) for r in rows]


@router.post("/members", status_code=status.HTTP_201_CREATED)
def create_member(
    payload: models.CreateMemberRequest,
    admin: dict[str, Any] = Depends(auth.require_admin),
) -> dict[str, Any]:
    with database.get_conn() as conn:
        try:
            cur = conn.execute(
                """
                INSERT INTO users (username, display_name, password_hash, role, avatar_color, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    payload.username,
                    payload.display_name.strip(),
                    auth.hash_password(payload.password),
                    payload.role,
                    payload.avatar_color,
                    database.utc_now_iso(),
                ),
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Username '{payload.username}' is already taken",
            ) from exc

        member_id = int(cur.lastrowid)
        database.log_activity(
            conn,
            user_id=admin["id"],
            user_name=admin["display_name"],
            action="created",
            item_name=f"Member: {payload.display_name.strip()}",
            details=f"Added household account (@{payload.username}, {payload.role})",
        )
        row = conn.execute(
            "SELECT id, username, display_name, role, avatar_color, created_at FROM users WHERE id = ?",
            (member_id,),
        ).fetchone()
    return dict(row)


@router.delete("/members/{member_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_member(
    member_id: int,
    admin: dict[str, Any] = Depends(auth.require_admin),
) -> Response:
    if member_id == admin["id"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot delete your own active account",
        )
    with database.get_conn() as conn:
        row = conn.execute("SELECT id, display_name FROM users WHERE id = ?", (member_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")
        conn.execute("DELETE FROM users WHERE id = ?", (member_id,))
        database.log_activity(
            conn,
            user_id=admin["id"],
            user_name=admin["display_name"],
            action="deleted",
            item_name=f"Member: {row['display_name']}",
            details="Removed household account",
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
