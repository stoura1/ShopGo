from fastapi import APIRouter, Depends, HTTPException, status

from ..auth import (
    create_token,
    get_current_user,
    hash_password,
    require_admin,
    verify_password,
)
from ..database import get_connection
from ..schemas import LoginRequest, ProfileUpdateRequest, RegisterRequest
from ..supabase_client import (
    USER_BOOL_FIELDS,
    is_supabase_enabled,
    normalize_bool_fields,
    sb_auth_create_user,
    sb_auth_update_metadata,
    sb_auth_verify_password,
    sb_insert,
    sb_patch,
    sb_rpc,
    sb_select,
)

router = APIRouter(prefix="/api", tags=["auth"])

_USER_PUBLIC_COLS = "id,auth_user_id,name,email,phone,address,role,is_active,created_at"


def _format_sb_user(row: dict) -> dict:
    clean = {k: v for k, v in row.items() if k != "password_hash"}
    return normalize_bool_fields(clean, USER_BOOL_FIELDS)


@router.post("/auth/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest):
    email = payload.email.strip().lower()
    if is_supabase_enabled():
        existing = sb_select("users", {"email": f"eq.{email}", "select": "id", "limit": "1"}, single=True)
        if existing:
            raise HTTPException(status_code=409, detail="Email already registered")
        auth_uid = sb_auth_create_user(
            email=email,
            password=payload.password,
            name=payload.name.strip(),
            phone=payload.phone.strip(),
            role="customer",
        )
        created = sb_insert(
            "users",
            {
                "auth_user_id": auth_uid,
                "name": payload.name.strip(),
                "email": email,
                "phone": payload.phone.strip(),
                "address": payload.address.strip(),
                "password_hash": hash_password(payload.password),
                "role": "customer",
                "is_active": True,
            },
        )
        user = _format_sb_user(created)
        token = create_token(user["id"], user["role"], user["email"])
        return {"token": token, "user": user}

    with get_connection() as conn:
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="Email already registered")
        cur = conn.execute(
            """
            INSERT INTO users (name, email, phone, address, password_hash, role)
            VALUES (?, ?, ?, ?, ?, 'customer')
            """,
            (
                payload.name.strip(),
                email,
                payload.phone.strip(),
                payload.address.strip(),
                hash_password(payload.password),
            ),
        )
        user_id = cur.lastrowid
        user = dict(
            conn.execute(
                "SELECT id, name, email, phone, address, role, is_active, created_at FROM users WHERE id = ?",
                (user_id,),
            ).fetchone()
        )
    token = create_token(user["id"], user["role"], user["email"])
    return {"token": token, "user": user}


@router.post("/auth/login")
def login(payload: LoginRequest):
    email = payload.email.strip().lower()
    if is_supabase_enabled():
        row = sb_select("users", {"email": f"eq.{email}", "select": "*", "limit": "1"}, single=True)
        if not row:
            raise HTTPException(status_code=401, detail="Invalid email or password")
        pw_ok = verify_password(payload.password, row.get("password_hash") or "")
        if not pw_ok:
            pw_ok = sb_auth_verify_password(email, payload.password) is not None
        if not pw_ok:
            raise HTTPException(status_code=401, detail="Invalid email or password")
        if not row.get("is_active"):
            raise HTTPException(status_code=403, detail="Account is disabled")
        user = _format_sb_user(row)
        token = create_token(user["id"], user["role"], user["email"])
        return {"token": token, "user": user}

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row or not verify_password(payload.password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password")
        if not row["is_active"]:
            raise HTTPException(status_code=403, detail="Account is disabled")
        user = {
            "id": row["id"],
            "name": row["name"],
            "email": row["email"],
            "phone": row["phone"],
            "address": row["address"],
            "role": row["role"],
            "is_active": row["is_active"],
            "created_at": row["created_at"],
        }
    token = create_token(user["id"], user["role"], user["email"])
    return {"token": token, "user": user}


@router.get("/auth/me")
def me(user: dict = Depends(get_current_user)):
    return {"user": user}


@router.put("/auth/me")
def update_me(payload: ProfileUpdateRequest, user: dict = Depends(get_current_user)):
    updates = {}
    if payload.name is not None:
        updates["name"] = payload.name.strip()
    if payload.phone is not None:
        updates["phone"] = payload.phone.strip()
    if payload.address is not None:
        updates["address"] = payload.address.strip()

    if is_supabase_enabled():
        if updates:
            updated = sb_patch("users", {"id": f"eq.{user['id']}"}, updates)
            if user.get("auth_user_id") and ("name" in updates or "phone" in updates):
                sb_auth_update_metadata(
                    user["auth_user_id"],
                    {
                        "name": updates.get("name", user.get("name", "")),
                        "phone": updates.get("phone", user.get("phone", "")),
                    },
                )
            return {"user": _format_sb_user(updated)}
        return {"user": user}

    if updates:
        set_clause = ", ".join(f"{k} = ?" for k in updates)
        with get_connection() as conn:
            conn.execute(
                f"UPDATE users SET {set_clause} WHERE id = ?",
                (*updates.values(), user["id"]),
            )
            row = conn.execute(
                "SELECT id, name, email, phone, address, role, is_active, created_at FROM users WHERE id = ?",
                (user["id"],),
            ).fetchone()
            return {"user": dict(row)}
    return {"user": user}


@router.get("/admin/customers")
def list_customers(_admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        rows = sb_rpc("list_customers_with_stats") or []
        return {"customers": [normalize_bool_fields(r, USER_BOOL_FIELDS) for r in rows]}

    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT u.id, u.name, u.email, u.phone, u.address, u.role, u.is_active, u.created_at,
                   COUNT(o.id) AS orders_count,
                   COALESCE(SUM(CASE WHEN o.status != 'cancelled' THEN o.total ELSE 0 END), 0) AS total_spent
            FROM users u
            LEFT JOIN orders o ON o.user_id = u.id
            GROUP BY u.id
            ORDER BY u.role ASC, u.id DESC
            """
        ).fetchall()
    return {"customers": [dict(r) for r in rows]}


@router.patch("/admin/customers/{user_id}/toggle")
def toggle_customer_active(user_id: int, admin: dict = Depends(require_admin)):
    if user_id == admin["id"]:
        raise HTTPException(status_code=400, detail="Cannot disable your own admin account")
    if is_supabase_enabled():
        row = sb_select("users", {"id": f"eq.{user_id}", "select": "id,is_active", "limit": "1"}, single=True)
        if not row:
            raise HTTPException(status_code=404, detail="User not found")
        new_bool = not bool(row["is_active"])
        sb_patch("users", {"id": f"eq.{user_id}"}, {"is_active": new_bool})
        return {"id": user_id, "is_active": 1 if new_bool else 0}

    with get_connection() as conn:
        row = conn.execute("SELECT id, is_active FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="User not found")
        new_status = 0 if row["is_active"] else 1
        conn.execute("UPDATE users SET is_active = ? WHERE id = ?", (new_status, user_id))
    return {"id": user_id, "is_active": new_status}
