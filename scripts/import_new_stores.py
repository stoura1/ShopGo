#!/usr/bin/env python3
"""
Scrape and import all products (data + images uploaded to Supabase Storage) from:
  1. https://www.ilmercato.tn/boutique  (REST API)
  2. https://maximarket.tn/rayons/      (Sitemap + WooCommerce product pages)
  3. https://delivery.yassir.com/fr/market/65c1e86c07e2bf7439e58125/mg-market-manar (Categories SSR JSON)

Usage:
  python scripts/import_new_stores.py
  python scripts/import_new_stores.py --sources ilmercato,maximarket,yassir --workers 20
"""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import html as html_lib
import io
import json
import math
import os
import re
import sys
import threading
import time
import unicodedata
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from bs4 import BeautifulSoup
from PIL import Image
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

from backend.supabase_client import _base_url, _bucket_name, _headers, sb_select  # noqa: E402

DEFAULT_CHECKPOINT = Path(
    r"C:\Users\KING\.gemini\antigravity\brain\625acfc5-c5de-4f9f-9834-f31e156b8a70\scratch\import_new_stores_checkpoint.json"
)
YASSIR_MARKET_ID = "65c1e86c07e2bf7439e58125"
ALLOWED_MIMES = {
    "JPEG": ("image/jpeg", "jpg"),
    "PNG": ("image/png", "png"),
    "WEBP": ("image/webp", "webp"),
    "GIF": ("image/gif", "gif"),
}
MAX_IMAGE_BYTES = 4_500_000  # Keep safely under 5 MB bucket limit


def make_session(pool_size: int = 32) -> requests.Session:
    session = requests.Session()
    retry = Retry(
        total=2,
        backoff_factor=0.3,
        status_forcelist=[429, 500, 502, 503, 504],
        allowed_methods=["GET", "POST"],
    )
    adapter = HTTPAdapter(pool_connections=pool_size, pool_maxsize=pool_size, max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    session.headers.update(
        {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
            )
        }
    )
    return session


def strip_accents(text: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c)
    )


def normalize_key(name: str) -> str:
    s = strip_accents((name or "").lower())
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return s


def clean_text(raw: Any, max_len: int = 1800) -> str:
    if not raw:
        return ""
    text = str(raw)
    if "<" in text and ">" in text:
        text = BeautifulSoup(text, "html.parser").get_text(" ")
    text = html_lib.unescape(text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > max_len:
        text = text[: max_len - 3].rstrip() + "..."
    return text


def parse_price(val: Any) -> Optional[float]:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        p = round(float(val), 3)
        return p if p > 0 else None
    s = str(val).replace(",", ".").strip()
    m = re.search(r"(\d+(?:\.\d+)?)", s)
    if not m:
        return None
    p = round(float(m.group(1)), 3)
    return p if p > 0 else None


def map_category(cat_hint: str, name: str, cat_by_fr: Dict[str, int]) -> int:
    text = strip_accents(f"{cat_hint} {name}".lower())

    def cid(fr_name: str) -> int:
        return cat_by_fr.get(fr_name) or next(iter(cat_by_fr.values()))

    rules = [
        (
            "Entretien & Hygiène",
            [
                "hygiene", "beaute", "cosmetique", "nettoy", "javel", "lessive", "adoucissant",
                "savon", "shampoing", "shampooing", "gel douche", "creme de douche", "dentifrice",
                "brosse", "deodorant", "parfum", "mouchoir", "papier", "essuie", "couche",
                "lingette", "serviette", "vaisselle", "entretien", "wc", "desodorisant",
                "coton", "rasoir", "epilation", "soin", "visage", "corps", "cheveux", "bebe",
                "enfant", "anti-moustique", "insecticide", "eponge", "balai", "serpilliere",
            ],
        ),
        (
            "Boissons",
            [
                "eau ", "eau-", "eaux", "boisson", "jus ", "jus-", "nectar", "soda", "cola",
                "limonade", "sirop", "energy", "gazeuse", "oasis", "boga", "fanta", "sprite",
                "tropico", "delio", "schweppes", "safia", "hayet", "marwa", "sabrine", "cristaline",
                "garci", "jannet", "dima", "ice tea", "thes glaces",
            ],
        ),
        (
            "Crèmerie",
            [
                "cremerie", "lait ", "lait-", "laitier", "yaourt", "yoghurt", "fromage", "beurre",
                "margarine", "creme fraiche", "creme liquide", "oeuf", "danone", "danup", "delice",
                "vitalait", "natilait", "president", "kiri", "vache qui rit", "ricotta", "mozarella",
                "mozzarella", "emmental", "gruyere", "camembert", "cheddar", "charcuterie",
                "salami", "jambon", "glace", "sorbet", "crème",
            ],
        ),
        (
            "Petit Déjeuner",
            [
                "petit dejeuner", "petit-dejeuner", "petits-dejeuners", "cafe", "nescafe", "espresso",
                "cappuccino", "the ", "the-", "infusion", "verveine", "chamomile", "camomille",
                "cereal", "cereale", "corn flakes", "muesli", "avoine", "confiture", "miel",
                "tartiner", "nutella", "chocotom", "cacao", "nesquik", "biscotte", "croissant",
                "pain de mie", "brioche", "boulangerie", "patisserie", "chamia",
            ],
        ),
        (
            "Pâtes, Riz & Semoules",
            [
                "pate", "pates", "spaghetti", "macaroni", "penne", "fusilli", "tagliatelle",
                "lasagne", "couscous", "riz", "semoule", "farine", "fehria", "rechta", "mhamsa",
                "nwasser", "nouasser", "vermicelle", "warda", "randa", "diari", "epi d'or",
                "ble", "orge", "borghol", "boulgour",
            ],
        ),
        (
            "Biscuits & Chocolats",
            [
                "biscuit", "chocolat", "gaufrette", "bonbon", "confiserie", "chewing", "sucette",
                "barres", "barre", "madeleine", "cake", "cookie", "sable", "brownie", "macaron",
                "praline", "lindt", "milka", "kinder", "ferrero", "cote d'or", "toblerone", "snickers",
                "mars", "twix", "bounty", "kitkat", "oreo", "saida", "prince", "start", "major",
                "snack sucre", "patissier",
            ],
        ),
        (
            "Conserves & Sauces",
            [
                "conserve", "thon", "sardine", "harissa", "tomate", "concentre", "sauce",
                "mayonnaise", "ketchup", "moutarde", "vinaigre", "epice", "curcuma", "cumin",
                "poivre", "paprika", "cornichon", "olive", "capre", "bouillon", "knorr", "jumbo",
                "pesto", "soja", "barbecue", "burger sauce", "maquereau", "anchov",
            ],
        ),
        (
            "Produits Locaux",
            [
                "produit local", "produits locaux", "terroir", "traditionnel", "artisanal",
                "huile d'olive", "huile olive", "dattes", "deglet", "bsissa", "droo", "sorg",
                "zriga", "assida", "miel pur", "huile essentielle", "eau de fleur", "eau de rose",
                "geranium", "zgougou", "fruits & legumes", "fruits et legumes", "bio",
            ],
        ),
    ]

    for target_cat, kws in rules:
        if any(kw in text for kw in kws):
            return cid(target_cat)
    return cid("Épicerie")


# ---------------------------------------------------------------------------
# Store 1: IlMercato (REST API)
# ---------------------------------------------------------------------------

def extract_ilmercato(session: requests.Session) -> List[Dict[str, Any]]:
    print("[ilmercato] Fetching page 1...")
    r = session.get("https://api.ilmercato.tn/api/v1/products?limit=100&page=1", timeout=25)
    r.raise_for_status()
    first = r.json()
    total = int(first.get("total") or 0)
    limit = int(first.get("limit") or 100)
    total_pages = max(1, math.ceil(total / limit))
    items = list(first.get("items") or [])

    def fetch_page(page: int) -> List[Dict[str, Any]]:
        resp = session.get(f"https://api.ilmercato.tn/api/v1/products?limit={limit}&page={page}", timeout=25)
        resp.raise_for_status()
        return resp.json().get("items") or []

    if total_pages > 1:
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
            for batch in ex.map(fetch_page, range(2, total_pages + 1)):
                items.extend(batch)

    out: List[Dict[str, Any]] = []
    for it in items:
        name = clean_text(it.get("name"), 240)
        if not name:
            continue
        cur_price = parse_price(it.get("price"))
        if not cur_price:
            continue
        compare = parse_price(it.get("compareAtPrice"))
        if compare and compare > cur_price:
            price, discount_price = compare, cur_price
        else:
            price, discount_price = cur_price, None

        cat_obj = it.get("category") or {}
        cat_hint = f"{cat_obj.get('name', '')} {cat_obj.get('description', '')}"
        desc = clean_text(it.get("description") or it.get("shortDescription") or cat_obj.get("name") or name)
        weight = clean_text(it.get("weight") or "", 48)
        unit_fr = weight or "unité"
        unit_ar = weight or "وحدة"
        stock = max(0, int(float(it.get("stock") or 0)))
        sku = clean_text(it.get("sku") or it.get("id") or "", 64)
        barcode = f"IL-{sku}" if sku else f"IL-{hashlib.sha1(name.encode()).hexdigest()[:12]}"

        imgs = it.get("images") or []
        img_url = ""
        for im in imgs:
            if isinstance(im, dict) and im.get("url"):
                img_url = im["url"].strip()
                break
            if isinstance(im, str) and im.strip():
                img_url = im.strip()
                break

        out.append(
            {
                "source": "ilmercato",
                "source_key": f"il:{it.get('id') or barcode}",
                "name_fr": name,
                "name_ar": name,
                "description_fr": desc,
                "description_ar": desc,
                "unit_fr": unit_fr,
                "unit_ar": unit_ar,
                "price": price,
                "discount_price": discount_price,
                "stock": stock,
                "cat_hint": cat_hint,
                "is_featured": bool(it.get("isBestSeller")),
                "is_active": bool(it.get("isActive", True)),
                "barcode": barcode[:80],
                "src_image_url": img_url,
            }
        )
    print(f"[ilmercato] Extracted {len(out)} raw items (total API={total})")
    return out


# ---------------------------------------------------------------------------
# Store 2: MaxiMarket (Sitemap + WooCommerce HTML)
# ---------------------------------------------------------------------------

def _pick_best_srcset(srcset_str: str) -> str:
    best_url = ""
    best_w = -1
    for part in srcset_str.split(","):
        tokens = part.strip().split()
        if not tokens:
            continue
        url = tokens[0].strip()
        w = 0
        if len(tokens) > 1 and tokens[1].endswith("w"):
            try:
                w = int(tokens[1][:-1])
            except ValueError:
                w = 0
        if not re.search(r"-\d+x\d+\.", url):
            w += 10000
        if w > best_w and not url.startswith("data:"):
            best_w = w
            best_url = url
    return best_url


def extract_maximarket(session: requests.Session) -> List[Dict[str, Any]]:
    print("[maximarket] Fetching sitemap index...")
    r = session.get("https://maximarket.tn/sitemap.xml", timeout=25)
    r.raise_for_status()
    sub_sitemaps = re.findall(r"<loc>(https://maximarket\.tn/sitemap-pt-product-[^<]+)</loc>", r.text)

    prod_urls: List[str] = []
    seen_urls = set()

    def fetch_sitemap(u: str) -> List[str]:
        resp = session.get(u, timeout=25)
        resp.raise_for_status()
        return re.findall(r"<loc>(https://maximarket\.tn/produit/[^<]+)</loc>", resp.text)

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        for locs in ex.map(fetch_sitemap, sub_sitemaps):
            for u in locs:
                if u not in seen_urls:
                    seen_urls.add(u)
                    prod_urls.append(u)

    print(f"[maximarket] Found {len(prod_urls)} product URLs across {len(sub_sitemaps)} sitemaps. Fetching pages...")

    def parse_prod(url: str) -> Optional[Dict[str, Any]]:
        try:
            resp = session.get(url, timeout=(6, 10))
            if resp.status_code != 200:
                return None
            html_str = resp.text
            soup = BeautifulSoup(html_str, "html.parser")

            h1 = soup.select_one("h1.product_title") or soup.select_one("h1")
            name = clean_text(h1.get_text(" ") if h1 else "", 240)
            if not name:
                return None

            meta_price = soup.select_one('meta[itemprop="price"]')
            price = parse_price(meta_price.get("content") if meta_price else None)
            discount_price: Optional[float] = None
            del_el = soup.select_one("p.price del .amount") or soup.select_one("p.price del")
            ins_el = soup.select_one("p.price ins .amount") or soup.select_one("p.price ins")
            if del_el and ins_el:
                reg = parse_price(del_el.get_text())
                sale = parse_price(ins_el.get_text())
                if reg and sale and reg > sale:
                    price, discount_price = reg, sale

            if not price:
                return None

            prod_div = soup.select_one("div.product") or soup.select_one('[id^="product-"]')
            classes = " ".join(prod_div.get("class", [])) if prod_div else ""
            cat_slugs = re.findall(r"product_cat-([a-z0-9-]+)", classes)
            cat_hint = " ".join(s.replace("-", " ") for s in cat_slugs)

            post_id_m = re.search(r"post-(\d+)", classes)
            slug = url.rstrip("/").split("/")[-1]
            barcode = f"MAXI-{post_id_m.group(1)}" if post_id_m else f"MAXI-{hashlib.sha1(slug.encode()).hexdigest()[:10]}"
            stock = 20 if ("instock" in classes or "InStock" in html_str) else 0

            desc_el = soup.select_one("#tab-description") or soup.select_one(".product-description") or soup.select_one('[itemprop="description"]')
            desc = clean_text(desc_el.get_text(" ") if desc_el else "")
            desc = re.sub(r"^QUICK OVERVIEW\s*", "", desc, flags=re.I).strip() or name

            img_url = ""
            img_container = (
                soup.select_one("div.product_image")
                or soup.select_one("div.images")
                or prod_div
                or soup
            )
            img_tag = img_container.select_one("img.wp-post-image") or img_container.select_one("img")
            if img_tag:
                for attr in ("data-lazy-srcset", "srcset"):
                    if img_tag.get(attr):
                        img_url = _pick_best_srcset(img_tag[attr])
                        if img_url:
                            break
                if not img_url:
                    for attr in ("data-lazy-src", "data-src", "src"):
                        val = (img_tag.get(attr) or "").strip()
                        if val and not val.startswith("data:"):
                            img_url = val
                            break
            if not img_url:
                og = soup.select_one('meta[property="og:image"]')
                if og and og.get("content"):
                    img_url = og["content"].strip()

            return {
                "source": "maximarket",
                "source_key": f"maxi:{slug}",
                "name_fr": name,
                "name_ar": name,
                "description_fr": desc,
                "description_ar": desc,
                "unit_fr": "unité",
                "unit_ar": "وحدة",
                "price": price,
                "discount_price": discount_price,
                "stock": stock,
                "cat_hint": cat_hint,
                "is_featured": False,
                "is_active": True,
                "barcode": barcode[:80],
                "src_image_url": img_url,
            }
        except Exception:
            return None

    out: List[Dict[str, Any]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(parse_prod, u) for u in prod_urls]
        for i, fut in enumerate(concurrent.futures.as_completed(futs), 1):
            try:
                res = fut.result(timeout=15)
                if res:
                    out.append(res)
            except Exception:
                pass
            if i % 100 == 0 or i == len(prod_urls):
                print(f"[maximarket] Parsed {i}/{len(prod_urls)} pages (valid={len(out)})")

    print(f"[maximarket] Extracted {len(out)} valid items out of {len(prod_urls)} URLs")
    return out


# ---------------------------------------------------------------------------
# Store 3: Yassir MG Market Manar (Next.js SSR Categories JSON + API)
# ---------------------------------------------------------------------------

def extract_yassir(session: requests.Session) -> List[Dict[str, Any]]:
    print("[yassir] Fetching MG Market Manar categories...")
    r = session.get(f"https://delivery.yassir.com/api/market/{YASSIR_MARKET_ID}/categories", timeout=25)
    r.raise_for_status()
    cats = r.json().get("data", {}).get("data", [])

    cats_sorted = sorted(cats, key=lambda c: (1 if c.get("is_promotion") or "PROMO" in (c.get("name") or "").upper() else 0))

    by_id: Dict[str, Dict[str, Any]] = {}

    def ingest_product(p: Dict[str, Any], cat_hint: str) -> None:
        pid = str(p.get("_id") or "")
        name = clean_text(p.get("name"), 240)
        if not pid or not name:
            return
        if pid in by_id:
            return

        orig = parse_price(p.get("orginal_price"))
        disp = parse_price(p.get("display_price"))
        raw_p = parse_price(p.get("price"))

        if orig and disp and orig > disp:
            price, discount_price = orig, disp
        else:
            price = disp or raw_p or orig
            discount_price = None
        if not price:
            return

        short_d = clean_text(p.get("short_description") or "", 200)
        full_d = clean_text(p.get("description") or "", 1600)
        desc = full_d or short_d or cat_hint or name
        unit = clean_text(short_d if short_d and len(short_d) <= 32 else "", 48)
        stock = max(0, min(9999, int(float(p.get("quantity") or 0))))

        img_url = clean_text(p.get("image") or "", 600)
        if not img_url and isinstance(p.get("gallery"), list) and p["gallery"]:
            img_url = clean_text(p["gallery"][0], 600)

        by_id[pid] = {
            "source": "yassir",
            "source_key": f"yassir:{pid}",
            "name_fr": name,
            "name_ar": name,
            "description_fr": desc,
            "description_ar": desc,
            "unit_fr": unit or "unité",
            "unit_ar": unit or "وحدة",
            "price": price,
            "discount_price": discount_price,
            "stock": stock,
            "cat_hint": cat_hint,
            "is_featured": bool(p.get("offer") == "yes" or discount_price),
            "is_active": bool((p.get("visibility", 1) == 1) and (p.get("status", 1) == 1)),
            "barcode": f"YAS-{pid}"[:80],
            "src_image_url": img_url,
        }

    def fetch_cat_page(c: Dict[str, Any]) -> Tuple[str, List[Dict[str, Any]]]:
        cid = c["_id"]
        cname = c.get("name") or ""
        slug = urllib.parse.quote(cname.replace(" ", "-"), safe="")
        url = f"https://delivery.yassir.com/fr/market/{YASSIR_MARKET_ID}/mg-market-manar/category/{cid}/{slug}"
        resp = session.get(url, timeout=30)
        resp.raise_for_status()
        chunks = re.findall(r'self\.__next_f\.push\(\[1,"(.*?)"\]\)', resp.text)
        joined = "".join(json.loads(f'"{x}"') for x in chunks)
        idx = joined.find('"subCategories":')
        if idx == -1:
            return cname, []
        start = joined.rfind("{", 0, idx)
        obj, _ = json.JSONDecoder().raw_decode(joined, start)
        return cname, obj.get("subCategories") or []

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        cat_results = list(ex.map(fetch_cat_page, cats_sorted))

    for cname, subs in cat_results:
        for sub in subs:
            sub_name = sub.get("sub_category_name") or ""
            hint = f"{cname} {sub_name}".strip()
            for p in sub.get("products") or []:
                ingest_product(p, hint)

    for extra in ("trending", "recommended"):
        try:
            er = session.get(f"https://delivery.yassir.com/api/market/{YASSIR_MARKET_ID}/{extra}", timeout=20)
            if er.ok:
                for p in er.json().get("data", {}).get("data", []) or []:
                    ingest_product(p, extra)
        except Exception:
            pass

    out = list(by_id.values())
    print(f"[yassir] Extracted {len(out)} unique items across {len(cats)} categories")
    return out


# ---------------------------------------------------------------------------
# Image Download + Normalization + Upload to Supabase Storage
# ---------------------------------------------------------------------------

def normalize_image_bytes(raw: bytes) -> Optional[Tuple[bytes, str, str]]:
    if not raw or len(raw) < 100:
        return None
    try:
        with Image.open(io.BytesIO(raw)) as im:
            fmt = (im.format or "").upper()
            w, h = im.size
            if fmt in ALLOWED_MIMES and len(raw) <= 65_000 and max(w, h) <= 640:
                mime, ext = ALLOWED_MIMES[fmt]
                return raw, mime, ext

            if max(w, h) > 640:
                im.thumbnail((640, 640), Image.Resampling.LANCZOS)
            if im.mode in ("RGBA", "LA", "P"):
                im = im.convert("RGBA")
            elif im.mode != "RGB":
                im = im.convert("RGB")
            buf = io.BytesIO()
            im.save(buf, format="WEBP", quality=80, method=4)
            out_bytes = buf.getvalue()
            if len(out_bytes) <= MAX_IMAGE_BYTES:
                return out_bytes, "image/webp", "webp"
    except Exception:
        return None
    return None


def download_and_upload_images(
    session: requests.Session,
    items: List[Dict[str, Any]],
    checkpoint: Dict[str, Any],
    checkpoint_path: Path,
    workers: int = 20,
) -> None:
    image_map: Dict[str, str] = checkpoint.setdefault("image_map", {})
    tasks: Dict[str, Tuple[str, str]] = {}
    for it in items:
        src_url = (it.get("src_image_url") or "").strip()
        if not src_url or not src_url.startswith("http"):
            continue
        if src_url in image_map:
            continue
        tasks[src_url] = (it["source"], src_url)

    todo = list(tasks.values())
    print(f"[images] {len(todo)} unique new images to download & upload (cached={len(image_map)})")
    if not todo:
        return

    lock = threading.Lock()
    tls = threading.local()
    stats = {"ok": 0, "fail": 0}
    storage_base = f"{_base_url()}/storage/v1/object/{_bucket_name()}"
    public_base = f"{_base_url()}/storage/v1/object/public/{_bucket_name()}"

    def get_worker_session() -> requests.Session:
        s = getattr(tls, "session", None)
        if s is None:
            s = make_session(pool_size=4)
            tls.session = s
        return s

    def process_one(pair: Tuple[str, str]) -> None:
        source, src_url = pair
        ws = get_worker_session()
        for attempt in range(3):
            try:
                dl = ws.get(src_url, timeout=(6, 12))
                if dl.status_code != 200:
                    if dl.status_code == 404:
                        break
                    time.sleep(0.3 * (attempt + 1))
                    continue
                norm = normalize_image_bytes(dl.content)
                if not norm:
                    break
                data, mime, ext = norm
                digest = hashlib.sha1(src_url.encode("utf-8")).hexdigest()[:24]
                obj_path = f"products/{source}/{digest}.{ext}"
                headers = _headers({"Content-Type": mime, "x-upsert": "true", "User-Agent": "ShopGoImporter/1.0"})
                up = ws.post(f"{storage_base}/{obj_path}", headers=headers, data=data, timeout=(6, 15))
                if up.status_code in (200, 201):
                    pub_url = f"{public_base}/{obj_path}"
                    with lock:
                        image_map[src_url] = pub_url
                        stats["ok"] += 1
                    return
                if up.status_code >= 500 or up.status_code == 429:
                    time.sleep(0.5 * (attempt + 1))
                    continue
                break
            except Exception:
                time.sleep(0.4 * (attempt + 1))
        with lock:
            image_map[src_url] = ""
            stats["fail"] += 1

    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(process_one, pair) for pair in todo]
        for _ in concurrent.futures.as_completed(futs):
            done += 1
            if done % 200 == 0 or done == len(todo):
                with lock:
                    save_checkpoint(checkpoint_path, checkpoint)
                    print(
                        f"[images] Progress {done}/{len(todo)} | uploaded={stats['ok']} failed={stats['fail']}"
                    )


# ---------------------------------------------------------------------------
# Checkpoint & Supabase DB Import
# ---------------------------------------------------------------------------

def load_checkpoint(path: Path) -> Dict[str, Any]:
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"image_map": {}, "inserted_keys": []}


def save_checkpoint(path: Path, data: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


def fetch_existing_products() -> Tuple[set, set]:
    seen_names = set()
    seen_barcodes = set()
    offset = 0
    while True:
        batch = sb_select(
            "products",
            {"select": "id,name_fr,barcode,source", "limit": "1000", "offset": str(offset)},
        )
        for r in batch:
            nk = normalize_key(r.get("name_fr") or "")
            if nk:
                seen_names.add(nk)
            bc = (r.get("barcode") or "").strip()
            if bc:
                seen_barcodes.add(bc)
        if len(batch) < 1000:
            break
        offset += 1000
    return seen_names, seen_barcodes


def insert_products_batch(
    rows: List[Dict[str, Any]],
    keys: List[str],
    checkpoint: Dict[str, Any],
    checkpoint_path: Path,
) -> Tuple[int, int]:
    inserted = 0
    failed = 0
    endpoint = f"{_base_url()}/rest/v1/products"
    headers = _headers({"Content-Type": "application/json", "Prefer": "return=minimal"})
    inserted_set = set(checkpoint.setdefault("inserted_keys", []))
    db_session = requests.Session()
    db_session.headers.update({"User-Agent": "ShopGoImporter/1.0"})

    chunk_size = 50
    for i in range(0, len(rows), chunk_size):
        batch = rows[i : i + chunk_size]
        batch_keys = keys[i : i + chunk_size]
        r = db_session.post(endpoint, headers=headers, json=batch, timeout=30)
        if r.status_code in (200, 201):
            inserted += len(batch)
            inserted_set.update(batch_keys)
            checkpoint["inserted_keys"] = list(inserted_set)
            save_checkpoint(checkpoint_path, checkpoint)
        else:
            for row, k in zip(batch, batch_keys):
                r1 = db_session.post(endpoint, headers=headers, json=row, timeout=20)
                if r1.status_code in (200, 201):
                    inserted += 1
                    inserted_set.add(k)
                else:
                    failed += 1
                    print(f"[db] Row failed ({r1.status_code}): {row['name_fr'][:50]} -> {r1.text[:160]}")
            checkpoint["inserted_keys"] = list(inserted_set)
            save_checkpoint(checkpoint_path, checkpoint)

        if (i + len(batch)) % 500 == 0 or (i + len(batch)) == len(rows):
            print(f"[db] Inserted {inserted}/{len(rows)} rows (failed={failed})")

    return inserted, failed


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sources", default="ilmercato,maximarket,yassir")
    parser.add_argument("--workers", type=int, default=20)
    parser.add_argument("--checkpoint", default=str(DEFAULT_CHECKPOINT))
    args = parser.parse_args()

    sources = {s.strip().lower() for s in args.sources.split(",") if s.strip()}
    checkpoint_path = Path(args.checkpoint)
    checkpoint = load_checkpoint(checkpoint_path)
    inserted_keys = set(checkpoint.get("inserted_keys") or [])

    session = make_session(pool_size=max(32, args.workers + 8))

    cats = sb_select("categories", {"select": "id,name_fr,name_ar"})
    cat_by_fr = {c["name_fr"]: c["id"] for c in cats}
    print(f"[init] Loaded {len(cat_by_fr)} categories from Supabase.")

    seen_names, seen_barcodes = fetch_existing_products()
    print(f"[init] Loaded {len(seen_names)} existing product names and {len(seen_barcodes)} barcodes.")

    raw_items: List[Dict[str, Any]] = []
    if "ilmercato" in sources:
        raw_items.extend(extract_ilmercato(session))
    if "maximarket" in sources:
        raw_items.extend(extract_maximarket(session))
    if "yassir" in sources:
        raw_items.extend(extract_yassir(session))

    to_import: List[Dict[str, Any]] = []
    skipped_dup = 0
    for it in raw_items:
        skey = it["source_key"]
        nk = normalize_key(it["name_fr"])
        bc = it["barcode"]
        if skey in inserted_keys or not nk or nk in seen_names or bc in seen_barcodes:
            skipped_dup += 1
            continue
        seen_names.add(nk)
        seen_barcodes.add(bc)
        to_import.append(it)

    print(f"[dedup] Raw={len(raw_items)} | Skipped duplicates/already-imported={skipped_dup} | New to import={len(to_import)}")
    if not to_import:
        print("[done] Nothing new to import.")
        return

    download_and_upload_images(session, to_import, checkpoint, checkpoint_path, workers=args.workers)
    image_map = checkpoint.get("image_map") or {}

    rows_to_insert: List[Dict[str, Any]] = []
    keys_to_insert: List[str] = []
    for it in to_import:
        src_img = (it.get("src_image_url") or "").strip()
        sb_img = image_map.get(src_img, "") if src_img else ""
        row = {
            "category_id": map_category(it["cat_hint"], it["name_fr"], cat_by_fr),
            "name_ar": it["name_ar"],
            "name_fr": it["name_fr"],
            "description_ar": it["description_ar"],
            "description_fr": it["description_fr"],
            "unit_ar": it["unit_ar"],
            "unit_fr": it["unit_fr"],
            "price": it["price"],
            "discount_price": it["discount_price"],
            "stock": it["stock"],
            "image_url": sb_img,
            "is_featured": it["is_featured"],
            "is_active": it["is_active"],
            "barcode": it["barcode"],
            "source": it["source"],
        }
        rows_to_insert.append(row)
        keys_to_insert.append(it["source_key"])

    inserted, failed = insert_products_batch(
        rows_to_insert, keys_to_insert, checkpoint, checkpoint_path
    )
    print(f"[DONE] Imported={inserted} Failed={failed} SkippedDuplicates={skipped_dup}")


if __name__ == "__main__":
    main()
