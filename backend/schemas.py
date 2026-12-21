from typing import List, Optional
from pydantic import BaseModel, Field


class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=4, max_length=120)
    password: str = Field(..., min_length=4, max_length=100)
    phone: str = ""
    address: str = ""


class AdminCustomerCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=4, max_length=120)
    password: str = Field(..., min_length=4, max_length=100)
    phone: str = ""
    address: str = ""
    is_active: int = Field(default=1, ge=0, le=1)


class LoginRequest(BaseModel):
    email: str
    password: str


class ProfileUpdateRequest(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None


class StoreSettingsUpdate(BaseModel):
    store_name_ar: Optional[str] = None
    store_name_fr: Optional[str] = None
    tagline_ar: Optional[str] = None
    tagline_fr: Optional[str] = None
    currency_ar: Optional[str] = None
    currency_fr: Optional[str] = None
    delivery_fee: Optional[float] = Field(default=None, ge=0)
    free_delivery_threshold: Optional[float] = Field(default=None, ge=0)
    phone: Optional[str] = None
    whatsapp: Optional[str] = None
    address_ar: Optional[str] = None
    address_fr: Optional[str] = None
    announcement_ar: Optional[str] = None
    announcement_fr: Optional[str] = None
    primary_color: Optional[str] = None
    is_open: Optional[int] = Field(default=None, ge=0, le=1)
    logo_emoji: Optional[str] = None
    logo_url: Optional[str] = None
    font_family: Optional[str] = None
    site_title_ar: Optional[str] = None
    site_title_fr: Optional[str] = None
    hero_title_ar: Optional[str] = None
    hero_title_fr: Optional[str] = None
    all_products_title_ar: Optional[str] = None
    all_products_title_fr: Optional[str] = None
    featured_title_ar: Optional[str] = None
    featured_title_fr: Optional[str] = None
    offers_title_ar: Optional[str] = None
    offers_title_fr: Optional[str] = None
    categories_title_ar: Optional[str] = None
    categories_title_fr: Optional[str] = None
    search_placeholder_ar: Optional[str] = None
    search_placeholder_fr: Optional[str] = None
    add_to_cart_label_ar: Optional[str] = None
    add_to_cart_label_fr: Optional[str] = None
    footer_text_ar: Optional[str] = None
    footer_text_fr: Optional[str] = None
    enable_mornag_zones: Optional[int] = Field(default=None, ge=0, le=1)
    enable_gps_location: Optional[int] = Field(default=None, ge=0, le=1)
    enable_distance_pricing: Optional[int] = Field(default=None, ge=0, le=1)
    enable_phone_confirmation: Optional[int] = Field(default=None, ge=0, le=1)
    delivery_per_km_rate: Optional[float] = Field(default=None, ge=0)
    store_lat: Optional[float] = None
    store_lng: Optional[float] = None
    bg_mode: Optional[str] = Field(default=None, pattern="^(color|image|slideshow)$")
    bg_color: Optional[str] = None
    bg_image_url: Optional[str] = None
    bg_images: Optional[str] = None
    bg_slideshow_seconds: Optional[int] = Field(default=None, ge=2, le=60)
    bg_overlay_opacity: Optional[float] = Field(default=None, ge=0.0, le=0.95)
    mobile_nav_config: Optional[str] = None
    popup_ads_enabled: Optional[int] = Field(default=None, ge=0, le=1)
    popup_ads_interval_seconds: Optional[int] = Field(default=None, ge=3, le=600)
    popup_ads_max_width: Optional[int] = Field(default=None, ge=360, le=1400)
    popup_ads_image_height: Optional[int] = Field(default=None, ge=160, le=800)
    bg_music_enabled: Optional[int] = Field(default=None, ge=0, le=1)
    bg_music_volume: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class DeliveryZoneUpdate(BaseModel):
    name_ar: Optional[str] = None
    name_fr: Optional[str] = None
    pricing_mode: Optional[str] = Field(default=None, pattern="^(fixed|distance)$")
    fixed_fee: Optional[float] = Field(default=None, ge=0)
    per_km_rate: Optional[float] = Field(default=None, ge=0)
    default_distance_km: Optional[float] = Field(default=None, ge=0)
    is_active: Optional[int] = Field(default=None, ge=0, le=1)


class DeliveryQuoteRequest(BaseModel):
    imada_id: Optional[int] = None
    subtotal: float = Field(default=0.0, ge=0)
    lat: Optional[float] = None
    lng: Optional[float] = None


class BannerPayload(BaseModel):
    title_ar: str = Field(..., min_length=1)
    title_fr: str = Field(..., min_length=1)
    subtitle_ar: str = ""
    subtitle_fr: str = ""
    badge_ar: str = ""
    badge_fr: str = ""
    image_url: str = ""
    bg_gradient: str = "linear-gradient(135deg, #14532d 0%, #16a34a 55%, #4ade80 100%)"
    link_category_id: Optional[int] = None
    is_active: int = 1
    sort_order: int = 0


class PopupAdPayload(BaseModel):
    title_ar: str = Field(..., min_length=1)
    title_fr: str = Field(..., min_length=1)
    subtitle_ar: str = ""
    subtitle_fr: str = ""
    badge_ar: str = ""
    badge_fr: str = ""
    image_url: str = ""
    cta_label_ar: str = ""
    cta_label_fr: str = ""
    link_category_id: Optional[int] = None
    is_active: int = 1
    sort_order: int = 0


class MusicTrackPayload(BaseModel):
    title_ar: str = Field(..., min_length=1)
    title_fr: str = Field(..., min_length=1)
    audio_url: str = Field(..., min_length=1)
    is_active: int = Field(default=1, ge=0, le=1)
    sort_order: int = 0


class CategoryPayload(BaseModel):
    name_ar: str = Field(..., min_length=1)
    name_fr: str = Field(..., min_length=1)
    icon: str = "🛒"
    color: str = "#dcfce7"
    sort_order: int = 0
    is_active: int = 1


class ProductPayload(BaseModel):
    category_id: int
    name_ar: str = Field(..., min_length=1)
    name_fr: str = Field(..., min_length=1)
    description_ar: str = ""
    description_fr: str = ""
    unit_ar: str = "1 كغ"
    unit_fr: str = "1 kg"
    price: float = Field(..., gt=0)
    discount_price: Optional[float] = Field(default=None, ge=0)
    stock: int = Field(default=0, ge=0)
    image_url: str = ""
    barcode: str = ""
    is_featured: int = 0
    is_active: int = 1


class ProductQuickPatch(BaseModel):
    price: Optional[float] = Field(default=None, gt=0)
    discount_price: Optional[float] = Field(default=None, ge=0)
    clear_discount: bool = False
    stock: Optional[int] = Field(default=None, ge=0)
    is_featured: Optional[int] = Field(default=None, ge=0, le=1)
    is_active: Optional[int] = Field(default=None, ge=0, le=1)
    name_ar: Optional[str] = None
    name_fr: Optional[str] = None
    barcode: Optional[str] = None


class OrderItemInput(BaseModel):
    product_id: int
    quantity: int = Field(..., gt=0)


class CreateOrderRequest(BaseModel):
    customer_name: str = Field(..., min_length=2)
    customer_phone: str = Field(..., min_length=5)
    customer_address: str = ""
    notes: str = ""
    payment_method: str = "cash"
    imada_id: Optional[int] = None
    customer_lat: Optional[float] = None
    customer_lng: Optional[float] = None
    items: List[OrderItemInput] = Field(..., min_length=1)


class OrderStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(new|preparing|delivering|completed|cancelled)$")


class ImageUploadBase64(BaseModel):
    filename: str = "image.png"
    folder: str = "products"
    data_base64: str