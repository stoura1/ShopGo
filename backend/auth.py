import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

SECRET_KEY = os.environ.get("FRESHMARKET_SECRET", "freshmarket-dev-secret-key-change-in-prod-2026")
TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days

security = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, hex_hash = stored.split("$", 1)
    except ValueError:
        return False
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return hmac.compare_digest(dk.hex(), hex_hash)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_token(user_id: int, role: str, email: str) -> str:
    payload = {
        "sub": user_id,
        "role": role,
        "email": email,
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(SECRET_KEY.encode("utf-8"), payload_b64.encode("utf-8"), hashlib.sha256).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def decode_token(token: str) -> Optional[dict]:
    try:
        payload_b64, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(
            SECRET_KEY.encode("utf-8"), payload_b64.encode("utf-8"), hashlib.sha256
        ).digest()
        if not hmac.compare_digest(_b64url_encode(expected_sig), sig_b64):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def get_current_user_optional(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> Optional[dict]:
    if not creds:
        return None

    from .supabase_client import (
        USER_BOOL_FIELDS,
        is_supabase_enabled,
        normalize_bool_fields,
        sb_auth_get_user,
        sb_select,
    )

    payload = decode_token(creds.credentials)
    if is_supabase_enabled():
        row = None
        if payload:
            row = sb_select(
                "users",
                {
                    "id": f"eq.{payload['sub']}",
                    "select": "id,auth_user_id,name,email,phone,address,role,is_active,created_at",
                    "limit": "1",
                },
                single=True,
            )
        else:
            auth_user = sb_auth_get_user(creds.credentials)
            if auth_user and auth_user.get("id"):
                row = sb_select(
                    "users",
                    {
                        "auth_user_id": f"eq.{auth_user['id']}",
                        "select": "id,auth_user_id,name,email,phone,address,role,is_active,created_at",
                        "limit": "1",
                    },
                    single=True,
                )
        if not row or not row.get("is_active"):
            return None
        return normalize_bool_fields(row, USER_BOOL_FIELDS)

    if not payload:
        return None
    from .database import get_connection

    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, name, email, phone, address, role, is_active FROM users WHERE id = ?",
            (payload["sub"],),
        ).fetchone()
        if not row or not row["is_active"]:
            return None
        return dict(row)


def get_current_user(user: Optional[dict] = Depends(get_current_user_optional)) -> dict:
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    return user


def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required",
        )
    return user
