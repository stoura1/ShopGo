import base64
import io
import math
import os
import uuid
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
import qrcode

from ..auth import require_admin
from ..database import UPLOADS_DIR, get_connection
from ..schemas import (
    CategoryPayload,
    ImageUploadBase64,
    ProductPayload,
    ProductQuickPatch,
)
from ..supabase_client import (
    PRODUCT_BOOL_FIELDS,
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

router = APIRouter(prefix="/api", tags=["catalog"])

_MIME_BY_EXT = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
}


def _flatten_sb_product(row: Optional[dict]) -> Optional[dict]:
    if not row:
        return row
    out = dict(row)
    cat = out.pop("categories", None)
    if isinstance(cat, dict):
        out["category_name_ar"] = cat.get("name_ar", "")
        out["category_name_fr"] = cat.get("name_fr", "")
        if "icon" in cat:
            out["category_icon"] = cat["icon"]
    return normalize_bool_fields(out, PRODUCT_BOOL_FIELDS)


def _get_sb_product(product_id: int) -> Optional[dict]:
    row = sb_select(
        "products",
        {"id": f"eq.{product_id}", "select": "*,categories(name_ar,name_fr,icon)", "limit": "1"},
        single=True,
    )
    return _flatten_sb_product(row)


@router.get("/categories")
def list_categories(include_inactive: bool = False):
    if is_supabase_enabled():
        rows = sb_rpc("list_categories_with_counts", {"p_include_inactive": include_inactive}) or []
        return {"categories": [normalize_bool_fields(r, SIMPLE_ACTIVE_FIELDS) for r in rows]}

    with get_connection() as conn:
        if include_inactive:
            rows = conn.execute(
                """
                SELECT c.*, COUNT(p.id) AS product_count
                FROM categories c
                LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
                GROUP BY c.id
                ORDER BY c.sort_order ASC, c.id ASC
                """
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT c.*, COUNT(p.id) AS product_count
                FROM categories c
                LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
                WHERE c.is_active = 1
                GROUP BY c.id
                ORDER BY c.sort_order ASC, c.id ASC
                """
            ).fetchall()
    return {"categories": [dict(r) for r in rows]}


@router.post("/admin/categories")
def create_category(payload: CategoryPayload, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        data = payload.model_dump()
        data["is_active"] = bool(data["is_active"])
        row = sb_insert("categories", data)
        return {"category": normalize_bool_fields(row, SIMPLE_ACTIVE_FIELDS)}

    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO categories (name_ar, name_fr, icon, color, sort_order, is_active)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                payload.name_ar,
                payload.name_fr,
                payload.icon,
                payload.color,
                payload.sort_order,
                payload.is_active,
            ),
        )
        row = conn.execute("SELECT * FROM categories WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"category": dict(row)}


@router.put("/admin/categories/{category_id}")
def update_category(
    category_id: int, payload: CategoryPayload, _admin: dict = Depends(require_admin)
):
    if is_supabase_enabled():
        data = payload.model_dump()
        data["is_active"] = bool(data["is_active"])
        row = sb_patch("categories", {"id": f"eq.{category_id}"}, data)
        if not row:
            raise HTTPException(status_code=404, detail="Category not found")
        return {"category": normalize_bool_fields(row, SIMPLE_ACTIVE_FIELDS)}

    with get_connection() as conn:
        existing = conn.execute("SELECT id FROM categories WHERE id = ?", (category_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Category not found")
        conn.execute(
            """
            UPDATE categories SET
                name_ar = ?, name_fr = ?, icon = ?, color = ?, sort_order = ?, is_active = ?
            WHERE id = ?
            """,
            (
                payload.name_ar,
                payload.name_fr,
                payload.icon,
                payload.color,
                payload.sort_order,
                payload.is_active,
                category_id,
            ),
        )
        row = conn.execute("SELECT * FROM categories WHERE id = ?", (category_id,)).fetchone()
    return {"category": dict(row)}


@router.delete("/admin/categories/{category_id}")
def delete_category(category_id: int, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        deleted = sb_delete("categories", {"id": f"eq.{category_id}"})
        if not deleted:
            raise HTTPException(status_code=404, detail="Category not found")
        return {"deleted": True, "id": category_id}

    with get_connection() as conn:
        cur = conn.execute("DELETE FROM categories WHERE id = ?", (category_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Category not found")
    return {"deleted": True, "id": category_id}


@router.get("/products")
def list_products(
    category_id: Optional[int] = None,
    q: Optional[str] = Query(default=None),
    featured: Optional[bool] = None,
    discounted: Optional[bool] = None,
    in_stock_only: Optional[bool] = None,
    max_price: Optional[float] = None,
    orderby: str = Query(default="popularity"),
    page: Optional[int] = Query(default=None, ge=1),
    per_page: int = Query(default=48, ge=1, le=500),
    include_inactive: bool = False,
):
    if is_supabase_enabled():
        res = sb_rpc(
            "list_products_page",
            {
                "p_category_id": category_id,
                "p_q": q,
                "p_featured": featured,
                "p_discounted": discounted,
                "p_in_stock_only": in_stock_only,
                "p_max_price": max_price,
                "p_orderby": orderby,
                "p_page": page,
                "p_per_page": per_page,
                "p_include_inactive": include_inactive,
            },
        ) or {"total": 0, "products": []}
        total = int(res.get("total", 0))
        products = [normalize_bool_fields(p, PRODUCT_BOOL_FIELDS) for p in (res.get("products") or [])]
        total_pages = max(1, math.ceil(total / per_page)) if page is not None else 1
        return {
            "products": products,
            "total": total,
            "page": page or 1,
            "per_page": per_page,
            "total_pages": total_pages,
        }

    clauses = []
    params = []
    if not include_inactive:
        clauses.append("p.is_active = 1")
        clauses.append("c.is_active = 1")
    if category_id is not None:
        clauses.append("p.category_id = ?")
        params.append(category_id)
    if featured:
        clauses.append("p.is_featured = 1")
    if discounted:
        clauses.append("p.discount_price IS NOT NULL AND p.discount_price < p.price")
    if in_stock_only:
        clauses.append("p.stock > 0")
    if max_price is not None:
        clauses.append("COALESCE(p.discount_price, p.price) <= ?")
        params.append(max_price)
    if q:
        like = f"%{q.strip()}%"
        clauses.append(
            "(p.name_ar LIKE ? OR p.name_fr LIKE ? OR p.description_ar LIKE ? OR p.description_fr LIKE ? OR p.barcode LIKE ?)"
        )
        params.extend([like, like, like, like, like])

    order_map = {
        "popularity": "sold_qty DESC, p.is_featured DESC, p.id ASC",
        "price_asc": "COALESCE(p.discount_price, p.price) ASC, p.id ASC",
        "price_desc": "COALESCE(p.discount_price, p.price) DESC, p.id ASC",
        "newest": "p.id DESC",
        "discount": "(CASE WHEN p.discount_price IS NOT NULL THEN (p.price - p.discount_price) / p.price ELSE 0 END) DESC, p.id ASC",
    }
    order_sql = order_map.get(orderby, order_map["popularity"])

    where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    with get_connection() as conn:
        total = conn.execute(
            f"""
            SELECT COUNT(*)
            FROM products p
            JOIN categories c ON c.id = p.category_id
            {where_sql}
            """,
            tuple(params),
        ).fetchone()[0]

        limit_sql = ""
        query_params = list(params)
        if page is not None:
            offset = (page - 1) * per_page
            limit_sql = "LIMIT ? OFFSET ?"
            query_params.extend([per_page, offset])

        rows = conn.execute(
            f"""
            SELECT p.*, c.name_ar AS category_name_ar, c.name_fr AS category_name_fr, c.icon AS category_icon,
                   COALESCE(SUM(oi.quantity), 0) AS sold_qty
            FROM products p
            JOIN categories c ON c.id = p.category_id
            LEFT JOIN order_items oi ON oi.product_id = p.id
            {where_sql}
            GROUP BY p.id
            ORDER BY {order_sql}
            {limit_sql}
            """,
            tuple(query_params),
        ).fetchall()

    total_pages = max(1, math.ceil(total / per_page)) if page is not None else 1
    return {
        "products": [dict(r) for r in rows],
        "total": total,
        "page": page or 1,
        "per_page": per_page,
        "total_pages": total_pages,
    }


@router.get("/barcode/lookup/{code}")
def lookup_by_barcode(code: str):
    clean = code.strip()
    if is_supabase_enabled():
        row = sb_select(
            "products",
            {"barcode": f"eq.{clean}", "select": "*,categories(name_ar,name_fr,icon)", "limit": "1"},
            single=True,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Product barcode not found")
        return {"product": _flatten_sb_product(row)}

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT p.*, c.name_ar AS category_name_ar, c.name_fr AS category_name_fr
            FROM products p
            JOIN categories c ON c.id = p.category_id
            WHERE p.barcode = ?
            """,
            (clean,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Product barcode not found")
    return {"product": dict(row)}


@router.get("/products/{product_id}/qrcode")
def product_qrcode(product_id: int):
    if is_supabase_enabled():
        row = sb_select(
            "products",
            {"id": f"eq.{product_id}", "select": "id,barcode,name_fr,price,discount_price", "limit": "1"},
            single=True,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Product not found")
    else:
        with get_connection() as conn:
            row = conn.execute(
                "SELECT id, barcode, name_fr, price, discount_price FROM products WHERE id = ?",
                (product_id,),
            ).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Product not found")
    code_val = row["barcode"] or f"FM-{row['id']:06d}"
    img = qrcode.make(code_val)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return StreamingResponse(buf, media_type="image/png")


@router.get("/products/{product_id}")
def get_product(product_id: int):
    if is_supabase_enabled():
        prod = _get_sb_product(product_id)
        if not prod:
            raise HTTPException(status_code=404, detail="Product not found")
        return {"product": prod}

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT p.*, c.name_ar AS category_name_ar, c.name_fr AS category_name_fr
            FROM products p
            JOIN categories c ON c.id = p.category_id
            WHERE p.id = ?
            """,
            (product_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Product not found")
    return {"product": dict(row)}


@router.post("/admin/products")
def create_product(payload: ProductPayload, _admin: dict = Depends(require_admin)):
    if payload.discount_price is not None and payload.discount_price >= payload.price:
        raise HTTPException(status_code=400, detail="Discount price must be less than regular price")
    if is_supabase_enabled():
        cat = sb_select("categories", {"id": f"eq.{payload.category_id}", "select": "id", "limit": "1"}, single=True)
        if not cat:
            raise HTTPException(status_code=404, detail="Category not found")
        data = {
            "category_id": payload.category_id,
            "name_ar": payload.name_ar,
            "name_fr": payload.name_fr,
            "description_ar": payload.description_ar,
            "description_fr": payload.description_fr,
            "unit_ar": payload.unit_ar,
            "unit_fr": payload.unit_fr,
            "price": round(payload.price, 3),
            "discount_price": round(payload.discount_price, 3) if payload.discount_price is not None else None,
            "stock": payload.stock,
            "image_url": payload.image_url,
            "barcode": payload.barcode.strip(),
            "is_featured": bool(payload.is_featured),
            "is_active": bool(payload.is_active),
        }
        created = sb_insert("products", data)
        new_id = created["id"]
        if not payload.barcode.strip():
            sb_patch("products", {"id": f"eq.{new_id}"}, {"barcode": f"619{new_id:010d}"})
        return {"product": _get_sb_product(new_id)}

    with get_connection() as conn:
        cat = conn.execute("SELECT id FROM categories WHERE id = ?", (payload.category_id,)).fetchone()
        if not cat:
            raise HTTPException(status_code=404, detail="Category not found")
        cur = conn.execute(
            """
            INSERT INTO products (
                category_id, name_ar, name_fr, description_ar, description_fr,
                unit_ar, unit_fr, price, discount_price, stock, image_url,
                barcode, is_featured, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.category_id,
                payload.name_ar,
                payload.name_fr,
                payload.description_ar,
                payload.description_fr,
                payload.unit_ar,
                payload.unit_fr,
                round(payload.price, 3),
                round(payload.discount_price, 3) if payload.discount_price is not None else None,
                payload.stock,
                payload.image_url,
                payload.barcode.strip(),
                payload.is_featured,
                payload.is_active,
            ),
        )
        new_id = cur.lastrowid
        if not payload.barcode.strip():
            conn.execute("UPDATE products SET barcode = ? WHERE id = ?", (f"619{new_id:010d}", new_id))
        row = conn.execute(
            """
            SELECT p.*, c.name_ar AS category_name_ar, c.name_fr AS category_name_fr
            FROM products p JOIN categories c ON c.id = p.category_id
            WHERE p.id = ?
            """,
            (new_id,),
        ).fetchone()
    return {"product": dict(row)}


@router.put("/admin/products/{product_id}")
def update_product(
    product_id: int, payload: ProductPayload, _admin: dict = Depends(require_admin)
):
    if payload.discount_price is not None and payload.discount_price >= payload.price:
        raise HTTPException(status_code=400, detail="Discount price must be less than regular price")
    if is_supabase_enabled():
        existing = sb_select("products", {"id": f"eq.{product_id}", "select": "id", "limit": "1"}, single=True)
        if not existing:
            raise HTTPException(status_code=404, detail="Product not found")
        data = {
            "category_id": payload.category_id,
            "name_ar": payload.name_ar,
            "name_fr": payload.name_fr,
            "description_ar": payload.description_ar,
            "description_fr": payload.description_fr,
            "unit_ar": payload.unit_ar,
            "unit_fr": payload.unit_fr,
            "price": round(payload.price, 3),
            "discount_price": round(payload.discount_price, 3) if payload.discount_price is not None else None,
            "stock": payload.stock,
            "image_url": payload.image_url,
            "barcode": payload.barcode.strip(),
            "is_featured": bool(payload.is_featured),
            "is_active": bool(payload.is_active),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        sb_patch("products", {"id": f"eq.{product_id}"}, data)
        return {"product": _get_sb_product(product_id)}

    with get_connection() as conn:
        existing = conn.execute("SELECT id FROM products WHERE id = ?", (product_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Product not found")
        conn.execute(
            """
            UPDATE products SET
                category_id = ?, name_ar = ?, name_fr = ?, description_ar = ?, description_fr = ?,
                unit_ar = ?, unit_fr = ?, price = ?, discount_price = ?, stock = ?,
                image_url = ?, barcode = ?, is_featured = ?, is_active = ?, updated_at = datetime('now')
            WHERE id = ?
            """,
            (
                payload.category_id,
                payload.name_ar,
                payload.name_fr,
                payload.description_ar,
                payload.description_fr,
                payload.unit_ar,
                payload.unit_fr,
                round(payload.price, 3),
                round(payload.discount_price, 3) if payload.discount_price is not None else None,
                payload.stock,
                payload.image_url,
                payload.barcode.strip(),
                payload.is_featured,
                payload.is_active,
                product_id,
            ),
        )
        row = conn.execute(
            """
            SELECT p.*, c.name_ar AS category_name_ar, c.name_fr AS category_name_fr
            FROM products p JOIN categories c ON c.id = p.category_id
            WHERE p.id = ?
            """,
            (product_id,),
        ).fetchone()
    return {"product": dict(row)}


@router.patch("/admin/products/{product_id}")
def quick_patch_product(
    product_id: int, payload: ProductQuickPatch, _admin: dict = Depends(require_admin)
):
    if is_supabase_enabled():
        existing = sb_select("products", {"id": f"eq.{product_id}", "select": "*", "limit": "1"}, single=True)
        if not existing:
            raise HTTPException(status_code=404, detail="Product not found")

        updates = {}
        if payload.price is not None:
            updates["price"] = payload.price
        if payload.clear_discount:
            updates["discount_price"] = None
        elif payload.discount_price is not None:
            target_price = payload.price if payload.price is not None else existing["price"]
            if payload.discount_price >= target_price:
                raise HTTPException(status_code=400, detail="Discount price must be less than regular price")
            updates["discount_price"] = payload.discount_price
        if payload.stock is not None:
            updates["stock"] = payload.stock
        if payload.is_featured is not None:
            updates["is_featured"] = bool(payload.is_featured)
        if payload.is_active is not None:
            updates["is_active"] = bool(payload.is_active)
        if payload.name_ar is not None:
            updates["name_ar"] = payload.name_ar
        if payload.name_fr is not None:
            updates["name_fr"] = payload.name_fr
        if payload.barcode is not None:
            updates["barcode"] = payload.barcode.strip()

        if updates:
            updates["updated_at"] = datetime.now(timezone.utc).isoformat()
            sb_patch("products", {"id": f"eq.{product_id}"}, updates)
        return {"product": _get_sb_product(product_id)}

    with get_connection() as conn:
        existing = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Product not found")

        updates = {}
        if payload.price is not None:
            updates["price"] = payload.price
        if payload.clear_discount:
            updates["discount_price"] = None
        elif payload.discount_price is not None:
            target_price = payload.price if payload.price is not None else existing["price"]
            if payload.discount_price >= target_price:
                raise HTTPException(status_code=400, detail="Discount price must be less than regular price")
            updates["discount_price"] = payload.discount_price
        if payload.stock is not None:
            updates["stock"] = payload.stock
        if payload.is_featured is not None:
            updates["is_featured"] = payload.is_featured
        if payload.is_active is not None:
            updates["is_active"] = payload.is_active
        if payload.name_ar is not None:
            updates["name_ar"] = payload.name_ar
        if payload.name_fr is not None:
            updates["name_fr"] = payload.name_fr
        if payload.barcode is not None:
            updates["barcode"] = payload.barcode.strip()

        if updates:
            set_clause = ", ".join(f"{k} = ?" for k in updates)
            conn.execute(
                f"UPDATE products SET {set_clause}, updated_at = datetime('now') WHERE id = ?",
                (*updates.values(), product_id),
            )

        row = conn.execute(
            """
            SELECT p.*, c.name_ar AS category_name_ar, c.name_fr AS category_name_fr
            FROM products p JOIN categories c ON c.id = p.category_id
            WHERE p.id = ?
            """,
            (product_id,),
        ).fetchone()
    return {"product": dict(row)}


@router.delete("/admin/products/{product_id}")
def delete_product(product_id: int, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        deleted = sb_delete("products", {"id": f"eq.{product_id}"})
        if not deleted:
            raise HTTPException(status_code=404, detail="Product not found")
        return {"deleted": True, "id": product_id}

    with get_connection() as conn:
        cur = conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Product not found")
    return {"deleted": True, "id": product_id}


@router.post("/admin/upload")
def upload_image(payload: ImageUploadBase64, _admin: dict = Depends(require_admin)):
    folder = payload.folder if payload.folder in {"banners", "branding", "ads"} else "products"
    raw_b64 = payload.data_base64
    if "," in raw_b64:
        raw_b64 = raw_b64.split(",", 1)[1]
    try:
        binary = base64.b64decode(raw_b64)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 image data")

    if len(binary) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image exceeds 5 MB limit")

    ext = os.path.splitext(payload.filename)[1].lower()
    if ext not in _MIME_BY_EXT:
        ext = ".png"

    filename = f"{uuid.uuid4().hex[:12]}{ext}"
    if is_supabase_enabled():
        public_url = sb_upload_bytes(f"{folder}/{filename}", binary, _MIME_BY_EXT[ext])
        return {"url": public_url}

    target_dir = os.path.join(UPLOADS_DIR, folder)
    os.makedirs(target_dir, exist_ok=True)
    target_path = os.path.join(target_dir, filename)
    with open(target_path, "wb") as f:
        f.write(binary)

    return {"url": f"/uploads/{folder}/{filename}"}
