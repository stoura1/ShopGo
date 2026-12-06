import os
from PIL import Image, ImageDraw, ImageFont

from .database import BASE_DIR, UPLOADS_DIR

WEB_ICONS_DIR = os.path.join(BASE_DIR, "web", "icons")


def _load_font(size: int):
    candidates = [
        "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/arial.ttf",
        "C:/Windows/Fonts/calibri.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def _draw_gradient(img: Image.Image, c1: tuple, c2: tuple):
    w, h = img.size
    draw = ImageDraw.Draw(img)
    for y in range(h):
        ratio = y / max(h - 1, 1)
        r = int(c1[0] + (c2[0] - c1[0]) * ratio)
        g = int(c1[1] + (c2[1] - c1[1]) * ratio)
        b = int(c1[2] + (c2[2] - c1[2]) * ratio)
        draw.line([(0, y), (w, y)], fill=(r, g, b))


def _make_product_card(path: str, bg1: tuple, bg2: tuple, accent: tuple, shape: str, label: str):
    if os.path.exists(path):
        return
    size = 480
    img = Image.new("RGB", (size, size), bg1)
    _draw_gradient(img, bg1, bg2)
    draw = ImageDraw.Draw(img)

    # Soft decorative rings
    draw.ellipse([40, 40, 440, 440], fill=(255, 255, 255), outline=None)
    # Inner tinted circle
    tint = (
        min(255, int(accent[0] * 0.25 + 190)),
        min(255, int(accent[1] * 0.25 + 190)),
        min(255, int(accent[2] * 0.25 + 190)),
    )
    draw.ellipse([70, 70, 410, 410], fill=tint)

    cx, cy = size // 2, size // 2 - 15
    if shape == "tomato":
        draw.ellipse([cx - 85, cy - 75, cx + 85, cy + 85], fill=(220, 38, 38))
        draw.ellipse([cx - 55, cy - 50, cx - 15, cy - 15], fill=(248, 113, 113))
        draw.polygon([(cx, cy - 75), (cx - 25, cy - 102), (cx + 25, cy - 102)], fill=(22, 163, 74))
    elif shape == "apple":
        draw.ellipse([cx - 80, cy - 70, cx + 10, cy + 80], fill=(220, 38, 38))
        draw.ellipse([cx - 10, cy - 70, cx + 80, cy + 80], fill=(185, 28, 28))
        draw.rectangle([cx - 6, cy - 100, cx + 6, cy - 65], fill=(120, 53, 15))
        draw.ellipse([cx + 4, cy - 102, cx + 48, cy - 72], fill=(34, 197, 94))
    elif shape == "banana":
        draw.arc([cx - 95, cy - 85, cx + 95, cy + 95], start=20, end=170, fill=(234, 179, 8), width=36)
        draw.arc([cx - 75, cy - 65, cx + 105, cy + 75], start=25, end=165, fill=(250, 204, 21), width=22)
    elif shape == "potato":
        draw.ellipse([cx - 95, cy - 55, cx + 45, cy + 65], fill=(217, 160, 91))
        draw.ellipse([cx - 20, cy - 25, cx + 100, cy + 80], fill=(180, 125, 65))
    elif shape == "milk":
        draw.rectangle([cx - 55, cy - 65, cx + 55, cy + 90], fill=(255, 255, 255), outline=(59, 130, 246), width=5)
        draw.polygon([(cx - 55, cy - 65), (cx, cy - 105), (cx + 55, cy - 65)], fill=(59, 130, 246))
        draw.rectangle([cx - 42, cy - 10, cx + 42, cy + 45], fill=(147, 197, 253))
    elif shape == "eggs":
        for dx, dy in [(-55, -20), (0, -25), (55, -20), (-30, 35), (30, 35)]:
            draw.ellipse([cx + dx - 28, cy + dy - 36, cx + dx + 28, cy + dy + 36], fill=(254, 243, 199), outline=(217, 119, 6), width=3)
    elif shape == "cheese":
        draw.polygon([(cx - 85, cy + 55), (cx + 85, cy + 55), (cx + 50, cy - 65)], fill=(250, 204, 21))
        draw.ellipse([cx - 10, cy + 5, cx + 16, cy + 31], fill=(234, 179, 8))
        draw.ellipse([cx + 25, cy + 20, cx + 45, cy + 40], fill=(234, 179, 8))
    elif shape == "bread":
        draw.rounded_rectangle([cx - 105, cy - 40, cx + 105, cy + 45], radius=40, fill=(217, 119, 6))
        for offset in (-55, 0, 55):
            draw.line([(cx + offset - 15, cy - 28), (cx + offset + 15, cy + 12)], fill=(254, 215, 170), width=7)
    elif shape == "croissant":
        draw.arc([cx - 95, cy - 55, cx + 95, cy + 85], start=190, end=350, fill=(217, 119, 6), width=42)
        draw.arc([cx - 70, cy - 40, cx + 70, cy + 65], start=200, end=340, fill=(245, 158, 11), width=20)
    elif shape == "chicken":
        draw.ellipse([cx - 85, cy - 50, cx + 65, cy + 65], fill=(254, 205, 211), outline=(225, 29, 72), width=4)
        draw.ellipse([cx - 50, cy - 25, cx + 35, cy + 40], fill=(253, 164, 175))
    elif shape == "beef":
        draw.rounded_rectangle([cx - 85, cy - 55, cx + 85, cy + 65], radius=32, fill=(185, 28, 28))
        draw.ellipse([cx - 45, cy - 20, cx + 10, cy + 25], fill=(254, 226, 226))
    elif shape == "juice":
        draw.rounded_rectangle([cx - 48, cy - 70, cx + 48, cy + 85], radius=14, fill=(249, 115, 22))
        draw.rectangle([cx - 20, cy - 92, cx + 20, cy - 70], fill=(234, 88, 12))
        draw.ellipse([cx - 28, cy - 20, cx + 28, cy + 36], fill=(254, 215, 170))
    elif shape == "water":
        draw.rounded_rectangle([cx - 38, cy - 60, cx + 38, cy + 85], radius=18, fill=(56, 189, 248))
        draw.rectangle([cx - 16, cy - 88, cx + 16, cy - 60], fill=(2, 132, 199))
        draw.rectangle([cx - 38, cy - 5, cx + 38, cy + 32], fill=(224, 242, 254))
    elif shape == "olive_oil":
        draw.rounded_rectangle([cx - 42, cy - 45, cx + 42, cy + 85], radius=22, fill=(101, 163, 13))
        draw.rectangle([cx - 14, cy - 92, cx + 14, cy - 45], fill=(77, 124, 15))
        draw.rectangle([cx - 30, cy - 5, cx + 30, cy + 45], fill=(254, 249, 195))
    elif shape == "rice":
        draw.rounded_rectangle([cx - 65, cy - 65, cx + 65, cy + 85], radius=18, fill=(245, 245, 244), outline=(168, 162, 158), width=4)
        draw.rectangle([cx - 48, cy - 18, cx + 48, cy + 36], fill=(22, 163, 74))
    else:  # coffee
        draw.rounded_rectangle([cx - 58, cy - 68, cx + 58, cy + 85], radius=14, fill=(120, 53, 15))
        draw.rectangle([cx - 42, cy - 20, cx + 42, cy + 38], fill=(217, 119, 6))

    font = _load_font(28)
    bbox = draw.textbbox((0, 0), label, font=font)
    tw = bbox[2] - bbox[0]
    draw.text(((size - tw) / 2, size - 54), label, fill=(255, 255, 255), font=font)
    img.save(path, format="PNG")


def _make_banner(path: str, c1: tuple, c2: tuple, label: str):
    if os.path.exists(path):
        return
    w, h = 1200, 440
    img = Image.new("RGB", (w, h), c1)
    _draw_gradient(img, c1, c2)
    draw = ImageDraw.Draw(img)
    draw.ellipse([820, -60, 1260, 380], fill=(255, 255, 255), outline=None)
    draw.ellipse([860, -20, 1220, 340], fill=c2)
    font = _load_font(44)
    draw.text((70, 180), label, fill=(255, 255, 255), font=font)
    img.save(path, format="PNG")


def _make_pwa_icon(path: str, size: int):
    if os.path.exists(path):
        return
    img = Image.new("RGB", (size, size), (22, 163, 74))
    _draw_gradient(img, (21, 128, 61), (34, 197, 94))
    draw = ImageDraw.Draw(img)
    pad = int(size * 0.16)
    draw.rounded_rectangle([pad, pad, size - pad, size - pad], radius=int(size * 0.22), fill=(255, 255, 255))
    # Shopping basket icon shape
    bx1, by1 = int(size * 0.28), int(size * 0.42)
    bx2, by2 = int(size * 0.72), int(size * 0.72)
    draw.polygon(
        [(bx1, by1), (bx2, by1), (bx2 - int(size * 0.06), by2), (bx1 + int(size * 0.06), by2)],
        fill=(22, 163, 74),
    )
    draw.arc(
        [int(size * 0.34), int(size * 0.24), int(size * 0.66), int(size * 0.52)],
        start=180,
        end=360,
        fill=(21, 128, 61),
        width=max(6, size // 28),
    )
    img.save(path, format="PNG")


def ensure_generated_assets():
    products_dir = os.path.join(UPLOADS_DIR, "products")
    banners_dir = os.path.join(UPLOADS_DIR, "banners")
    os.makedirs(products_dir, exist_ok=True)
    os.makedirs(banners_dir, exist_ok=True)
    os.makedirs(WEB_ICONS_DIR, exist_ok=True)

    cards = [
        ("tomatoes.png", (220, 38, 38), (248, 113, 113), (220, 38, 38), "tomato", "TOMATES"),
        ("apples.png", (185, 28, 28), (239, 68, 68), (185, 28, 28), "apple", "POMMES"),
        ("bananas.png", (202, 138, 4), (250, 204, 21), (202, 138, 4), "banana", "BANANES"),
        ("potatoes.png", (161, 98, 7), (217, 160, 91), (161, 98, 7), "potato", "POMMES DE TERRE"),
        ("milk.png", (37, 99, 235), (96, 165, 250), (37, 99, 235), "milk", "LAIT FRAIS"),
        ("eggs.png", (217, 119, 6), (251, 191, 36), (217, 119, 6), "eggs", "OEUFS"),
        ("cheese.png", (202, 138, 4), (253, 224, 71), (202, 138, 4), "cheese", "FROMAGE"),
        ("bread.png", (180, 83, 9), (245, 158, 11), (180, 83, 9), "bread", "BAGUETTE"),
        ("croissant.png", (154, 52, 18), (249, 115, 22), (154, 52, 18), "croissant", "CROISSANT"),
        ("chicken.png", (190, 18, 60), (251, 113, 133), (190, 18, 60), "chicken", "POULET"),
        ("beef.png", (153, 27, 27), (220, 38, 38), (153, 27, 27), "beef", "VIANDE"),
        ("juice.png", (234, 88, 12), (251, 146, 60), (234, 88, 12), "juice", "JUS D'ORANGE"),
        ("water.png", (2, 132, 199), (56, 189, 248), (2, 132, 199), "water", "EAU MINERALE"),
        ("olive_oil.png", (77, 124, 15), (132, 204, 22), (77, 124, 15), "olive_oil", "HUILE D'OLIVE"),
        ("rice.png", (21, 128, 61), (74, 222, 128), (21, 128, 61), "rice", "RIZ BASMATI"),
        ("coffee.png", (92, 42, 14), (161, 98, 7), (92, 42, 14), "coffee", "CAFE"),
    ]
    for fname, bg1, bg2, accent, shape, label in cards:
        _make_product_card(os.path.join(products_dir, fname), bg1, bg2, accent, shape, label)

    _make_banner(os.path.join(banners_dir, "banner_fresh.png"), (20, 83, 45), (34, 197, 94), "FreshMarket")
    _make_banner(os.path.join(banners_dir, "banner_dairy.png"), (154, 52, 18), (249, 115, 22), "Express Delivery")

    _make_pwa_icon(os.path.join(WEB_ICONS_DIR, "icon-192.png"), 192)
    _make_pwa_icon(os.path.join(WEB_ICONS_DIR, "icon-512.png"), 512)
