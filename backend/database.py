import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta

from .auth import hash_password

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
DB_PATH = os.environ.get("FRESHMARKET_DB", os.path.join(DATA_DIR, "grocery.db"))
UPLOADS_DIR = os.path.join(BASE_DIR, "uploads")


@contextmanager
def get_connection():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    os.makedirs(os.path.join(UPLOADS_DIR, "products"), exist_ok=True)
    os.makedirs(os.path.join(UPLOADS_DIR, "banners"), exist_ok=True)
    os.makedirs(os.path.join(UPLOADS_DIR, "branding"), exist_ok=True)
    os.makedirs(os.path.join(UPLOADS_DIR, "ads"), exist_ok=True)
    os.makedirs(os.path.join(UPLOADS_DIR, "music"), exist_ok=True)

    with get_connection() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                phone TEXT DEFAULT '',
                address TEXT DEFAULT '',
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('admin', 'customer')),
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS store_settings (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                store_name_ar TEXT NOT NULL,
                store_name_fr TEXT NOT NULL,
                tagline_ar TEXT NOT NULL,
                tagline_fr TEXT NOT NULL,
                currency_ar TEXT NOT NULL,
                currency_fr TEXT NOT NULL,
                delivery_fee REAL NOT NULL DEFAULT 250,
                free_delivery_threshold REAL NOT NULL DEFAULT 4000,
                phone TEXT NOT NULL DEFAULT '',
                whatsapp TEXT NOT NULL DEFAULT '',
                address_ar TEXT NOT NULL DEFAULT '',
                address_fr TEXT NOT NULL DEFAULT '',
                announcement_ar TEXT NOT NULL DEFAULT '',
                announcement_fr TEXT NOT NULL DEFAULT '',
                primary_color TEXT NOT NULL DEFAULT '#16a34a',
                is_open INTEGER NOT NULL DEFAULT 1,
                enable_mornag_zones INTEGER NOT NULL DEFAULT 1,
                enable_gps_location INTEGER NOT NULL DEFAULT 1,
                enable_distance_pricing INTEGER NOT NULL DEFAULT 1,
                enable_phone_confirmation INTEGER NOT NULL DEFAULT 1,
                delivery_per_km_rate REAL NOT NULL DEFAULT 0.600,
                store_lat REAL NOT NULL DEFAULT 36.6794,
                store_lng REAL NOT NULL DEFAULT 10.2917,
                logo_emoji TEXT NOT NULL DEFAULT '🛒',
                logo_url TEXT NOT NULL DEFAULT '',
                font_family TEXT NOT NULL DEFAULT 'Cairo',
                site_title_ar TEXT NOT NULL DEFAULT 'ShopGo - متجر المواد الغذائية',
                site_title_fr TEXT NOT NULL DEFAULT 'ShopGo - Épicerie en ligne',
                hero_title_ar TEXT NOT NULL DEFAULT '',
                hero_title_fr TEXT NOT NULL DEFAULT '',
                all_products_title_ar TEXT NOT NULL DEFAULT 'جميع المنتجات',
                all_products_title_fr TEXT NOT NULL DEFAULT 'Tous les Produits',
                featured_title_ar TEXT NOT NULL DEFAULT 'منتجات مميزة',
                featured_title_fr TEXT NOT NULL DEFAULT 'Produits Vedettes',
                offers_title_ar TEXT NOT NULL DEFAULT 'عروض وتخفيضات',
                offers_title_fr TEXT NOT NULL DEFAULT 'Promotions',
                categories_title_ar TEXT NOT NULL DEFAULT 'الأقسام',
                categories_title_fr TEXT NOT NULL DEFAULT 'Catégories',
                search_placeholder_ar TEXT NOT NULL DEFAULT 'ابحث عن خضار، فواكه، ألبان، مشروبات...',
                search_placeholder_fr TEXT NOT NULL DEFAULT 'Rechercher fruits, légumes, laitiers, boissons...',
                add_to_cart_label_ar TEXT NOT NULL DEFAULT 'أضف للسلة',
                add_to_cart_label_fr TEXT NOT NULL DEFAULT 'Ajouter',
                footer_text_ar TEXT NOT NULL DEFAULT 'جميع الحقوق محفوظة — توصيل طازج يومياً',
                footer_text_fr TEXT NOT NULL DEFAULT 'Tous droits réservés — Livraison fraîche chaque jour',
                bg_mode TEXT NOT NULL DEFAULT 'color',
                bg_color TEXT NOT NULL DEFAULT '#f8fafc',
                bg_image_url TEXT NOT NULL DEFAULT '',
                bg_images TEXT NOT NULL DEFAULT '[]',
                bg_slideshow_seconds INTEGER NOT NULL DEFAULT 6,
                bg_overlay_opacity REAL NOT NULL DEFAULT 0.78,
                mobile_nav_config TEXT NOT NULL DEFAULT '{}',
                popup_ads_enabled INTEGER NOT NULL DEFAULT 1,
                popup_ads_interval_seconds INTEGER NOT NULL DEFAULT 30,
                popup_ads_max_width INTEGER NOT NULL DEFAULT 860,
                popup_ads_image_height INTEGER NOT NULL DEFAULT 440,
                bg_music_enabled INTEGER NOT NULL DEFAULT 1,
                bg_music_volume REAL NOT NULL DEFAULT 0.35,
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS delivery_zones (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name_ar TEXT NOT NULL,
                name_fr TEXT NOT NULL,
                pricing_mode TEXT NOT NULL DEFAULT 'fixed' CHECK(pricing_mode IN ('fixed', 'distance')),
                fixed_fee REAL NOT NULL DEFAULT 3.000,
                per_km_rate REAL NOT NULL DEFAULT 0.600,
                default_distance_km REAL NOT NULL DEFAULT 3.0,
                is_active INTEGER NOT NULL DEFAULT 1,
                sort_order INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS banners (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title_ar TEXT NOT NULL,
                title_fr TEXT NOT NULL,
                subtitle_ar TEXT NOT NULL DEFAULT '',
                subtitle_fr TEXT NOT NULL DEFAULT '',
                badge_ar TEXT NOT NULL DEFAULT '',
                badge_fr TEXT NOT NULL DEFAULT '',
                image_url TEXT NOT NULL DEFAULT '',
                bg_gradient TEXT NOT NULL DEFAULT 'linear-gradient(135deg, #15803d, #22c55e)',
                link_category_id INTEGER DEFAULT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                sort_order INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS popup_ads (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title_ar TEXT NOT NULL,
                title_fr TEXT NOT NULL,
                subtitle_ar TEXT NOT NULL DEFAULT '',
                subtitle_fr TEXT NOT NULL DEFAULT '',
                badge_ar TEXT NOT NULL DEFAULT '',
                badge_fr TEXT NOT NULL DEFAULT '',
                image_url TEXT NOT NULL DEFAULT '',
                cta_label_ar TEXT NOT NULL DEFAULT '',
                cta_label_fr TEXT NOT NULL DEFAULT '',
                link_category_id INTEGER DEFAULT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                sort_order INTEGER NOT NULL DEFAULT 0,
                views_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS music_tracks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title_ar TEXT NOT NULL,
                title_fr TEXT NOT NULL,
                audio_url TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS categories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name_ar TEXT NOT NULL,
                name_fr TEXT NOT NULL,
                icon TEXT NOT NULL DEFAULT '🛒',
                color TEXT NOT NULL DEFAULT '#dcfce7',
                sort_order INTEGER NOT NULL DEFAULT 0,
                is_active INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
                name_ar TEXT NOT NULL,
                name_fr TEXT NOT NULL,
                description_ar TEXT NOT NULL DEFAULT '',
                description_fr TEXT NOT NULL DEFAULT '',
                unit_ar TEXT NOT NULL DEFAULT 'كغ',
                unit_fr TEXT NOT NULL DEFAULT 'kg',
                price REAL NOT NULL,
                discount_price REAL DEFAULT NULL,
                stock INTEGER NOT NULL DEFAULT 0,
                image_url TEXT NOT NULL DEFAULT '',
                is_featured INTEGER NOT NULL DEFAULT 0,
                is_active INTEGER NOT NULL DEFAULT 1,
                barcode TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS idx_products_cat ON products(category_id);

            CREATE TABLE IF NOT EXISTS orders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_number TEXT NOT NULL UNIQUE,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                customer_name TEXT NOT NULL,
                customer_phone TEXT NOT NULL,
                customer_address TEXT NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                payment_method TEXT NOT NULL DEFAULT 'cash',
                status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'preparing', 'delivering', 'completed', 'cancelled')),
                subtotal REAL NOT NULL,
                delivery_fee REAL NOT NULL,
                total REAL NOT NULL,
                imada_id INTEGER DEFAULT NULL,
                imada_name_ar TEXT NOT NULL DEFAULT '',
                imada_name_fr TEXT NOT NULL DEFAULT '',
                customer_lat REAL DEFAULT NULL,
                customer_lng REAL DEFAULT NULL,
                distance_km REAL DEFAULT NULL,
                phone_confirmed INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS order_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
                product_name_ar TEXT NOT NULL,
                product_name_fr TEXT NOT NULL,
                unit_price REAL NOT NULL,
                quantity INTEGER NOT NULL,
                line_total REAL NOT NULL
            );
            """
        )

        # Safe migrations for existing store_settings tables
        existing_cols = {
            r[1] for r in conn.execute("PRAGMA table_info(store_settings)").fetchall()
        }
        new_cols = [
            ("logo_emoji", "TEXT NOT NULL DEFAULT '🛒'"),
            ("logo_url", "TEXT NOT NULL DEFAULT ''"),
            ("font_family", "TEXT NOT NULL DEFAULT 'Cairo'"),
            ("site_title_ar", "TEXT NOT NULL DEFAULT 'ShopGo - متجر المواد الغذائية'"),
            ("site_title_fr", "TEXT NOT NULL DEFAULT 'ShopGo - Épicerie en ligne'"),
            ("hero_title_ar", "TEXT NOT NULL DEFAULT ''"),
            ("hero_title_fr", "TEXT NOT NULL DEFAULT ''"),
            ("all_products_title_ar", "TEXT NOT NULL DEFAULT 'جميع المنتجات'"),
            ("all_products_title_fr", "TEXT NOT NULL DEFAULT 'Tous les Produits'"),
            ("featured_title_ar", "TEXT NOT NULL DEFAULT 'منتجات مميزة'"),
            ("featured_title_fr", "TEXT NOT NULL DEFAULT 'Produits Vedettes'"),
            ("offers_title_ar", "TEXT NOT NULL DEFAULT 'عروض وتخفيضات'"),
            ("offers_title_fr", "TEXT NOT NULL DEFAULT 'Promotions'"),
            ("categories_title_ar", "TEXT NOT NULL DEFAULT 'الأقسام'"),
            ("categories_title_fr", "TEXT NOT NULL DEFAULT 'Catégories'"),
            ("search_placeholder_ar", "TEXT NOT NULL DEFAULT 'ابحث عن خضار، فواكه، ألبان، مشروبات...'"),
            ("search_placeholder_fr", "TEXT NOT NULL DEFAULT 'Rechercher fruits, légumes, laitiers, boissons...'"),
            ("add_to_cart_label_ar", "TEXT NOT NULL DEFAULT 'أضف للسلة'"),
            ("add_to_cart_label_fr", "TEXT NOT NULL DEFAULT 'Ajouter'"),
            ("footer_text_ar", "TEXT NOT NULL DEFAULT 'جميع الحقوق محفوظة — توصيل طازج يومياً'"),
            ("footer_text_fr", "TEXT NOT NULL DEFAULT 'Tous droits réservés — Livraison fraîche chaque jour'"),
            ("enable_mornag_zones", "INTEGER NOT NULL DEFAULT 1"),
            ("enable_gps_location", "INTEGER NOT NULL DEFAULT 1"),
            ("enable_distance_pricing", "INTEGER NOT NULL DEFAULT 1"),
            ("enable_phone_confirmation", "INTEGER NOT NULL DEFAULT 1"),
            ("delivery_per_km_rate", "REAL NOT NULL DEFAULT 0.600"),
            ("store_lat", "REAL NOT NULL DEFAULT 36.6794"),
            ("store_lng", "REAL NOT NULL DEFAULT 10.2917"),
            ("bg_mode", "TEXT NOT NULL DEFAULT 'color'"),
            ("bg_color", "TEXT NOT NULL DEFAULT '#f8fafc'"),
            ("bg_image_url", "TEXT NOT NULL DEFAULT ''"),
            ("bg_images", "TEXT NOT NULL DEFAULT '[]'"),
            ("bg_slideshow_seconds", "INTEGER NOT NULL DEFAULT 6"),
            ("bg_overlay_opacity", "REAL NOT NULL DEFAULT 0.78"),
            ("mobile_nav_config", "TEXT NOT NULL DEFAULT '{}'"),
            ("popup_ads_enabled", "INTEGER NOT NULL DEFAULT 1"),
            ("popup_ads_interval_seconds", "INTEGER NOT NULL DEFAULT 30"),
            ("popup_ads_max_width", "INTEGER NOT NULL DEFAULT 860"),
            ("popup_ads_image_height", "INTEGER NOT NULL DEFAULT 440"),
            ("bg_music_enabled", "INTEGER NOT NULL DEFAULT 1"),
            ("bg_music_volume", "REAL NOT NULL DEFAULT 0.35"),
        ]
        for col_name, col_def in new_cols:
            if col_name not in existing_cols:
                conn.execute(f"ALTER TABLE store_settings ADD COLUMN {col_name} {col_def}")

        ord_cols = {
            r[1] for r in conn.execute("PRAGMA table_info(orders)").fetchall()
        }
        ord_new_cols = [
            ("imada_id", "INTEGER DEFAULT NULL"),
            ("imada_name_ar", "TEXT NOT NULL DEFAULT ''"),
            ("imada_name_fr", "TEXT NOT NULL DEFAULT ''"),
            ("customer_lat", "REAL DEFAULT NULL"),
            ("customer_lng", "REAL DEFAULT NULL"),
            ("distance_km", "REAL DEFAULT NULL"),
            ("phone_confirmed", "INTEGER NOT NULL DEFAULT 0"),
        ]
        for col_name, col_def in ord_new_cols:
            if col_name not in ord_cols:
                conn.execute(f"ALTER TABLE orders ADD COLUMN {col_name} {col_def}")

        prod_cols = {
            r[1] for r in conn.execute("PRAGMA table_info(products)").fetchall()
        }
        if "barcode" not in prod_cols:
            conn.execute("ALTER TABLE products ADD COLUMN barcode TEXT NOT NULL DEFAULT ''")
        if "source" not in prod_cols:
            conn.execute("ALTER TABLE products ADD COLUMN source TEXT NOT NULL DEFAULT ''")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);")

        # Seed store settings if empty
        if conn.execute("SELECT COUNT(*) FROM store_settings").fetchone()[0] == 0:
            conn.execute(
                """
                INSERT INTO store_settings (
                    id, store_name_ar, store_name_fr, tagline_ar, tagline_fr,
                    currency_ar, currency_fr, delivery_fee, free_delivery_threshold,
                    phone, whatsapp, address_ar, address_fr,
                    announcement_ar, announcement_fr, primary_color, is_open
                ) VALUES (
                    1,
                    'ShopGo',
                    'ShopGo',
                    'خضار وفواكه ومواد غذائية طازجة تصلك لباب بيتك',
                    'Produits frais et épicerie livrés chez vous',
                    'د.ت',
                    'DT',
                    7.000,
                    100.000,
                    '+213 550 12 34 56',
                    '+213550123456',
                    'حي النصر، شارع الحرية رقم 14',
                    'Cité Ennasr, Rue de la Liberté N°14',
                    'توصيل مجاني للطلبات فوق 4000 د.ج — عروض طازجة يومياً!',
                    'Livraison gratuite dès 4000 DA — Offres fraîches chaque jour !',
                    '#16a34a',
                    1
                )
                """
            )

        # Seed 14 Imadas of Mornag Delegation (معتمدية مرناق)
        if conn.execute("SELECT COUNT(*) FROM delivery_zones").fetchone()[0] == 0:
            imadas = [
                ("مرناق", "Mornag", "fixed", 2.000, 0.600, 1.5, 1, 1),
                ("مرناق الغربية", "Mornag Ouest", "fixed", 2.500, 0.600, 2.5, 1, 2),
                ("الزاوية", "Ez-Zaouia", "fixed", 2.500, 0.600, 3.0, 1, 3),
                ("السلام", "Es-Salem", "fixed", 2.500, 0.600, 2.8, 1, 4),
                ("الرسالة", "Er-Rissala", "fixed", 3.000, 0.600, 3.5, 1, 5),
                ("القصيبي", "El Goussaibi", "fixed", 3.000, 0.600, 4.0, 1, 6),
                ("سيدي سالم القارصي", "Sidi Salem El Garsi", "distance", 3.500, 0.600, 5.5, 1, 7),
                ("الخليدية", "El Khalidia", "distance", 4.000, 0.600, 6.5, 1, 8),
                ("الكبوطي", "El Kebouti", "distance", 4.000, 0.600, 6.0, 1, 9),
                ("جبل الرصاص", "Djebel Ressas", "distance", 4.500, 0.600, 8.0, 1, 10),
                ("عين رقاد", "Aïn Regad", "distance", 4.500, 0.600, 7.5, 1, 11),
                ("القنة", "El Gonna", "distance", 4.500, 0.600, 8.5, 1, 12),
                ("سيدي سعد", "Sidi Saad", "distance", 5.000, 0.600, 9.0, 1, 13),
                ("أوذنة", "Oudhna", "distance", 5.500, 0.600, 10.5, 1, 14),
            ]
            conn.executemany(
                """
                INSERT INTO delivery_zones (
                    name_ar, name_fr, pricing_mode, fixed_fee, per_km_rate,
                    default_distance_km, is_active, sort_order
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                imadas,
            )

        # Seed users
        if conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0:
            conn.execute(
                """
                INSERT INTO users (name, email, phone, address, password_hash, role)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    "مدير المتجر",
                    "admin@freshmarket.com",
                    "+213 550 00 00 01",
                    "المقر الرئيسي للمتجر",
                    hash_password("admin123"),
                    "admin",
                ),
            )
            conn.execute(
                """
                INSERT INTO users (name, email, phone, address, password_hash, role)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    "أحمد بن علي",
                    "user@freshmarket.com",
                    "+213 555 22 33 44",
                    "حي الياسمين، عمارة 4، الشقة 12",
                    hash_password("user123"),
                    "customer",
                ),
            )
            conn.execute(
                """
                INSERT INTO users (name, email, phone, address, password_hash, role)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    "سارة منصوري",
                    "sara@freshmarket.com",
                    "+213 661 88 99 10",
                    "شارع الاستقلال، رقم 28",
                    hash_password("user123"),
                    "customer",
                ),
            )

        # Seed categories
        if conn.execute("SELECT COUNT(*) FROM categories").fetchone()[0] == 0:
            categories = [
                ("خضار وفواكه", "Fruits & Légumes", "🥬", "#dcfce7", 1),
                ("ألبان وأجبان وبيض", "Produits Laitiers & Œufs", "🧀", "#fef9c3", 2),
                ("مخبوزات طازجة", "Boulangerie", "🥖", "#ffedd5", 3),
                ("لحوم ودواجن", "Viandes & Volailles", "🥩", "#fee2e2", 4),
                ("مشروبات وعصائر", "Boissons & Jus", "🧃", "#dbeafe", 5),
                ("مواد أساسية وزيوت", "Épicerie & Huiles", "🫒", "#f3e8ff", 6),
            ]
            conn.executemany(
                "INSERT INTO categories (name_ar, name_fr, icon, color, sort_order) VALUES (?, ?, ?, ?, ?)",
                categories,
            )

        # Seed banners
        if conn.execute("SELECT COUNT(*) FROM banners").fetchone()[0] == 0:
            banners = [
                (
                    "خضار وفواكه طازجة من المزرعة",
                    "Fruits & Légumes Frais de la Ferme",
                    "خصم يصل إلى 25% على المنتجات الموسمية المختارة اليوم",
                    "Jusqu'à 25% de réduction sur la sélection du jour",
                    "عرض اليوم",
                    "Offre du jour",
                    "/uploads/banners/banner_fresh.png",
                    "linear-gradient(135deg, #14532d 0%, #16a34a 55%, #4ade80 100%)",
                    1,
                    1,
                    1,
                ),
                (
                    "مخبوزات ساخنة وألبان طبيعية كل صباح",
                    "Pain Chaud & Produits Laitiers Chaque Matin",
                    "توصيل سريع خلال 45 دقيقة في جميع الأحياء",
                    "Livraison express en 45 minutes dans toute la ville",
                    "توصيل سريع",
                    "Livraison Rapide",
                    "/uploads/banners/banner_dairy.png",
                    "linear-gradient(135deg, #9a3412 0%, #ea580c 60%, #fb923c 100%)",
                    2,
                    1,
                    2,
                ),
            ]
            conn.executemany(
                """
                INSERT INTO banners (
                    title_ar, title_fr, subtitle_ar, subtitle_fr,
                    badge_ar, badge_fr, image_url, bg_gradient,
                    link_category_id, is_active, sort_order
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                banners,
            )

        # Seed initial background music track if empty
        if conn.execute("SELECT COUNT(*) FROM music_tracks").fetchone()[0] == 0:
            conn.execute(
                """
                INSERT INTO music_tracks (title_ar, title_fr, audio_url, is_active, sort_order)
                VALUES (?, ?, ?, 1, 1)
                """,
                (
                    "نبض المكان — موسيقى المتجر",
                    "Nabd Al Makan — Ambiance ShopGo",
                    "/uploads/music/nabd-almakan.mp3",
                ),
            )

        # Seed products
        if conn.execute("SELECT COUNT(*) FROM products").fetchone()[0] == 0:
            products = [
                # Category 1: Fruits & Vegetables
                (1, "طماطم طازجة", "Tomates Fraîches", "طماطم بلدية ناضجة مثالية للسلطات والصلصات", "Tomates mûres idéales pour salades et sauces", "1 كغ", "1 kg", 160, 120, 85, "/uploads/products/tomatoes.png", 1),
                (1, "تفاح أحمر مقرمش", "Pommes Rouges", "تفاح طبيعي حلو ومقرمش غني بالفيتامينات", "Pommes rouges croquantes et sucrées", "1 كغ", "1 kg", 380, 320, 60, "/uploads/products/apples.png", 1),
                (1, "موز استوائي", "Bananes Douces", "موز طازج مصدر ممتاز للطاقة والبوتاسيوم", "Bananes fraîches riches en énergie", "1 كغ", "1 kg", 420, None, 48, "/uploads/products/bananas.png", 0),
                (1, "بطاطس ذهبية", "Pommes de Terre", "بطاطس عالية الجودة مناسبة للقلي والطبخ", "Pommes de terre polyvalentes de qualité", "2 كغ", "2 kg", 220, 190, 110, "/uploads/products/potatoes.png", 0),
                # Category 2: Dairy & Eggs
                (2, "حليب طازج كامل الدسم", "Lait Frais Entier", "حليب طبيعي مبستر غني بالكالسيوم", "Lait frais pasteurisé riche en calcium", "1 لتر", "1 L", 140, None, 95, "/uploads/products/milk.png", 1),
                (2, "بيض مزرعة طازج", "Œufs Fermiers (12)", "علبة 12 بيضة بلدية طازجة يومياً", "Boîte de 12 œufs fermiers frais", "12 حبة", "12 pcs", 290, 260, 40, "/uploads/products/eggs.png", 1),
                (2, "جبن أبيض طبيعي", "Fromage Blanc Nature", "جبن كريمي طازج للفطور والسندويشات", "Fromage frais onctueux pour le petit-déjeuner", "250 غ", "250 g", 310, None, 32, "/uploads/products/cheese.png", 0),
                # Category 3: Bakery
                (3, "خبز باغيت تقليدي", "Baguette Tradition", "خبز مقرمش مخبوز يومياً في الفرن", "Pain croustillant cuit chaque matin", "قطعة", "1 pc", 30, None, 150, "/uploads/products/bread.png", 0),
                (3, "كرواسون بالزبدة", "Croissants au Beurre", "4 قطع كرواسون طازجة بالزبدة الطبيعية", "Lot de 4 croissants pur beurre", "4 قطع", "4 pcs", 280, 240, 28, "/uploads/products/croissant.png", 1),
                # Category 4: Meat & Poultry
                (4, "صدر دجاج طازج", "Blanc de Poulet Frais", "فيليه صدر دجاج منزوع العظم طازج ومغلف", "Filet de poulet frais sans os", "1 كغ", "1 kg", 890, 790, 25, "/uploads/products/chicken.png", 1),
                (4, "لحم مفروم ممتاز", "Viande Hachée Extra", "لحم بقري مفروم طازج قليل الدسم", "Viande de bœuf hachée fraîche", "500 غ", "500 g", 950, None, 18, "/uploads/products/beef.png", 0),
                # Category 5: Beverages
                (5, "عصير برتقال طبيعي", "Jus d'Orange 100%", "عصير برتقال طازج بدون سكر مضاف", "Pur jus d'orange sans sucre ajouté", "1 لتر", "1 L", 260, 210, 55, "/uploads/products/juice.png", 1),
                (5, "مياه معدنية طبيعية", "Eau Minérale (6x1.5L)", "حزمة 6 قارورات مياه معدنية نقية", "Pack de 6 bouteilles d'eau minérale", "6 × 1.5 ل", "6 × 1.5 L", 300, None, 75, "/uploads/products/water.png", 0),
                # Category 6: Pantry & Oils
                (6, "زيت زيتون بكر ممتاز", "Huile d'Olive Vierge Extra", "زيت زيتون عصرة أولى على البارد", "Huile d'olive première pression à froid", "1 لتر", "1 L", 1450, 1290, 22, "/uploads/products/olive_oil.png", 1),
                (6, "أرز بسمتي فاخر", "Riz Basmati Premium", "أرز بسمتي طويل الحبة عطري", "Riz basmati long grain parfumé", "1 كغ", "1 kg", 390, None, 64, "/uploads/products/rice.png", 0),
                (6, "قهوة عربية محمصة", "Café Moulu Authentique", "قهوة محمصة بعناية بنكهة غنية", "Café torréfié moulu arôme riche", "250 غ", "250 g", 480, 420, 35, "/uploads/products/coffee.png", 1),
            ]
            conn.executemany(
                """
                INSERT INTO products (
                    category_id, name_ar, name_fr, description_ar, description_fr,
                    unit_ar, unit_fr, price, discount_price, stock, image_url, is_featured
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                products,
            )

        # Seed a few sample orders across recent days so analytics look great right away
        if conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0] == 0:
            now = datetime.utcnow()
            sample_orders = [
                (
                    "FM-1001", 2, "أحمد بن علي", "+213 555 22 33 44",
                    "حي الياسمين، عمارة 4، الشقة 12", "الاتصال قبل الوصول", "cash", "completed",
                    1950, 250, 2200,
                    (now - timedelta(days=3)).strftime("%Y-%m-%d %H:%M:%S"),
                    [(14, "زيت زيتون بكر ممتاز", "Huile d'Olive Vierge Extra", 1290, 1, 1290),
                     (6, "بيض مزرعة طازج", "Œufs Fermiers (12)", 260, 2, 520),
                     (5, "حليب طازج كامل الدسم", "Lait Frais Entier", 140, 1, 140)]
                ),
                (
                    "FM-1002", 3, "سارة منصوري", "+213 661 88 99 10",
                    "شارع الاستقلال، رقم 28", "", "cash", "delivering",
                    1550, 250, 1800,
                    (now - timedelta(days=1)).strftime("%Y-%m-%d %H:%M:%S"),
                    [(10, "صدر دجاج طازج", "Blanc de Poulet Frais", 790, 1, 790),
                     (1, "طماطم طازجة", "Tomates Fraîches", 120, 3, 360),
                     (12, "عصير برتقال طبيعي", "Jus d'Orange 100%", 210, 1, 210),
                     (4, "بطاطس ذهبية", "Pommes de Terre", 190, 1, 190)]
                ),
                (
                    "FM-1003", 2, "أحمد بن علي", "+213 555 22 33 44",
                    "حي الياسمين، عمارة 4، الشقة 12", "تغليف جيد للبيض", "cash", "new",
                    1080, 250, 1330,
                    now.strftime("%Y-%m-%d %H:%M:%S"),
                    [(16, "قهوة عربية محمصة", "Café Moulu Authentique", 420, 1, 420),
                     (2, "تفاح أحمر مقرمش", "Pommes Rouges", 320, 1, 320),
                     (9, "كرواسون بالزبدة", "Croissants au Beurre", 240, 1, 240),
                     (8, "خبز باغيت تقليدي", "Baguette Tradition", 30, 3, 90)]
                ),
            ]
            for (ord_num, uid, cname, cphone, caddr, notes, pmethod, status, sub, dfee, tot, created, items) in sample_orders:
                cur = conn.execute(
                    """
                    INSERT INTO orders (
                        order_number, user_id, customer_name, customer_phone, customer_address,
                        notes, payment_method, status, subtotal, delivery_fee, total, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (ord_num, uid, cname, cphone, caddr, notes, pmethod, status, sub, dfee, tot, created, created),
                )
                oid = cur.lastrowid
                for pid, par, pfr, up, qty, lt in items:
                    conn.execute(
                        """
                        INSERT INTO order_items (
                            order_id, product_id, product_name_ar, product_name_fr,
                            unit_price, quantity, line_total
                        ) VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                        (oid, pid, par, pfr, up, qty, lt),
                    )