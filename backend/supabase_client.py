import os
from typing import Any, Dict, List, Optional

import requests
from fastapi import HTTPException

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_dotenv_once() -> None:
    """Load key=value pairs from project .env without overriding real environment variables."""
    env_path = os.path.join(BASE_DIR, ".env")
    if not os.path.isfile(env_path):
        return
    with open(env_path, encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            key = k.strip()
            val = v.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val


load_dotenv_once()


def is_supabase_enabled() -> bool:
    """Use Supabase whenever credentials are present, unless an isolated SQLite DB is forced."""
    if os.environ.get("FRESHMARKET_DB") and os.environ.get("FRESHMARKET_USE_SUPABASE") != "1":
        return False
    return bool(os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SECRET_KEY"))


def _base_url() -> str:
    return os.environ["SUPABASE_URL"].rstrip("/")


def _secret_key() -> str:
    return os.environ["SUPABASE_SECRET_KEY"]


def _bucket_name() -> str:
    return os.environ.get("SUPABASE_STORAGE_BUCKET", "media")


def _headers(extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
    key = _secret_key()
    h = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
    }
    if extra:
        h.update(extra)
    return h


def _handle_response(res: requests.Response) -> Any:
    if res.status_code >= 400:
        detail = res.text
        try:
            body = res.json()
            detail = body.get("message") or body.get("msg") or body.get("error_description") or body.get("detail") or res.text
        except Exception:
            pass
        raise HTTPException(status_code=502 if res.status_code >= 500 else res.status_code, detail=detail)
    if not res.content:
        return None
    try:
        return res.json()
    except Exception:
        return res.text


def sb_select(
    table: str,
    params: Optional[Dict[str, str]] = None,
    single: bool = False,
) -> Any:
    """Query rows from Supabase PostgREST."""
    url = f"{_base_url()}/rest/v1/{table}"
    headers = _headers({"Accept": "application/vnd.pgrst.object+json" if single else "application/json"})
    res = requests.get(url, headers=headers, params=params or {}, timeout=20)
    if single and res.status_code == 406:
        return None
    return _handle_response(res)


def sb_insert(table: str, payload: Any, single: bool = True) -> Any:
    """Insert one or more rows via Supabase PostgREST and return created row(s)."""
    url = f"{_base_url()}/rest/v1/{table}"
    prefer = "return=representation"
    headers = _headers({
        "Content-Type": "application/json",
        "Prefer": prefer,
    })
    res = requests.post(url, headers=headers, json=payload, timeout=20)
    data = _handle_response(res)
    if single and isinstance(data, list):
        return data[0] if data else None
    return data


def sb_patch(table: str, params: Dict[str, str], payload: Dict[str, Any], single: bool = True) -> Any:
    """Update matching rows via Supabase PostgREST and return updated row(s)."""
    url = f"{_base_url()}/rest/v1/{table}"
    headers = _headers({
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    })
    res = requests.patch(url, headers=headers, params=params, json=payload, timeout=20)
    data = _handle_response(res)
    if single and isinstance(data, list):
        return data[0] if data else None
    return data


def sb_delete(table: str, params: Dict[str, str]) -> List[Dict[str, Any]]:
    """Delete matching rows via Supabase PostgREST and return deleted rows."""
    url = f"{_base_url()}/rest/v1/{table}"
    headers = _headers({"Prefer": "return=representation"})
    res = requests.delete(url, headers=headers, params=params, timeout=20)
    data = _handle_response(res)
    return data if isinstance(data, list) else []


def sb_rpc(fn_name: str, args: Optional[Dict[str, Any]] = None) -> Any:
    """Invoke a Postgres RPC function exposed on PostgREST."""
    url = f"{_base_url()}/rest/v1/rpc/{fn_name}"
    headers = _headers({"Content-Type": "application/json"})
    res = requests.post(url, headers=headers, json=args or {}, timeout=30)
    return _handle_response(res)


def sb_upload_bytes(
    object_path: str,
    data: bytes,
    content_type: str,
    bucket: Optional[str] = None,
) -> str:
    """Upload raw bytes to Supabase Storage public bucket and return the public URL."""
    target_bucket = bucket or _bucket_name()
    clean_path = object_path.lstrip("/")
    url = f"{_base_url()}/storage/v1/object/{target_bucket}/{clean_path}"
    headers = _headers({
        "Content-Type": content_type,
        "x-upsert": "true",
    })
    res = requests.post(url, headers=headers, data=data, timeout=60)
    _handle_response(res)
    return f"{_base_url()}/storage/v1/object/public/{target_bucket}/{clean_path}"


def sb_auth_create_user(
    email: str,
    password: str,
    name: str,
    phone: str = "",
    role: str = "customer",
) -> Optional[str]:
    """Create a confirmed user in Supabase Auth and return its UUID."""
    url = f"{_base_url()}/auth/v1/admin/users"
    res = requests.post(
        url,
        headers=_headers({"Content-Type": "application/json"}),
        json={
            "email": email,
            "password": password,
            "email_confirm": True,
            "user_metadata": {"name": name, "phone": phone},
            "app_metadata": {"role": role},
        },
        timeout=20,
    )
    if res.status_code in (200, 201):
        return res.json().get("id")
    # If already exists in Auth, look up by email
    list_res = requests.get(
        f"{_base_url()}/auth/v1/admin/users",
        headers=_headers(),
        params={"page": "1", "per_page": "1000"},
        timeout=20,
    )
    if list_res.status_code == 200:
        for u in list_res.json().get("users", []):
            if (u.get("email") or "").lower() == email.lower():
                return u.get("id")
    return None


def sb_auth_verify_password(email: str, password: str) -> Optional[Dict[str, Any]]:
    """Verify email/password against Supabase Auth token endpoint."""
    pub_key = os.environ.get("SUPABASE_PUBLISHABLE_KEY") or _secret_key()
    res = requests.post(
        f"{_base_url()}/auth/v1/token?grant_type=password",
        headers={"apikey": pub_key, "Content-Type": "application/json"},
        json={"email": email, "password": password},
        timeout=20,
    )
    if res.status_code == 200:
        return res.json().get("user")
    return None


def sb_auth_get_user(access_token: str) -> Optional[Dict[str, Any]]:
    """Verify a Supabase Auth JWT and return the auth user payload."""
    pub_key = os.environ.get("SUPABASE_PUBLISHABLE_KEY") or _secret_key()
    res = requests.get(
        f"{_base_url()}/auth/v1/user",
        headers={"apikey": pub_key, "Authorization": f"Bearer {access_token}"},
        timeout=15,
    )
    if res.status_code == 200:
        return res.json()
    return None


def sb_auth_update_metadata(auth_user_id: str, user_metadata: Dict[str, Any]) -> None:
    """Sync profile fields into Supabase Auth user_metadata."""
    if not auth_user_id:
        return
    requests.put(
        f"{_base_url()}/auth/v1/admin/users/{auth_user_id}",
        headers=_headers({"Content-Type": "application/json"}),
        json={"user_metadata": user_metadata},
        timeout=15,
    )


def sb_auth_delete_user(auth_user_id: str) -> None:
    """Delete a user from Supabase Auth if present."""
    if not auth_user_id:
        return
    requests.delete(
        f"{_base_url()}/auth/v1/admin/users/{auth_user_id}",
        headers=_headers(),
        timeout=15,
    )


def normalize_bool_fields(row: Optional[Dict[str, Any]], fields: tuple) -> Optional[Dict[str, Any]]:
    """Convert boolean DB columns to 0/1 ints for legacy web/Flutter/test compatibility."""
    if not row:
        return row
    out = dict(row)
    for k in fields:
        if k in out and isinstance(out[k], bool):
            out[k] = 1 if out[k] else 0
    return out


SETTINGS_BOOL_FIELDS = (
    "is_open",
    "enable_mornag_zones",
    "enable_gps_location",
    "enable_distance_pricing",
    "enable_phone_confirmation",
    "popup_ads_enabled",
    "bg_music_enabled",
)
PRODUCT_BOOL_FIELDS = ("is_featured", "is_active")
ORDER_BOOL_FIELDS = ("phone_confirmed",)
USER_BOOL_FIELDS = ("is_active",)
SIMPLE_ACTIVE_FIELDS = ("is_active",)