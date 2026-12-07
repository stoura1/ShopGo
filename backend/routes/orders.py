import csv
import io
import random
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse

from ..auth import get_current_user, get_current_user_optional, require_admin
from ..database import get_connection
from ..schemas import CreateOrderRequest, OrderStatusUpdate
from ..supabase_client import (
    ORDER_BOOL_FIELDS,
    SETTINGS_BOOL_FIELDS,
    is_supabase_enabled,
    normalize_bool_fields,
    sb_insert,
    sb_patch,
    sb_rpc,
    sb_select,
)
from .store import compute_delivery_quote, resolve_supabase_delivery_quote

router = APIRouter(prefix="/api", tags=["orders"])


def _attach_items(conn, orders_rows):
    result = []
    for row in orders_rows:
        order = dict(row)
        items = conn.execute(
            "SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC",
            (order["id"],),
        ).fetchall()
        order["items"] = [dict(i) for i in items]
        result.append(order)
    return result


def _format_sb_order(row: dict) -> dict:
    order = normalize_bool_fields(row, ORDER_BOOL_FIELDS)
    items = order.get("items") or []
    order["items"] = sorted(items, key=lambda x: x.get("id", 0))
    return order


def _validate_delivery_location(payload: CreateOrderRequest) -> None:
    has_address = len((payload.customer_address or "").strip()) >= 2
    has_gps = payload.customer_lat is not None and payload.customer_lng is not None
    if not has_address and not has_gps:
        raise HTTPException(
            status_code=400,
            detail="يرجى إدخال عنوان التوصيل أو تحديد الموقع عبر GPS",
        )


@router.post("/orders", status_code=201)
def create_order(
    payload: CreateOrderRequest,
    user: Optional[dict] = Depends(get_current_user_optional),
):
    _validate_delivery_location(payload)
    if is_supabase_enabled():
        settings = normalize_bool_fields(
            sb_select("store_settings", {"id": "eq.1", "limit": "1"}, single=True),
            SETTINGS_BOOL_FIELDS,
        )
        if not settings or not settings["is_open"]:
            raise HTTPException(status_code=400, detail="Store is currently closed for new orders")

        product_ids = list({item.product_id for item in payload.items})
        ids_str = ",".join(str(pid) for pid in product_ids)
        prods_list = sb_select(
            "products",
            {"id": f"in.({ids_str})", "is_active": "eq.true"},
        ) or []
        prod_map = {p["id"]: p for p in prods_list}

        subtotal = 0.0
        prepared_items = []
        for item in payload.items:
            prod = prod_map.get(item.product_id)
            if not prod:
                raise HTTPException(status_code=404, detail=f"Product #{item.product_id} unavailable")
            if prod["stock"] < item.quantity:
                raise HTTPException(
                    status_code=400,
                    detail=f"Insufficient stock for {prod['name_ar']} ({prod['stock']} left)",
                )
            unit_price = prod["discount_price"] if prod["discount_price"] is not None else prod["price"]
            line_total = round(float(unit_price) * item.quantity, 3)
            subtotal += line_total
            prepared_items.append((prod, item.quantity, float(unit_price), line_total))

        subtotal = round(subtotal, 3)
        quote = resolve_supabase_delivery_quote(
            settings,
            payload.imada_id,
            subtotal,
            payload.customer_lat,
            payload.customer_lng,
            strict_imada=bool(settings["enable_mornag_zones"]),
        )
        delivery_fee = quote["delivery_fee"]
        imada = quote["imada"]
        distance_km = quote["distance_km"]
        total = round(subtotal + delivery_fee, 3)
        order_number = f"FM-{datetime.now(timezone.utc).strftime('%y%m%d')}-{random.randint(1000, 9999)}"

        decremented = []
        try:
            for prod, qty, _up, _lt in prepared_items:
                sb_rpc("adjust_product_stock", {"p_product_id": prod["id"], "p_delta": -qty})
                decremented.append((prod["id"], qty))
        except HTTPException:
            for pid, qty in decremented:
                sb_rpc("adjust_product_stock", {"p_product_id": pid, "p_delta": qty})
            raise HTTPException(status_code=400, detail="Insufficient stock while confirming order")

        created_order = sb_insert(
            "orders",
            {
                "order_number": order_number,
                "user_id": user["id"] if user else None,
                "customer_name": payload.customer_name.strip(),
                "customer_phone": payload.customer_phone.strip(),
                "customer_address": payload.customer_address.strip(),
                "notes": payload.notes.strip(),
                "payment_method": payload.payment_method,
                "status": "new",
                "subtotal": subtotal,
                "delivery_fee": delivery_fee,
                "total": total,
                "imada_id": imada["id"] if imada else None,
                "imada_name_ar": imada["name_ar"] if imada else "",
                "imada_name_fr": imada["name_fr"] if imada else "",
                "customer_lat": payload.customer_lat if settings["enable_gps_location"] else None,
                "customer_lng": payload.customer_lng if settings["enable_gps_location"] else None,
                "distance_km": distance_km,
                "phone_confirmed": False,
            },
        )
        order_id = created_order["id"]
        items_payload = [
            {
                "order_id": order_id,
                "product_id": prod["id"],
                "product_name_ar": prod["name_ar"],
                "product_name_fr": prod["name_fr"],
                "unit_price": unit_price,
                "quantity": qty,
                "line_total": line_total,
            }
            for prod, qty, unit_price, line_total in prepared_items
        ]
        created_items = sb_insert("order_items", items_payload, single=False)
        created_order["items"] = created_items or []
        return {"order": _format_sb_order(created_order)}

    with get_connection() as conn:
        settings = conn.execute("SELECT * FROM store_settings WHERE id = 1").fetchone()
        if not settings["is_open"]:
            raise HTTPException(status_code=400, detail="Store is currently closed for new orders")

        subtotal = 0.0
        prepared_items = []

        for item in payload.items:
            prod = conn.execute(
                "SELECT * FROM products WHERE id = ? AND is_active = 1",
                (item.product_id,),
            ).fetchone()
            if not prod:
                raise HTTPException(status_code=404, detail=f"Product #{item.product_id} unavailable")
            if prod["stock"] < item.quantity:
                raise HTTPException(
                    status_code=400,
                    detail=f"Insufficient stock for {prod['name_ar']} ({prod['stock']} left)",
                )
            unit_price = prod["discount_price"] if prod["discount_price"] is not None else prod["price"]
            line_total = round(unit_price * item.quantity, 3)
            subtotal += line_total
            prepared_items.append((prod, item.quantity, unit_price, line_total))

        subtotal = round(subtotal, 3)
        quote = compute_delivery_quote(
            conn,
            settings,
            payload.imada_id,
            subtotal,
            payload.customer_lat,
            payload.customer_lng,
            strict_imada=bool(settings["enable_mornag_zones"]),
        )
        delivery_fee = quote["delivery_fee"]
        imada = quote["imada"]
        distance_km = quote["distance_km"]
        total = round(subtotal + delivery_fee, 3)
        order_number = f"FM-{datetime.utcnow().strftime('%y%m%d')}-{random.randint(1000, 9999)}"

        cur = conn.execute(
            """
            INSERT INTO orders (
                order_number, user_id, customer_name, customer_phone, customer_address,
                notes, payment_method, status, subtotal, delivery_fee, total,
                imada_id, imada_name_ar, imada_name_fr, customer_lat, customer_lng, distance_km, phone_confirmed
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
            """,
            (
                order_number,
                user["id"] if user else None,
                payload.customer_name.strip(),
                payload.customer_phone.strip(),
                payload.customer_address.strip(),
                payload.notes.strip(),
                payload.payment_method,
                subtotal,
                delivery_fee,
                total,
                imada["id"] if imada else None,
                imada["name_ar"] if imada else "",
                imada["name_fr"] if imada else "",
                payload.customer_lat if settings["enable_gps_location"] else None,
                payload.customer_lng if settings["enable_gps_location"] else None,
                distance_km,
            ),
        )
        order_id = cur.lastrowid

        for prod, qty, unit_price, line_total in prepared_items:
            conn.execute(
                """
                INSERT INTO order_items (
                    order_id, product_id, product_name_ar, product_name_fr,
                    unit_price, quantity, line_total
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    order_id,
                    prod["id"],
                    prod["name_ar"],
                    prod["name_fr"],
                    unit_price,
                    qty,
                    line_total,
                ),
            )
            conn.execute(
                "UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?",
                (qty, prod["id"]),
            )

        order_row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        order = _attach_items(conn, [order_row])[0]
    return {"order": order}


@router.get("/orders/my")
def my_orders(user: dict = Depends(get_current_user)):
    if is_supabase_enabled():
        rows = sb_select(
            "orders",
            {"user_id": f"eq.{user['id']}", "select": "*,items:order_items(*)", "order": "id.desc"},
        ) or []
        return {"orders": [_format_sb_order(r) for r in rows]}

    with get_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC",
            (user["id"],),
        ).fetchall()
        orders = _attach_items(conn, rows)
    return {"orders": orders}


@router.get("/orders/track/{order_number}")
def track_order(order_number: str):
    clean = order_number.strip()
    if is_supabase_enabled():
        row = sb_select(
            "orders",
            {"order_number": f"eq.{clean}", "select": "*,items:order_items(*)", "limit": "1"},
            single=True,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Order not found")
        return {"order": _format_sb_order(row)}

    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM orders WHERE order_number = ?",
            (clean,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Order not found")
        order = _attach_items(conn, [row])[0]
    return {"order": order}


@router.get("/admin/orders")
def list_all_orders(
    status: Optional[str] = Query(default=None),
    _admin: dict = Depends(require_admin),
):
    if is_supabase_enabled():
        params = {"select": "*,items:order_items(*)", "order": "id.desc"}
        if status and status != "all":
            params["status"] = f"eq.{status}"
        rows = sb_select("orders", params) or []
        return {"orders": [_format_sb_order(r) for r in rows]}

    with get_connection() as conn:
        if status and status != "all":
            rows = conn.execute(
                "SELECT * FROM orders WHERE status = ? ORDER BY id DESC",
                (status,),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM orders ORDER BY id DESC").fetchall()
        orders = _attach_items(conn, rows)
    return {"orders": orders}


@router.patch("/admin/orders/{order_id}/status")
def update_order_status(
    order_id: int,
    payload: OrderStatusUpdate,
    _admin: dict = Depends(require_admin),
):
    if is_supabase_enabled():
        try:
            order = sb_rpc(
                "update_order_status_atomic",
                {"p_order_id": order_id, "p_new_status": payload.status},
            )
        except HTTPException as exc:
            if "ORDER_NOT_FOUND" in str(exc.detail):
                raise HTTPException(status_code=404, detail="Order not found")
            raise
        return {"order": _format_sb_order(order)}

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Order not found")

        old_status = row["status"]
        new_status = payload.status

        # Restore stock if transitioning into cancelled from a non-cancelled state
        if old_status != "cancelled" and new_status == "cancelled":
            items = conn.execute(
                "SELECT product_id, quantity FROM order_items WHERE order_id = ?",
                (order_id,),
            ).fetchall()
            for item in items:
                if item["product_id"]:
                    conn.execute(
                        "UPDATE products SET stock = stock + ? WHERE id = ?",
                        (item["quantity"], item["product_id"]),
                    )

        conn.execute(
            "UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?",
            (new_status, order_id),
        )
        updated = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        order = _attach_items(conn, [updated])[0]
    return {"order": order}


@router.patch("/admin/orders/{order_id}/phone-confirm")
def confirm_order_phone(order_id: int, _admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        row = sb_select("orders", {"id": f"eq.{order_id}", "select": "id,phone_confirmed", "limit": "1"}, single=True)
        if not row:
            raise HTTPException(status_code=404, detail="Order not found")
        new_bool = not bool(row["phone_confirmed"])
        sb_patch(
            "orders",
            {"id": f"eq.{order_id}"},
            {"phone_confirmed": new_bool, "updated_at": datetime.now(timezone.utc).isoformat()},
        )
        updated = sb_select(
            "orders",
            {"id": f"eq.{order_id}", "select": "*,items:order_items(*)", "limit": "1"},
            single=True,
        )
        return {"order": _format_sb_order(updated)}

    with get_connection() as conn:
        row = conn.execute("SELECT id, phone_confirmed FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Order not found")
        new_val = 0 if row["phone_confirmed"] else 1
        conn.execute(
            "UPDATE orders SET phone_confirmed = ?, updated_at = datetime('now') WHERE id = ?",
            (new_val, order_id),
        )
        updated = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        order = _attach_items(conn, [updated])[0]
    return {"order": order}


@router.get("/admin/analytics")
def get_analytics(_admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        return sb_rpc("get_admin_analytics")

    with get_connection() as conn:
        totals = conn.execute(
            """
            SELECT
                COUNT(*) AS total_orders,
                COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total ELSE 0 END), 0) AS total_revenue,
                COALESCE(SUM(CASE WHEN status != 'cancelled' AND date(created_at) = date('now') THEN total ELSE 0 END), 0) AS today_revenue,
                COUNT(CASE WHEN date(created_at) = date('now') THEN 1 END) AS today_orders,
                COUNT(CASE WHEN status IN ('new', 'preparing', 'delivering') THEN 1 END) AS pending_orders
            FROM orders
            """
        ).fetchone()

        customer_count = conn.execute(
            "SELECT COUNT(*) FROM users WHERE role = 'customer'"
        ).fetchone()[0]

        product_stats = conn.execute(
            """
            SELECT
                COUNT(*) AS total_products,
                COUNT(CASE WHEN stock <= 10 AND is_active = 1 THEN 1 END) AS low_stock_count
            FROM products
            """
        ).fetchone()

        low_stock_items = [
            dict(r)
            for r in conn.execute(
                "SELECT id, name_ar, name_fr, stock, price FROM products WHERE stock <= 10 AND is_active = 1 ORDER BY stock ASC LIMIT 8"
            ).fetchall()
        ]

        daily_sales = [
            dict(r)
            for r in conn.execute(
                """
                SELECT date(created_at) AS day,
                       COUNT(*) AS orders_count,
                       COALESCE(SUM(total), 0) AS revenue
                FROM orders
                WHERE status != 'cancelled'
                  AND date(created_at) >= date('now', '-6 days')
                GROUP BY date(created_at)
                ORDER BY day ASC
                """
            ).fetchall()
        ]

        top_products = [
            dict(r)
            for r in conn.execute(
                """
                SELECT product_name_ar, product_name_fr,
                       SUM(quantity) AS total_qty,
                       SUM(line_total) AS total_sales
                FROM order_items oi
                JOIN orders o ON o.id = oi.order_id
                WHERE o.status != 'cancelled'
                GROUP BY product_name_ar, product_name_fr
                ORDER BY total_qty DESC
                LIMIT 6
                """
            ).fetchall()
        ]

    return {
        "kpis": {
            "total_orders": totals["total_orders"],
            "total_revenue": round(totals["total_revenue"], 2),
            "today_revenue": round(totals["today_revenue"], 2),
            "today_orders": totals["today_orders"],
            "pending_orders": totals["pending_orders"],
            "customer_count": customer_count,
            "total_products": product_stats["total_products"],
            "low_stock_count": product_stats["low_stock_count"],
        },
        "low_stock_items": low_stock_items,
        "daily_sales": daily_sales,
        "top_products": top_products,
    }


@router.get("/admin/orders/export")
def export_orders_csv(_admin: dict = Depends(require_admin)):
    if is_supabase_enabled():
        rows = sb_select(
            "orders",
            {
                "select": "order_number,customer_name,customer_phone,customer_address,status,subtotal,delivery_fee,total,created_at",
                "order": "id.desc",
            },
        ) or []
        row_tuples = [
            [
                r["order_number"],
                r["customer_name"],
                r["customer_phone"],
                r["customer_address"],
                r["status"],
                r["subtotal"],
                r["delivery_fee"],
                r["total"],
                r["created_at"],
            ]
            for r in rows
        ]
    else:
        with get_connection() as conn:
            rows = conn.execute(
                "SELECT order_number, customer_name, customer_phone, customer_address, status, subtotal, delivery_fee, total, created_at FROM orders ORDER BY id DESC"
            ).fetchall()
            row_tuples = [list(r) for r in rows]

    buf = io.StringIO()
    buf.write("\ufeff")  # UTF-8 BOM for Excel Arabic support
    writer = csv.writer(buf)
    writer.writerow(
        ["Order #", "Customer", "Phone", "Address", "Status", "Subtotal", "Delivery Fee", "Total", "Created At"]
    )
    for r in row_tuples:
        writer.writerow(r)
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=orders_report.csv"},
    )
