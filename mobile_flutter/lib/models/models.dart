import 'dart:convert';

class StoreSettings {
  final String storeNameAr;
  final String storeNameFr;
  final String taglineAr;
  final String taglineFr;
  final String currencyAr;
  final String currencyFr;
  final double deliveryFee;
  final double freeDeliveryThreshold;
  final String announcementAr;
  final String announcementFr;
  final String logoEmoji;
  final String logoUrl;
  final String heroTitleAr;
  final String heroTitleFr;
  final String searchPlaceholderAr;
  final String searchPlaceholderFr;
  final String addToCartLabelAr;
  final String addToCartLabelFr;
  final bool isOpen;
  final bool enableMornagZones;
  final bool enableGpsLocation;
  final bool enableDistancePricing;
  final bool enablePhoneConfirmation;
  final double deliveryPerKmRate;
  final String bgMode;
  final String bgColor;
  final String bgImageUrl;
  final List<String> bgImages;
  final int bgSlideshowSeconds;
  final double bgOverlayOpacity;

  StoreSettings({
    required this.storeNameAr,
    required this.storeNameFr,
    required this.taglineAr,
    required this.taglineFr,
    required this.currencyAr,
    required this.currencyFr,
    required this.deliveryFee,
    required this.freeDeliveryThreshold,
    required this.announcementAr,
    required this.announcementFr,
    required this.logoEmoji,
    required this.logoUrl,
    required this.heroTitleAr,
    required this.heroTitleFr,
    required this.searchPlaceholderAr,
    required this.searchPlaceholderFr,
    required this.addToCartLabelAr,
    required this.addToCartLabelFr,
    required this.isOpen,
    required this.enableMornagZones,
    required this.enableGpsLocation,
    required this.enableDistancePricing,
    required this.enablePhoneConfirmation,
    required this.deliveryPerKmRate,
    required this.bgMode,
    required this.bgColor,
    required this.bgImageUrl,
    required this.bgImages,
    required this.bgSlideshowSeconds,
    required this.bgOverlayOpacity,
  });

  static List<String> _parseImages(dynamic raw) {
    if (raw == null) return [];
    if (raw is List) return raw.map((e) => e.toString()).where((e) => e.isNotEmpty).toList();
    try {
      final dec = jsonDecode(raw.toString());
      if (dec is List) return dec.map((e) => e.toString()).where((e) => e.isNotEmpty).toList();
    } catch (_) {}
    return [];
  }

  factory StoreSettings.fromJson(Map<String, dynamic> j) => StoreSettings(
        storeNameAr: j['store_name_ar'] ?? '',
        storeNameFr: j['store_name_fr'] ?? '',
        taglineAr: j['tagline_ar'] ?? '',
        taglineFr: j['tagline_fr'] ?? '',
        currencyAr: j['currency_ar'] ?? 'د.ت',
        currencyFr: j['currency_fr'] ?? 'DT',
        deliveryFee: (j['delivery_fee'] as num?)?.toDouble() ?? 0,
        freeDeliveryThreshold: (j['free_delivery_threshold'] as num?)?.toDouble() ?? 0,
        announcementAr: j['announcement_ar'] ?? '',
        announcementFr: j['announcement_fr'] ?? '',
        logoEmoji: j['logo_emoji'] ?? '🛒',
        logoUrl: j['logo_url'] ?? '',
        heroTitleAr: j['hero_title_ar'] ?? '',
        heroTitleFr: j['hero_title_fr'] ?? '',
        searchPlaceholderAr: j['search_placeholder_ar'] ?? '',
        searchPlaceholderFr: j['search_placeholder_fr'] ?? '',
        addToCartLabelAr: j['add_to_cart_label_ar'] ?? '',
        addToCartLabelFr: j['add_to_cart_label_fr'] ?? '',
        isOpen: (j['is_open'] ?? 1) == 1,
        enableMornagZones: (j['enable_mornag_zones'] ?? 1) == 1,
        enableGpsLocation: (j['enable_gps_location'] ?? 1) == 1,
        enableDistancePricing: (j['enable_distance_pricing'] ?? 1) == 1,
        enablePhoneConfirmation: (j['enable_phone_confirmation'] ?? 1) == 1,
        deliveryPerKmRate: (j['delivery_per_km_rate'] as num?)?.toDouble() ?? 0.600,
        bgMode: j['bg_mode'] ?? 'color',
        bgColor: j['bg_color'] ?? '#f8fafc',
        bgImageUrl: j['bg_image_url'] ?? '',
        bgImages: _parseImages(j['bg_images']),
        bgSlideshowSeconds: (j['bg_slideshow_seconds'] as num?)?.toInt() ?? 6,
        bgOverlayOpacity: (j['bg_overlay_opacity'] as num?)?.toDouble() ?? 0.78,
      );
}

class DeliveryZoneModel {
  final int id;
  final String nameAr;
  final String nameFr;
  final String pricingMode;
  final double fixedFee;
  final double perKmRate;
  final double defaultDistanceKm;

  DeliveryZoneModel({
    required this.id,
    required this.nameAr,
    required this.nameFr,
    required this.pricingMode,
    required this.fixedFee,
    required this.perKmRate,
    required this.defaultDistanceKm,
  });

  factory DeliveryZoneModel.fromJson(Map<String, dynamic> j) => DeliveryZoneModel(
        id: j['id'],
        nameAr: j['name_ar'] ?? '',
        nameFr: j['name_fr'] ?? '',
        pricingMode: j['pricing_mode'] ?? 'fixed',
        fixedFee: (j['fixed_fee'] as num?)?.toDouble() ?? 3.0,
        perKmRate: (j['per_km_rate'] as num?)?.toDouble() ?? 0.6,
        defaultDistanceKm: (j['default_distance_km'] as num?)?.toDouble() ?? 3.0,
      );
}

class CategoryModel {
  final int id;
  final String nameAr;
  final String nameFr;
  final String icon;

  CategoryModel({required this.id, required this.nameAr, required this.nameFr, required this.icon});

  factory CategoryModel.fromJson(Map<String, dynamic> j) => CategoryModel(
        id: j['id'],
        nameAr: j['name_ar'] ?? '',
        nameFr: j['name_fr'] ?? '',
        icon: j['icon'] ?? '🛒',
      );
}

class ProductModel {
  final int id;
  final int categoryId;
  final String nameAr;
  final String nameFr;
  final String unitAr;
  final String unitFr;
  final double price;
  final double? discountPrice;
  final int stock;
  final String imageUrl;
  final String barcode;
  final bool isFeatured;

  ProductModel({
    required this.id,
    required this.categoryId,
    required this.nameAr,
    required this.nameFr,
    required this.unitAr,
    required this.unitFr,
    required this.price,
    required this.discountPrice,
    required this.stock,
    required this.imageUrl,
    required this.barcode,
    required this.isFeatured,
  });

  double get effectivePrice => discountPrice ?? price;

  factory ProductModel.fromJson(Map<String, dynamic> j) => ProductModel(
        id: j['id'],
        categoryId: j['category_id'],
        nameAr: j['name_ar'] ?? '',
        nameFr: j['name_fr'] ?? '',
        unitAr: j['unit_ar'] ?? '',
        unitFr: j['unit_fr'] ?? '',
        price: (j['price'] as num).toDouble(),
        discountPrice: j['discount_price'] != null ? (j['discount_price'] as num).toDouble() : null,
        stock: j['stock'] ?? 0,
        imageUrl: j['image_url'] ?? '',
        barcode: j['barcode'] ?? '',
        isFeatured: (j['is_featured'] ?? 0) == 1,
      );
}

class OrderModel {
  final int id;
  final String orderNumber;
  final String customerName;
  final String customerPhone;
  final String customerAddress;
  final String status;
  final double total;
  final String createdAt;

  OrderModel({
    required this.id,
    required this.orderNumber,
    required this.customerName,
    required this.customerPhone,
    required this.customerAddress,
    required this.status,
    required this.total,
    required this.createdAt,
  });

  factory OrderModel.fromJson(Map<String, dynamic> j) => OrderModel(
        id: j['id'],
        orderNumber: j['order_number'] ?? '',
        customerName: j['customer_name'] ?? '',
        customerPhone: j['customer_phone'] ?? '',
        customerAddress: j['customer_address'] ?? '',
        status: j['status'] ?? 'new',
        total: (j['total'] as num).toDouble(),
        createdAt: j['created_at'] ?? '',
      );
}

class UserModel {
  final int id;
  final String name;
  final String email;
  final String phone;
  final String address;
  final String role;

  UserModel({
    required this.id,
    required this.name,
    required this.email,
    required this.phone,
    required this.address,
    required this.role,
  });

  bool get isAdmin => role == 'admin';

  factory UserModel.fromJson(Map<String, dynamic> j) => UserModel(
        id: j['id'],
        name: j['name'] ?? '',
        email: j['email'] ?? '',
        phone: j['phone'] ?? '',
        address: j['address'] ?? '',
        role: j['role'] ?? 'customer',
      );
}
