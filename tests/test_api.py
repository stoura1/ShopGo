import base64
import os
import subprocess
import sys
import time
import unittest
import requests

PORT = 8765
BASE_URL = f"http://127.0.0.1:{PORT}"


class FreshMarketE2ETest(unittest.TestCase):
    proc = None

    @classmethod
    def setUpClass(cls):
        env = os.environ.copy()
        env["FRESHMARKET_DB"] = os.path.join(os.path.dirname(__file__), "test_grocery.db")
        if os.path.exists(env["FRESHMARKET_DB"]):
            os.remove(env["FRESHMARKET_DB"])
        cls.proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", str(PORT)],
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        for _ in range(30):
            try:
                r = requests.get(f"{BASE_URL}/api/health", timeout=1)
                if r.status_code == 200:
                    return
            except Exception:
                time.sleep(0.25)
        raise RuntimeError("Server failed to start")

    @classmethod
    def tearDownClass(cls):
        if cls.proc:
            cls.proc.terminate()
            cls.proc.wait(timeout=5)
        db_file = os.path.join(os.path.dirname(__file__), "test_grocery.db")
        for suffix in ("", "-wal", "-shm"):
            p = db_file + suffix
            if os.path.exists(p):
                try:
                    os.remove(p)
                except OSError:
                    pass

    def test_01_public_pages_and_assets(self):
        for path in ["/", "/admin", "/mobile", "/manifest.json", "/sw.js", "/api/store/settings", "/api/categories", "/api/products", "/api/banners"]:
            r = requests.get(f"{BASE_URL}{path}", timeout=5)
            self.assertEqual(r.status_code, 200, f"Failed {path}")

        home_html = requests.get(f"{BASE_URL}/", timeout=5).text
        self.assertNotIn("admin-live-bar", home_html)
        self.assertNotIn("/admin", home_html)
        self.assertNotIn("بوابة الإدارة", home_html)
        self.assertIn("banners-strip", home_html)
        self.assertIn("orderby-select", home_html)
        self.assertIn("ShopGo", home_html)
        self.assertNotIn("FreshMarket", home_html)

        mobile_html = requests.get(f"{BASE_URL}/mobile", timeout=5).text
        self.assertIn("ShopGo", mobile_html)
        self.assertNotIn("FreshMarket", mobile_html)
        self.assertNotIn('href="/"', mobile_html)

        manifest = requests.get(f"{BASE_URL}/manifest.json", timeout=5).json()
        self.assertEqual(manifest["name"], "ShopGo")
        self.assertEqual(manifest["short_name"], "ShopGo")

        sf_js = requests.get(f"{BASE_URL}/static/js/storefront.js", timeout=5).text
        self.assertNotIn("/admin", sf_js)
        self.assertIn("banner-strip-track", sf_js)

        for order in ("popularity", "price_asc", "price_desc", "newest", "discount"):
            rp = requests.get(f"{BASE_URL}/api/products?orderby={order}&in_stock_only=true", timeout=5)
            self.assertEqual(rp.status_code, 200)
            self.assertTrue(len(rp.json()["products"]) > 0)

        qr = requests.get(f"{BASE_URL}/api/qrcode?url=http://127.0.0.1:8000/mobile", timeout=5)
        self.assertEqual(qr.status_code, 200)
        self.assertEqual(qr.headers["content-type"], "image/png")

    def test_02_auth_and_permissions(self):
        # Customer cannot access admin routes
        r_cust = requests.post(f"{BASE_URL}/api/auth/login", json={"email": "user@freshmarket.com", "password": "user123"})
        self.assertEqual(r_cust.status_code, 200)
        cust_token = r_cust.json()["token"]
        r_forbid = requests.get(f"{BASE_URL}/api/admin/orders", headers={"Authorization": f"Bearer {cust_token}"})
        self.assertEqual(r_forbid.status_code, 403)

        # Admin login succeeds
        r_adm = requests.post(f"{BASE_URL}/api/auth/login", json={"email": "admin@freshmarket.com", "password": "admin123"})
        self.assertEqual(r_adm.status_code, 200)
        self.__class__.admin_token = r_adm.json()["token"]

    def test_03_admin_crud_and_order_flow(self):
        headers = {"Authorization": f"Bearer {self.admin_token}"}

        # Create product with 3-decimal price and barcode
        r_prod = requests.post(
            f"{BASE_URL}/api/admin/products",
            headers=headers,
            json={
                "category_id": 1,
                "name_ar": "فراولة طازجة",
                "name_fr": "Fraises Fraîches",
                "price": 1.250,
                "discount_price": 0.950,
                "stock": 10,
                "barcode": "6199999000123",
                "unit_ar": "500 غ",
                "unit_fr": "500 g",
            },
        )
        self.assertEqual(r_prod.status_code, 200)
        pid = r_prod.json()["product"]["id"]

        # Barcode lookup & QR code image & search by barcode & pagination
        r_bc = requests.get(f"{BASE_URL}/api/barcode/lookup/6199999000123")
        self.assertEqual(r_bc.status_code, 200)
        self.assertEqual(r_bc.json()["product"]["id"], pid)

        r_pqr = requests.get(f"{BASE_URL}/api/products/{pid}/qrcode")
        self.assertEqual(r_pqr.status_code, 200)
        self.assertEqual(r_pqr.headers["content-type"], "image/png")

        r_pag = requests.get(f"{BASE_URL}/api/products?page=1&per_page=5")
        self.assertEqual(r_pag.status_code, 200)
        self.assertLessEqual(len(r_pag.json()["products"]), 5)
        self.assertGreaterEqual(r_pag.json()["total"], 1)

        # Quick patch price
        r_patch = requests.patch(f"{BASE_URL}/api/admin/products/{pid}", headers=headers, json={"stock": 8})
        self.assertEqual(r_patch.status_code, 200)
        self.assertEqual(r_patch.json()["product"]["stock"], 8)

        # Upload base64 1x1 PNG
        png_1x1 = base64.b64encode(
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00\x00\x04\x00\x01\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
        ).decode("ascii")
        r_up = requests.post(
            f"{BASE_URL}/api/admin/upload",
            headers=headers,
            json={"filename": "test.png", "folder": "products", "data_base64": png_1x1},
        )
        self.assertEqual(r_up.status_code, 200)
        uploaded_url = r_up.json()["url"]
        self.assertTrue(uploaded_url.startswith("/uploads/products/"))

        # Verify 14 Mornag Imadas
        r_zones = requests.get(f"{BASE_URL}/api/delivery/zones")
        self.assertEqual(r_zones.status_code, 200)
        zones = r_zones.json()["zones"]
        self.assertEqual(len(zones), 14)

        # Quote for distance Imada (الخليدية id=8) with GPS coordinates
        dist_zone = next(z for z in zones if z["pricing_mode"] == "distance")
        r_qdist = requests.post(
            f"{BASE_URL}/api/delivery/quote",
            json={"imada_id": dist_zone["id"], "subtotal": 2.85, "lat": 36.6300, "lng": 10.2200},
        )
        self.assertEqual(r_qdist.status_code, 200)
        qd = r_qdist.json()
        self.assertEqual(qd["mode"], "distance")
        self.assertAlmostEqual(qd["delivery_fee"], round(qd["distance_km"] * 0.600, 3), places=3)

        # Order without imada_id fails when Mornag zones enabled
        r_ord_bad = requests.post(
            f"{BASE_URL}/api/orders",
            json={
                "customer_name": "Test Buyer",
                "customer_phone": "0550112233",
                "customer_address": "Rue Test 1",
                "items": [{"product_id": pid, "quantity": 3}],
            },
        )
        self.assertEqual(r_ord_bad.status_code, 400)

        # Order with neither address nor GPS fails
        r_ord_noloc = requests.post(
            f"{BASE_URL}/api/orders",
            json={
                "customer_name": "Test Buyer",
                "customer_phone": "0550112233",
                "customer_address": "",
                "imada_id": zones[0]["id"],
                "items": [{"product_id": pid, "quantity": 1}],
            },
        )
        self.assertEqual(r_ord_noloc.status_code, 400)

        # Order with GPS only (empty address) succeeds
        r_ord_gps = requests.post(
            f"{BASE_URL}/api/orders",
            json={
                "customer_name": "GPS Buyer",
                "customer_phone": "22334455",
                "customer_address": "",
                "imada_id": zones[0]["id"],
                "customer_lat": 36.6810,
                "customer_lng": 10.2950,
                "items": [{"product_id": pid, "quantity": 1}],
            },
        )
        self.assertEqual(r_ord_gps.status_code, 201)
        requests.patch(
            f"{BASE_URL}/api/admin/orders/{r_ord_gps.json()['order']['id']}/status",
            headers=headers,
            json={"status": "cancelled"},
        )

        # Place order in Imada 1 (مرناق, fixed 2.000 DT) -> 2.850 + 2.000 = 4.850
        r_ord = requests.post(
            f"{BASE_URL}/api/orders",
            json={
                "customer_name": "Test Buyer",
                "customer_phone": "22112233",
                "customer_address": "مرناق المركز",
                "imada_id": zones[0]["id"],
                "customer_lat": 36.6810,
                "customer_lng": 10.2950,
                "items": [{"product_id": pid, "quantity": 3}],
            },
        )
        self.assertEqual(r_ord.status_code, 201)
        ord_data = r_ord.json()["order"]
        self.assertEqual(ord_data["subtotal"], 2.85)
        self.assertEqual(ord_data["delivery_fee"], 2.0)
        self.assertEqual(ord_data["total"], 4.85)
        self.assertEqual(ord_data["imada_name_ar"], "مرناق")
        self.assertEqual(ord_data["phone_confirmed"], 0)

        # Admin confirms order by phone
        r_pconf = requests.patch(
            f"{BASE_URL}/api/admin/orders/{ord_data['id']}/phone-confirm",
            headers=headers,
        )
        self.assertEqual(r_pconf.status_code, 200)
        self.assertEqual(r_pconf.json()["order"]["phone_confirmed"], 1)

        # Admin disables distance pricing -> distance Imada falls back to fixed_fee
        requests.put(
            f"{BASE_URL}/api/admin/store/settings",
            headers=headers,
            json={"enable_distance_pricing": 0},
        )
        r_qfallback = requests.post(
            f"{BASE_URL}/api/delivery/quote",
            json={"imada_id": dist_zone["id"], "subtotal": 2.85, "lat": 36.6300, "lng": 10.2200},
        )
        self.assertEqual(r_qfallback.json()["mode"], "fixed")
        self.assertEqual(r_qfallback.json()["delivery_fee"], dist_zone["fixed_fee"])

        r_chk = requests.get(f"{BASE_URL}/api/products/{pid}")
        self.assertEqual(r_chk.json()["product"]["stock"], 5)

        # Cancel order -> stock restored to 8
        r_cancel = requests.patch(
            f"{BASE_URL}/api/admin/orders/{ord_data['id']}/status",
            headers=headers,
            json={"status": "cancelled"},
        )
        self.assertEqual(r_cancel.status_code, 200)
        r_chk2 = requests.get(f"{BASE_URL}/api/products/{pid}")
        self.assertEqual(r_chk2.json()["product"]["stock"], 8)

        # Update store settings, branding, background theme, logos, font & UI texts
        r_set = requests.put(
            f"{BASE_URL}/api/admin/store/settings",
            headers=headers,
            json={
                "currency_ar": "ر.س",
                "currency_fr": "SAR",
                "logo_emoji": "🥗",
                "font_family": "Tajawal",
                "hero_title_ar": "أهلاً بكم في متجرنا",
                "all_products_title_ar": "منتجاتنا الطازجة",
                "add_to_cart_label_ar": "اشترِ الآن",
                "footer_text_ar": "توصيل سريع طوال الأسبوع",
                "bg_mode": "slideshow",
                "bg_color": "#f0fdf4",
                "bg_images": '["/uploads/banners/banner_fresh.png","/uploads/banners/banner_dairy.png"]',
                "bg_slideshow_seconds": 5,
                "bg_overlay_opacity": 0.75,
                "popup_ads_enabled": 1,
                "popup_ads_interval_seconds": 15,
                "popup_ads_max_width": 960,
                "popup_ads_image_height": 500,
                "bg_music_enabled": 1,
                "bg_music_volume": 0.45,
            },
        )
        self.assertEqual(r_set.status_code, 200)
        sdata = r_set.json()["settings"]
        self.assertEqual(sdata["currency_ar"], "ر.س")
        self.assertEqual(sdata["logo_emoji"], "🥗")
        self.assertEqual(sdata["font_family"], "Tajawal")
        self.assertEqual(sdata["bg_mode"], "slideshow")
        self.assertEqual(sdata["bg_slideshow_seconds"], 5)
        self.assertEqual(sdata["bg_overlay_opacity"], 0.75)
        self.assertEqual(sdata["popup_ads_enabled"], 1)
        self.assertEqual(sdata["popup_ads_interval_seconds"], 15)
        self.assertEqual(sdata["popup_ads_max_width"], 960)
        self.assertEqual(sdata["popup_ads_image_height"], 500)
        self.assertEqual(sdata["bg_music_enabled"], 1)
        self.assertEqual(sdata["bg_music_volume"], 0.45)
        self.assertEqual(sdata["hero_title_ar"], "أهلاً بكم في متجرنا")
        self.assertEqual(sdata["all_products_title_ar"], "منتجاتنا الطازجة")
        self.assertEqual(sdata["add_to_cart_label_ar"], "اشترِ الآن")
        self.assertEqual(sdata["footer_text_ar"], "توصيل سريع طوال الأسبوع")

        # Admin create & delete customer
        r_new_cust = requests.post(
            f"{BASE_URL}/api/admin/customers",
            headers=headers,
            json={
                "name": "عميل تجريبي جديد",
                "email": "newcust_admin@test.com",
                "password": "pass1234",
                "phone": "22334455",
                "address": "مرناق المركز",
                "is_active": 1,
            },
        )
        self.assertEqual(r_new_cust.status_code, 201)
        new_cust_id = r_new_cust.json()["customer"]["id"]
        r_custs = requests.get(f"{BASE_URL}/api/admin/customers", headers=headers)
        self.assertTrue(any(c["id"] == new_cust_id for c in r_custs.json()["customers"]))
        r_del_cust = requests.delete(f"{BASE_URL}/api/admin/customers/{new_cust_id}", headers=headers)
        self.assertEqual(r_del_cust.status_code, 200)
        r_custs_after = requests.get(f"{BASE_URL}/api/admin/customers", headers=headers)
        self.assertFalse(any(c["id"] == new_cust_id for c in r_custs_after.json()["customers"]))

        # Popup ads CRUD & view counting
        r_ad = requests.post(
            f"{BASE_URL}/api/admin/ads",
            headers=headers,
            json={
                "title_ar": "عرض الصباح",
                "title_fr": "Offre du matin",
                "subtitle_ar": "خصم 20% على الفواكه",
                "subtitle_fr": "20% sur les fruits",
                "badge_ar": "عرض خاص",
                "badge_fr": "Promo",
                "image_url": "/uploads/banners/banner_fresh.png",
                "cta_label_ar": "تصفح",
                "cta_label_fr": "Voir",
                "is_active": 1,
                "sort_order": 1,
            },
        )
        self.assertEqual(r_ad.status_code, 200)
        ad_id = r_ad.json()["ad"]["id"]
        r_ads_list = requests.get(f"{BASE_URL}/api/ads")
        self.assertEqual(r_ads_list.status_code, 200)
        self.assertTrue(any(a["id"] == ad_id for a in r_ads_list.json()["ads"]))

        r_v1 = requests.post(f"{BASE_URL}/api/ads/{ad_id}/view")
        r_v2 = requests.post(f"{BASE_URL}/api/ads/{ad_id}/view")
        self.assertEqual(r_v1.status_code, 200)
        self.assertEqual(r_v2.json()["views_count"], 2)

        r_ad_upd = requests.put(
            f"{BASE_URL}/api/admin/ads/{ad_id}",
            headers=headers,
            json={
                "title_ar": "عرض الصباح المحدث",
                "title_fr": "Offre du matin MAJ",
                "subtitle_ar": "خصم 25%",
                "subtitle_fr": "25% remise",
                "badge_ar": "حصري",
                "badge_fr": "Exclusif",
                "image_url": "/uploads/banners/banner_fresh.png",
                "is_active": 1,
                "sort_order": 2,
            },
        )
        self.assertEqual(r_ad_upd.status_code, 200)
        self.assertEqual(r_ad_upd.json()["ad"]["views_count"], 2)
        r_ad_del = requests.delete(f"{BASE_URL}/api/admin/ads/{ad_id}", headers=headers)
        self.assertEqual(r_ad_del.status_code, 200)

        # Background music upload, CRUD & playlist listing
        r_mu_up = requests.post(
            f"{BASE_URL}/api/admin/upload-audio",
            headers={**headers, "X-Filename": "sample_song.mp3"},
            data=b"ID3\x03\x00\x00\x00\x00\x00\x00TESTAUDIO",
        )
        self.assertEqual(r_mu_up.status_code, 200)
        mu_url = r_mu_up.json()["url"]
        self.assertTrue(mu_url.startswith("/uploads/music/"))

        r_mu_add = requests.post(
            f"{BASE_URL}/api/admin/music",
            headers=headers,
            json={
                "title_ar": "أغنية تجريبية",
                "title_fr": "Piste Test",
                "audio_url": mu_url,
                "is_active": 1,
                "sort_order": 2,
            },
        )
        self.assertEqual(r_mu_add.status_code, 200)
        mu_id = r_mu_add.json()["track"]["id"]

        r_mu_list = requests.get(f"{BASE_URL}/api/music")
        self.assertEqual(r_mu_list.status_code, 200)
        self.assertTrue(any(t["id"] == mu_id for t in r_mu_list.json()["tracks"]))

        r_mu_upd = requests.put(
            f"{BASE_URL}/api/admin/music/{mu_id}",
            headers=headers,
            json={
                "title_ar": "أغنية محدثة",
                "title_fr": "Piste MAJ",
                "audio_url": mu_url,
                "is_active": 0,
                "sort_order": 3,
            },
        )
        self.assertEqual(r_mu_upd.status_code, 200)
        self.assertEqual(r_mu_upd.json()["track"]["is_active"], 0)

        r_mu_active = requests.get(f"{BASE_URL}/api/music")
        self.assertFalse(any(t["id"] == mu_id for t in r_mu_active.json()["tracks"]))

        r_mu_del = requests.delete(f"{BASE_URL}/api/admin/music/{mu_id}", headers=headers)
        self.assertEqual(r_mu_del.status_code, 200)
        mu_file = os.path.join(os.path.dirname(os.path.dirname(__file__)), mu_url.lstrip("/"))
        if os.path.exists(mu_file):
            os.remove(mu_file)

        # Delete created test product & clean uploaded file
        r_del = requests.delete(f"{BASE_URL}/api/admin/products/{pid}", headers=headers)
        self.assertEqual(r_del.status_code, 200)
        up_file = os.path.join(os.path.dirname(os.path.dirname(__file__)), uploaded_url.lstrip("/"))
        if os.path.exists(up_file):
            os.remove(up_file)

        # Analytics & CSV export
        r_ana = requests.get(f"{BASE_URL}/api/admin/analytics", headers=headers)
        self.assertEqual(r_ana.status_code, 200)
        self.assertIn("kpis", r_ana.json())
        r_csv = requests.get(f"{BASE_URL}/api/admin/orders/export", headers=headers)
        self.assertEqual(r_csv.status_code, 200)


if __name__ == "__main__":
    unittest.main(verbosity=2)