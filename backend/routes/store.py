import io
import math
import os
import socket
import uuid
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import unquote
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
import qrcode

from ..auth import require_admin
from ..database import UPLOADS_DIR, get_connection
from ..schemas import (
    BannerPayload,
    DeliveryQuoteRequest,
    DeliveryZoneUpdate,
    MusicTrackPayload,
    PopupAdPayload,
    StoreSettingsUpdate,
)
from ..supabase_client import (
    SETTINGS_BOOL_FIELDS,
    SIMPLE_ACTIVE_FIELDS,
    is_supabase_enabled,
    normalize_bool_fields,
    sb_delete,
    sb_insert,
    sb_patch,
    sb_rpc,
    sb_select,
    sb_upload_bytes,
)

_AUDIO_MIME_BY_EXT = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".webm": "audio/webm",
}

router = APIRouter(prefix="/api", tags=["store"])


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)


def compute_delivery_quote_from_zone(
    settings: dict,
    zone: Optional[dict],
    subtotal: float,
    lat: Optional[float],
    lng: Optional[float],
) -> dict:
    """Calculate delivery fee from resolved store settings and optional zone."""
    gps_dist = None
    if settings["enable_gps_location"] and lat is not None and lng is not None:
        gps_dist = max(0.5, haversine_km(settings["store_lat"], settings["store_lng"], lat, lng))

    free_thr = float(settings["free_delivery_threshold"] or 0)
    if free_thr > 0 and subtotal >= free_thr:
        return {
            "delivery_fee": 0.0,
            "distance_km": gps_dist or (zone["default_distance_km"] if zone else None),
            "imada": zone,
            "mode": "free",
        }

    if settings["enable_mornag_zones"] and zone is not None:
        if zone["pricing_mode"] == "distance" and settings["enable_distance_pricing"]:
            dist = gps_dist if gps_dist is not None else float(zone["default_distance_km"])
            rate = float(zone["per_km_rate"]) if float(zone["per_km_rate"]) > 0 else float(settings["delivery_per_km_rate"])
            fee = round(dist * rate, 3)
            return {"delivery_fee": fee, "distance_km": dist, "imada": zone, "mode": "distance"}
        return {
            "delivery_fee": round(float(zone["fixed_fee"]), 3),
            "distance_km": gps_dist,
            "imada": zone,
            "mode": "fixed",
        }

    return {
        "delivery_fee": round(float(settings["delivery_fee"]), 3),
        "distance_km": gps_dist,
        "imada": zone,
        "mode": "global",
    }


def compute_delivery_quote(
    conn,
    settings,
    imada_id: Optional[int],
    subtotal: float,
    lat: Optional[float],
    lng: Optional[float],
    strict_imada: bool = False,
) -> dict:
    zone = None
    if imada_id is not None:
        row = conn.execute(
            "SELECT * FROM delivery_zones WHERE id = ? AND is_active = 1",
            (imada_id,),
        ).fetchone()
        if row:
            zone = dict(row)
        elif strict_imada:
            raise HTTPException(status_code=400, detail="Selected Imada is unavailable")

    if zone is None and settings["enable_mornag_zones"]:
        if strict_imada:
            raise HTTPException(status_code=400, detail="يرجى اختيار العمادة في معتمدية مرناق")
        first = conn.execute(
            "SELECT * FROM delivery_zones WHERE is_active = 1 ORDER BY sort_order ASC, id ASC LIMIT 1"
        ).fetchone()
        zone = dict(first) if first else None

    return compute_delivery_quote_from_zone(settings, zone, subtotal, lat, lng)


def resolve_supabase_delivery_quote(
    settings: dict,
    imada_id: Optional[int],
    subtotal: float,
    lat: Optional[float],
    lng: Optional[float],
    strict_imada: bool = False,
) -> dict:
    zone = None
    if imada_id is not None:
        row = sb_select(
            "delivery_zones",
            {"id": f"eq.{imada_id}", "is_active": "eq.true", "limit": "1"},
            single=True,
        )
        if row:
            zone = normalize_bool_fields(row, SIMPLE_ACTIVE_FIELDS)
        elif strict_imada:
            raise HTTPException(status_code=400, detail="Selected Imada is unavailable")

    if zone is None and settings["enable_mornag_zones"]:
        if strict_imada:
            raise HTTPException(status_code=400, detail="يرجى اختيار العمادة في معتمدية مرناق")
        rows = sb_select(
            "delivery_zones",
            {"is_active": "eq.true", "order": "sort_order.asc,id.asc", "limit": "1"},
        )
        zone = normalize_bool_fields(rows[0], SIMPLE_ACTIVE_FIELDS) if rows else None

    return compute_delivery_quote_from_zone(settings, zone, subtotal, lat, lng)


@router.get("/store/settings")
def get_store_settings():
    if is_supabase_enabled():
        row = sb_select("store_settings", {"id": "eq.1", "limit": "1"}, single=True)
        if not row:
            raise HTTPException(status_code=404, detail="Store settings not found")
        return {"settings": normalize_bool_fields(row, SETTINGS_BOOL_FIELDS)}

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM store_settings WHERE id = 1").fetchone()
    return {"settings": dict(row)}


@router.put("/admin/store/settings")
def update_store_settings(payload: StoreSettingsUpdate, _admin: dict = Depends(require_admin)):
    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not updates:
        return get_store_settings()

    if is_supabase_enabled():
        sb_updates = dict(updates)
        for bf in SETTINGS_BOOL_FIELDS:
            if bf in sb_updates:
                sb_updates[bf] = bool(sb_updates[bf])
        sb_updates["updated_at"] = datetime.now(timezone.utc).isoformat()
        row = sb_patch("store_settings", {"id": "eq.1"}, sb_updates)
        return {"settings": normalize_bool_fields(row, SETTINGS_BOOL_FIELDS)}

    set_clause = ", ".join(f"{k} = ?" for k in updates)
    with get_connection() as conn:
        conn.execute(
            f"UPDATE store_settings SET {set_clause}, updated_at = datetime('now') WHERE id = 1",
            tuple(updates.values()),
        )
        row = conn.execute("SELECT * FROM store_settings WHERE id = 1").fetchone()
    return {"settings": dict(row)}


@router.get("/banners")
def list_banners(include_inactive: bool = False):
    if is_supabase_enabled():
        params = {"order": "sort_order.asc,id.asc"}
        if not include_inactive:
            params["is_active"] = "eq.true"
        rows = sb_select("banners", params) or []
        return {"banners": [normalize_bool_fields(r, SIMPLE_ACTIVE_FIELDS) for r in rows]}

    with get_connection() as conn:
        if include_inactive:
            rows = conn.execute("SELECT * FROM banners ORDER BY sort_order ASC, id ASC").fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, id ASC"
            ).fetchall()
    return {"banners": [dict(r) for r in rows]}


@router.post("/admin/banners")
def create_banner(payload: BannerPayload, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        data = payload.model_dump()
        data["is_active"] = bool(data["is_active"])
        row = sb_insert("banners", data)
        return {"banner": normalize_bool_fields(row, SIMPLE_ACTIVE_FIELDS)}

    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO banners (
                title_ar, title_fr, subtitle_ar, subtitle_fr, badge_ar, badge_fr,
                image_url, bg_gradient, link_category_id, is_active, sort_order
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.title_ar,
                payload.title_fr,
                payload.subtitle_ar,
                payload.subtitle_fr,
                payload.badge_ar,
                payload.badge_fr,
                payload.image_url,
                payload.bg_gradient,
                payload.link_category_id,
                payload.is_active,
                payload.sort_order,
            ),
        )
        row = conn.execute("SELECT * FROM banners WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"banner": dict(row)}


@router.put("/admin/banners/{banner_id}")
def update_banner(banner_id: int, payload: BannerPayload, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        data = payload.model_dump()
        data["is_active"] = bool(data["is_active"])
        row = sb_patch("banners", {"id": f"eq.{banner_id}"}, data)
        if not row:
            raise HTTPException(status_code=404, detail="Banner not found")
        return {"banner": normalize_bool_fields(row, SIMPLE_ACTIVE_FIELDS)}

    with get_connection() as conn:
        existing = conn.execute("SELECT id FROM banners WHERE id = ?", (banner_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Banner not found")
        conn.execute(
            """
            UPDATE banners SET
                title_ar = ?, title_fr = ?, subtitle_ar = ?, subtitle_fr = ?,
                badge_ar = ?, badge_fr = ?, image_url = ?, bg_gradient = ?,
                link_category_id = ?, is_active = ?, sort_order = ?
            WHERE id = ?
            """,
            (
                payload.title_ar,
                payload.title_fr,
                payload.subtitle_ar,
                payload.subtitle_fr,
                payload.badge_ar,
                payload.badge_fr,
                payload.image_url,
                payload.bg_gradient,
                payload.link_category_id,
                payload.is_active,
                payload.sort_order,
                banner_id,
            ),
        )
        row = conn.execute("SELECT * FROM banners WHERE id = ?", (banner_id,)).fetchone()
    return {"banner": dict(row)}


@router.delete("/admin/banners/{banner_id}")
def delete_banner(banner_id: int, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        deleted = sb_delete("banners", {"id": f"eq.{banner_id}"})
        if not deleted:
            raise HTTPException(status_code=404, detail="Banner not found")
        return {"deleted": True, "id": banner_id}

    with get_connection() as conn:
        cur = conn.execute("DELETE FROM banners WHERE id = ?", (banner_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Banner not found")
    return {"deleted": True, "id": banner_id}


@router.get("/ads")
def list_popup_ads(include_inactive: bool = False):
    if is_supabase_enabled():
        params = {"order": "sort_order.asc,id.asc"}
        if not include_inactive:
            params["is_active"] = "eq.true"
        rows = sb_select("popup_ads", params) or []
        return {"ads": [normalize_bool_fields(r, SIMPLE_ACTIVE_FIELDS) for r in rows]}

    with get_connection() as conn:
        if include_inactive:
            rows = conn.execute("SELECT * FROM popup_ads ORDER BY sort_order ASC, id ASC").fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM popup_ads WHERE is_active = 1 ORDER BY sort_order ASC, id ASC"
            ).fetchall()
    return {"ads": [dict(r) for r in rows]}


@router.post("/ads/{ad_id}/view")
def record_popup_ad_view(ad_id: int):
    if is_supabase_enabled():
        row = sb_select("popup_ads", {"id": f"eq.{ad_id}", "select": "id", "limit": "1"}, single=True)
        if not row:
            raise HTTPException(status_code=404, detail="Popup ad not found")
        views = sb_rpc("increment_popup_ad_view", {"p_ad_id": ad_id})
        return {"id": ad_id, "views_count": int(views or 0)}

    with get_connection() as conn:
        cur = conn.execute(
            "UPDATE popup_ads SET views_count = views_count + 1, updated_at = datetime('now') WHERE id = ?",
            (ad_id,),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Popup ad not found")
        row = conn.execute("SELECT views_count FROM popup_ads WHERE id = ?", (ad_id,)).fetchone()
    return {"id": ad_id, "views_count": row["views_count"]}


@router.post("/admin/ads")
def create_popup_ad(payload: PopupAdPayload, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        data = payload.model_dump()
        data["is_active"] = bool(data["is_active"])
        row = sb_insert("popup_ads", data)
        return {"ad": normalize_bool_fields(row, SIMPLE_ACTIVE_FIELDS)}

    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO popup_ads (
                title_ar, title_fr, subtitle_ar, subtitle_fr, badge_ar, badge_fr,
                image_url, cta_label_ar, cta_label_fr, link_category_id,
                is_active, sort_order
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.title_ar,
                payload.title_fr,
                payload.subtitle_ar,
                payload.subtitle_fr,
                payload.badge_ar,
                payload.badge_fr,
                payload.image_url,
                payload.cta_label_ar,
                payload.cta_label_fr,
                payload.link_category_id,
                payload.is_active,
                payload.sort_order,
            ),
        )
        row = conn.execute("SELECT * FROM popup_ads WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"ad": dict(row)}


@router.put("/admin/ads/{ad_id}")
def update_popup_ad(ad_id: int, payload: PopupAdPayload, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        data = payload.model_dump()
        data["is_active"] = bool(data["is_active"])
        data["updated_at"] = datetime.now(timezone.utc).isoformat()
        row = sb_patch("popup_ads", {"id": f"eq.{ad_id}"}, data)
        if not row:
            raise HTTPException(status_code=404, detail="Popup ad not found")
        return {"ad": normalize_bool_fields(row, SIMPLE_ACTIVE_FIELDS)}

    with get_connection() as conn:
        existing = conn.execute("SELECT id FROM popup_ads WHERE id = ?", (ad_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Popup ad not found")
        conn.execute(
            """
            UPDATE popup_ads SET
                title_ar = ?, title_fr = ?, subtitle_ar = ?, subtitle_fr = ?,
                badge_ar = ?, badge_fr = ?, image_url = ?, cta_label_ar = ?,
                cta_label_fr = ?, link_category_id = ?, is_active = ?, sort_order = ?,
                updated_at = datetime('now')
            WHERE id = ?
            """,
            (
                payload.title_ar,
                payload.title_fr,
                payload.subtitle_ar,
                payload.subtitle_fr,
                payload.badge_ar,
                payload.badge_fr,
                payload.image_url,
                payload.cta_label_ar,
                payload.cta_label_fr,
                payload.link_category_id,
                payload.is_active,
                payload.sort_order,
                ad_id,
            ),
        )
        row = conn.execute("SELECT * FROM popup_ads WHERE id = ?", (ad_id,)).fetchone()
    return {"ad": dict(row)}


@router.delete("/admin/ads/{ad_id}")
def delete_popup_ad(ad_id: int, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        deleted = sb_delete("popup_ads", {"id": f"eq.{ad_id}"})
        if not deleted:
            raise HTTPException(status_code=404, detail="Popup ad not found")
        return {"deleted": True, "id": ad_id}

    with get_connection() as conn:
        cur = conn.execute("DELETE FROM popup_ads WHERE id = ?", (ad_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Popup ad not found")
    return {"deleted": True, "id": ad_id}


@router.get("/music")
def list_music_tracks(include_inactive: bool = False):
    if is_supabase_enabled():
        params = {"order": "sort_order.asc,id.asc"}
        if not include_inactive:
            params["is_active"] = "eq.true"
        rows = sb_select("music_tracks", params) or []
        return {"tracks": [normalize_bool_fields(r, SIMPLE_ACTIVE_FIELDS) for r in rows]}

    with get_connection() as conn:
        if include_inactive:
            rows = conn.execute("SELECT * FROM music_tracks ORDER BY sort_order ASC, id ASC").fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM music_tracks WHERE is_active = 1 ORDER BY sort_order ASC, id ASC"
            ).fetchall()
    return {"tracks": [dict(r) for r in rows]}


@router.post("/admin/music")
def create_music_track(payload: MusicTrackPayload, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        data = payload.model_dump()
        data["is_active"] = bool(data["is_active"])
        row = sb_insert("music_tracks", data)
        return {"track": normalize_bool_fields(row, SIMPLE_ACTIVE_FIELDS)}

    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO music_tracks (title_ar, title_fr, audio_url, is_active, sort_order)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                payload.title_ar.strip(),
                payload.title_fr.strip(),
                payload.audio_url.strip(),
                payload.is_active,
                payload.sort_order,
            ),
        )
        row = conn.execute("SELECT * FROM music_tracks WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"track": dict(row)}


@router.put("/admin/music/{track_id}")
def update_music_track(
    track_id: int, payload: MusicTrackPayload, _admin: dict = Depends(require_admin)
):
    if is_supabase_enabled():
        data = payload.model_dump()
        data["is_active"] = bool(data["is_active"])
        data["updated_at"] = datetime.now(timezone.utc).isoformat()
        row = sb_patch("music_tracks", {"id": f"eq.{track_id}"}, data)
        if not row:
            raise HTTPException(status_code=404, detail="Music track not found")
        return {"track": normalize_bool_fields(row, SIMPLE_ACTIVE_FIELDS)}

    with get_connection() as conn:
        existing = conn.execute("SELECT id FROM music_tracks WHERE id = ?", (track_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Music track not found")
        conn.execute(
            """
            UPDATE music_tracks SET
                title_ar = ?, title_fr = ?, audio_url = ?, is_active = ?, sort_order = ?,
                updated_at = datetime('now')
            WHERE id = ?
            """,
            (
                payload.title_ar.strip(),
                payload.title_fr.strip(),
                payload.audio_url.strip(),
                payload.is_active,
                payload.sort_order,
                track_id,
            ),
        )
        row = conn.execute("SELECT * FROM music_tracks WHERE id = ?", (track_id,)).fetchone()
    return {"track": dict(row)}


@router.delete("/admin/music/{track_id}")
def delete_music_track(track_id: int, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        deleted = sb_delete("music_tracks", {"id": f"eq.{track_id}"})
        if not deleted:
            raise HTTPException(status_code=404, detail="Music track not found")
        return {"deleted": True, "id": track_id}

    with get_connection() as conn:
        cur = conn.execute("DELETE FROM music_tracks WHERE id = ?", (track_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Music track not found")
    return {"deleted": True, "id": track_id}


@router.post("/admin/upload-audio")
async def upload_audio_track(request: Request, _admin: dict = Depends(require_admin)):
    raw = await request.body()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty audio payload")
    if len(raw) > 150 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Audio file exceeds 150 MB limit")

    raw_name = unquote(request.headers.get("x-filename") or request.query_params.get("filename") or "track.mp3")
    ext = os.path.splitext(raw_name)[1].lower()
    if ext not in _AUDIO_MIME_BY_EXT:
        raise HTTPException(status_code=400, detail="Unsupported audio format (allowed: mp3, wav, ogg, m4a, aac, webm)")

    filename = f"{uuid.uuid4().hex[:12]}{ext}"
    if is_supabase_enabled() and len(raw) <= 50 * 1024 * 1024:
        try:
            public_url = sb_upload_bytes(f"tracks/{filename}", raw, _AUDIO_MIME_BY_EXT[ext], bucket="audio")
            return {"url": public_url}
        except HTTPException:
            pass

    target_dir = os.path.join(UPLOADS_DIR, "music")
    try:
        os.makedirs(target_dir, exist_ok=True)
        target_path = os.path.join(target_dir, filename)
        with open(target_path, "wb") as f:
            f.write(raw)
    except OSError as exc:
        raise HTTPException(status_code=400, detail=f"Cannot save audio file (>50 MB cloud limit): {exc}")

    return {"url": f"/uploads/music/{filename}"}


def _get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


@router.get("/network-info")
def network_info(port: int = Query(default=8080)):
    ip = _get_lan_ip()
    return {
        "lan_ip": ip,
        "mobile_url": f"http://{ip}:{port}/mobile",
        "web_url": f"http://{ip}:{port}/",
        "admin_url": f"http://{ip}:{port}/admin",
        "api_url": f"http://{ip}:{port}",
    }


@router.get("/qrcode")
def generate_qr(url: str = Query(..., min_length=4)):
    img = qrcode.make(url)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return StreamingResponse(buf, media_type="image/png")


@router.get("/delivery/zones")
def list_delivery_zones(include_inactive: bool = False):
    if is_supabase_enabled():
        params = {"order": "sort_order.asc,id.asc"}
        if not include_inactive:
            params["is_active"] = "eq.true"
        rows = sb_select("delivery_zones", params) or []
        return {"zones": [normalize_bool_fields(r, SIMPLE_ACTIVE_FIELDS) for r in rows]}

    with get_connection() as conn:
        if include_inactive:
            rows = conn.execute("SELECT * FROM delivery_zones ORDER BY sort_order ASC, id ASC").fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM delivery_zones WHERE is_active = 1 ORDER BY sort_order ASC, id ASC"
            ).fetchall()
    return {"zones": [dict(r) for r in rows]}


@router.post("/delivery/quote")
def delivery_quote(payload: DeliveryQuoteRequest):
    if is_supabase_enabled():
        settings = normalize_bool_fields(
            sb_select("store_settings", {"id": "eq.1", "limit": "1"}, single=True),
            SETTINGS_BOOL_FIELDS,
        )
        return resolve_supabase_delivery_quote(
            settings, payload.imada_id, payload.subtotal, payload.lat, payload.lng, strict_imada=False
        )

    with get_connection() as conn:
        settings = conn.execute("SELECT * FROM store_settings WHERE id = 1").fetchone()
        quote = compute_delivery_quote(
            conn, settings, payload.imada_id, payload.subtotal, payload.lat, payload.lng, strict_imada=False
        )
    return quote


@router.put("/admin/delivery/zones/{zone_id}")
def update_delivery_zone(
    zone_id: int, payload: DeliveryZoneUpdate, _admin: dict = Depends(require_admin)
):
    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    if is_supabase_enabled():
        existing = sb_select("delivery_zones", {"id": f"eq.{zone_id}", "limit": "1"}, single=True)
        if not existing:
            raise HTTPException(status_code=404, detail="Delivery zone not found")
        if updates:
            sb_updates = dict(updates)
            if "is_active" in sb_updates:
                sb_updates["is_active"] = bool(sb_updates["is_active"])
            row = sb_patch("delivery_zones", {"id": f"eq.{zone_id}"}, sb_updates)
        else:
            row = existing
        return {"zone": normalize_bool_fields(row, SIMPLE_ACTIVE_FIELDS)}

    with get_connection() as conn:
        existing = conn.execute("SELECT * FROM delivery_zones WHERE id = ?", (zone_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Delivery zone not found")
        if updates:
            set_clause = ", ".join(f"{k} = ?" for k in updates)
            conn.execute(
                f"UPDATE delivery_zones SET {set_clause} WHERE id = ?",
                (*updates.values(), zone_id),
            )
        row = conn.execute("SELECT * FROM delivery_zones WHERE id = ?", (zone_id,)).fetchone()
    return {"zone": dict(row)}