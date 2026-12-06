import concurrent.futures
import html
import os
import re
import sys
import unicodedata

import bs4
import requests
import urllib3

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from backend.database import get_connection, init_db

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
}

CATEGORIES_SEED = [
    ("مواد أساسية وبقالة", "Épicerie", "🥫", "#fef3c7", 1),
    ("مشروبات ومياه وعصائر", "Boissons", "🧃", "#dbeafe", 2),
    ("ألبان وأجبان وزبدة", "Crèmerie", "🧀", "#fef9c3", 3),
    ("فطور الصباح وقهوة", "Petit Déjeuner", "☕", "#ffedd5", 4),
    ("معجنات وأرز وسميد", "Pâtes, Riz & Semoules", "🍝", "#fce7f3", 5),
    ("بسكويت وشوكولاتة وحلويات", "Biscuits & Chocolats", "🍪", "#f3e8ff", 6),
    ("مصبرات وصلصات وبهارات", "Conserves & Sauces", "🍅", "#fee2e2", 7),
    ("منتجات تقليدية وطبيعية", "Produits Locaux", "🫒", "#dcfce7", 8),
    ("عناية وتنظيف", "Entretien & Hygiène", "🧴", "#e0f2fe", 9),
]


def normalize_key(name: str) -> str:
    txt = html.unescape(name or "").lower().strip()
    txt = unicodedata.normalize("NFKD", txt)
    txt = "".join(ch for ch in txt if not unicodedata.combining(ch))
    txt = txt.replace(",", ".")
    txt = re.sub(r"(\d+)\s*gr\b", r"\1g", txt)
    txt = re.sub(r"(\d+)\s*g\b", r"\1g", txt)
    txt = re.sub(r"(\d+(?:\.\d+)?)\s*l\b", r"\1l", txt)
    txt = re.sub(r"(\d+)\s*ml\b", r"\1ml", txt)
    txt = re.sub(r"(\d+)\s*kg\b", r"\1kg", txt)
    txt = re.sub(r"[^a-z0-9\u0600-\u06ff]+", " ", txt)
    tokens = sorted(set(txt.split()))
    # Keep ordered normalized string + sorted tokens fallback
    return " ".join(txt.split()), " ".join(tokens)


def parse_price_str(text: str) -> float:
    if not text:
        return 0.0
    clean = text.replace("\xa0", " ").replace(" ", "").replace(",", ".")
    m = re.search(r"(\d+(?:\.\d+)?)", clean)
    return round(float(m.group(1)), 3) if m else 0.0


def map_category(cat_names, title: str) -> str:
    joined = " ".join(cat_names).lower() + " " + title.lower()
    if any(k in joined for k in ["boisson", "eau ", "eaux", "jus", "soda", "gazeuse", "sirop", "citronnade"]):
        return "Épicerie" if "sirop de glucose" in joined else "Boissons"
    if any(k in joined for k in ["cremerie", "lait", "fromage", "beurre", "margarine", "yaourt", "creme fraiche", "crème"]):
        return "Crèmerie"
    if any(k in joined for k in ["petit dejeuner", "petit déjeuner", "cafe", "café", "the ", "thé ", "infusion", "chamia", "confiture", "miel", "cereale", "céréale", "tartiner"]):
        return "Petit Déjeuner"
    if any(k in joined for k in ["pate", "pâte", "couscous", "riz", "semoule", "chorba", "spaghetti", "penne", "macaroni", "mhamsa", "mhammas", "vermicelle", "farine"]):
        return "Pâtes, Riz & Semoules"
    if any(k in joined for k in ["biscuit", "gateau", "gâteau", "chocolat", "bonbon", "gaufrette", "cookie", "cake", "halwa"]):
        return "Biscuits & Chocolats"
    if any(k in joined for k in ["conserve", "tomate", "harissa", "thon", "sardine", "sauce", "mayonnaise", "ketchup", "moutarde", "epice", "épice", "cornichon"]):
        return "Conserves & Sauces"
    if any(k in joined for k in ["locaux", "bsissa", "droo", "huile d'olive", "huile olive", "artisanale", "zgougou", "eau de fleur", "geranium"]):
        return "Produits Locaux"
    if any(k in joined for k in ["entretien", "nettoyage", "hygiene", "hygiène", "savon", "shampoing", "lessive", "javel", "vaisselle", "lingette", "papier"]):
        return "Entretien & Hygiène"
    return "Épicerie"


def fetch_otrity():
    print("Fetching Otrity products...")
    items = []
    first = requests.get(
        "https://otrity.com/wp-json/wc/store/v1/products?per_page=100&page=1&orderby=popularity&order=desc",
        headers=HEADERS,
        timeout=25,
    )
    first.raise_for_status()
    total_pages = int(first.headers.get("X-WP-TotalPages", "1"))
    pages_data = {1: first.json()}

    def _get_page(p):
        r = requests.get(
            f"https://otrity.com/wp-json/wc/store/v1/products?per_page=100&page={p}&orderby=popularity&order=desc",
            headers=HEADERS,
            timeout=25,
        )
        r.raise_for_status()
        return p, r.json()

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
        for p, data in ex.map(_get_page, range(2, total_pages + 1)):
            pages_data[p] = data

    for p in range(1, total_pages + 1):
        for prod in pages_data.get(p, []):
            name = html.unescape(prod.get("name", "")).strip()
            if not name:
                continue
            prices = prod.get("prices") or {}
            minor = int(prices.get("currency_minor_unit", 3))
            scale = 10 ** minor
            reg_raw = float(prices.get("regular_price") or prices.get("price") or 0) / scale
            sale_raw = float(prices.get("sale_price") or prices.get("price") or 0) / scale
            price = round(reg_raw, 3)
            if price <= 0:
                continue
            discount_price = round(sale_raw, 3) if (prod.get("on_sale") and 0 < sale_raw < price) else None

            imgs = prod.get("images") or []
            img_url = imgs[0].get("src", "") if imgs else ""
            cats = [html.unescape(c.get("name", "")) for c in (prod.get("categories") or [])]
            sku = (prod.get("sku") or "").strip()
            barcode = sku if sku else f"619100{int(prod['id']):07d}"
            desc = bs4.BeautifulSoup(prod.get("short_description") or "", "html.parser").get_text(" ", strip=True)

            items.append(
                {
                    "name": name,
                    "description": desc[:300],
                    "price": price,
                    "discount_price": discount_price,
                    "image_url": img_url,
                    "barcode": barcode,
                    "has_real_sku": bool(sku),
                    "category": map_category(cats, name),
                    "stock": 30 if prod.get("is_in_stock", True) else 0,
                    "featured": 1 if p == 1 and len(items) < 24 else 0,
                    "source": "otrity",
                }
            )
    print(f"Extracted {len(items)} raw items from Otrity.")
    return items


def _parse_geant_page(page_num: int):
    url = f"https://www.geantdrive.tn/tunis-city/31-epicerie?page={page_num}"
    r = requests.get(url, headers=HEADERS, timeout=25, verify=False)
    r.raise_for_status()
    soup = bs4.BeautifulSoup(r.text, "html.parser")
    cards = soup.select("article.product-miniature")
    out = []
    for c in cards:
        title_el = c.select_one(".product-title a, h2 a, h3 a")
        if not title_el:
            continue
        name = html.unescape(title_el.get_text(" ", strip=True)).strip()
        if not name:
            continue
        price_el = c.select_one(".product-price-and-shipping .price, .price")
        reg_el = c.select_one(".product-price-and-shipping .regular-price, .regular-price")
        sale_val = parse_price_str(price_el.get_text(strip=True) if price_el else "")
        reg_val = parse_price_str(reg_el.get_text(strip=True) if reg_el else "")
        if reg_val > sale_val > 0:
            price = reg_val
            discount_price = sale_val
        else:
            price = sale_val
            discount_price = None
        if price <= 0:
            continue

        img_el = c.select_one("img")
        img_url = ""
        if img_el:
            img_url = (img_el.get("data-src") or img_el.get("src") or "").strip()

        pid = c.get("data-id-product") or "0"
        try:
            barcode = f"619200{int(pid):07d}"
        except ValueError:
            barcode = f"GD-{pid}"

        out.append(
            {
                "name": name,
                "description": "",
                "price": price,
                "discount_price": discount_price,
                "image_url": img_url,
                "barcode": barcode,
                "has_real_sku": False,
                "category": map_category(["epicerie"], name),
                "stock": 25,
                "featured": 0,
                "source": "geantdrive",
            }
        )
    return page_num, out, soup


def fetch_geantdrive():
    print("Fetching Géant Drive products...")
    _, first_items, soup = _parse_geant_page(1)
    page_nums = []
    for a in soup.select(".pagination a, .page-list a"):
        txt = a.get_text(strip=True)
        if txt.isdigit():
            page_nums.append(int(txt))
    max_page = max(page_nums) if page_nums else 1
    print(f"Géant Drive detected {max_page} pages.")

    pages_data = {1: first_items}

    def _worker(p):
        try:
            return _parse_geant_page(p)[:2]
        except Exception as e:
            print(f"  Warn Geant page {p}: {e}")
            return p, []

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        for p, p_items in ex.map(_worker, range(2, max_page + 1)):
            pages_data[p] = p_items

    all_items = []
    for p in range(1, max_page + 1):
        all_items.extend(pages_data.get(p, []))
    print(f"Extracted {len(all_items)} raw items from Géant Drive.")
    return all_items


def import_all():
    init_db()
    otrity_items = fetch_otrity()
    geant_items = fetch_geantdrive()

    seen_exact = set()
    seen_barcodes = set()
    deduped = []
    dup_count = 0

    for item in otrity_items + geant_items:
        norm_ordered, _ = normalize_key(item["name"])
        if not norm_ordered:
            continue
        if norm_ordered in seen_exact:
            dup_count += 1
            continue
        if item["has_real_sku"] and item["barcode"] in seen_barcodes:
            dup_count += 1
            continue

        seen_exact.add(norm_ordered)
        seen_barcodes.add(item["barcode"])
        deduped.append(item)

    print(f"Total deduplicated products: {len(deduped)} (skipped {dup_count} duplicates)")

    with get_connection() as conn:
        # Update currency to DT / د.ت with 0.000 formatting defaults
        conn.execute(
            """
            UPDATE store_settings
            SET currency_ar = 'د.ت',
                currency_fr = 'DT',
                delivery_fee = 7.000,
                free_delivery_threshold = 100.000,
                announcement_ar = 'توصيل مجاني للطلبات فوق 100.000 د.ت — أسعار حقيقية محدثة يومياً',
                announcement_fr = 'Livraison gratuite dès 100.000 DT — Produits et prix actualisés'
            WHERE id = 1
            """
        )

        # Reset categories & products cleanly to insert exact scraped catalog
        conn.execute("DELETE FROM products")
        conn.execute("DELETE FROM categories")

        cat_id_map = {}
        for nar, nfr, icon, color, sort_order in CATEGORIES_SEED:
            cur = conn.execute(
                "INSERT INTO categories (name_ar, name_fr, icon, color, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)",
                (nar, nfr, icon, color, sort_order),
            )
            cat_id_map[nfr] = cur.lastrowid

        rows_to_insert = []
        for it in deduped:
            cid = cat_id_map.get(it["category"], cat_id_map["Épicerie"])
            rows_to_insert.append(
                (
                    cid,
                    it["name"],
                    it["name"],
                    it["description"],
                    it["description"],
                    "وحدة",
                    "unité",
                    round(it["price"], 3),
                    round(it["discount_price"], 3) if it["discount_price"] is not None else None,
                    it["stock"],
                    it["image_url"],
                    it["barcode"],
                    it["source"],
                    it["featured"],
                    1,
                )
            )

        conn.executemany(
            """
            INSERT INTO products (
                category_id, name_ar, name_fr, description_ar, description_fr,
                unit_ar, unit_fr, price, discount_price, stock, image_url,
                barcode, source, is_featured, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rows_to_insert,
        )

    print("Import completed successfully!")


if __name__ == "__main__":
    import_all()
