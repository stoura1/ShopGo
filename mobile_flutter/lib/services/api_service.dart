import 'dart:convert';
import 'package:http/http.dart' as http;
import '../models/models.dart';

class ApiService {
  String baseUrl;
  String? token;

  ApiService({this.baseUrl = 'http://10.0.2.2:8080', this.token});

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (token != null && token!.isNotEmpty) 'Authorization': 'Bearer $token',
      };

  String resolveImageUrl(String path) {
    if (path.isEmpty) return '';
    if (path.startsWith('http')) return path;
    return '$baseUrl$path';
  }

  Future<Map<String, dynamic>> _request(String method, String path, {Map<String, dynamic>? body}) async {
    final uri = Uri.parse('$baseUrl$path');
    late http.Response res;
    if (method == 'GET') {
      res = await http.get(uri, headers: _headers);
    } else if (method == 'POST') {
      res = await http.post(uri, headers: _headers, body: jsonEncode(body ?? {}));
    } else if (method == 'PUT') {
      res = await http.put(uri, headers: _headers, body: jsonEncode(body ?? {}));
    } else if (method == 'PATCH') {
      res = await http.patch(uri, headers: _headers, body: jsonEncode(body ?? {}));
    } else {
      res = await http.delete(uri, headers: _headers);
    }
    final decoded = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    if (res.statusCode >= 400) {
      throw Exception(decoded['detail'] ?? 'Request failed (${res.statusCode})');
    }
    return decoded;
  }

  Future<StoreSettings> fetchSettings() async {
    final data = await _request('GET', '/api/store/settings');
    return StoreSettings.fromJson(data['settings']);
  }

  Future<List<CategoryModel>> fetchCategories() async {
    final data = await _request('GET', '/api/categories');
    return (data['categories'] as List).map((e) => CategoryModel.fromJson(e)).toList();
  }

  Future<List<ProductModel>> fetchProducts({int? categoryId, String? query, int page = 1, int perPage = 40}) async {
    final params = <String, String>{'page': '$page', 'per_page': '$perPage'};
    if (categoryId != null) params['category_id'] = '$categoryId';
    if (query != null && query.isNotEmpty) params['q'] = query;
    final qs = '?${Uri(queryParameters: params).query}';
    final data = await _request('GET', '/api/products$qs');
    return (data['products'] as List).map((e) => ProductModel.fromJson(e)).toList();
  }

  Future<({String token, UserModel user})> login(String email, String password) async {
    final data = await _request('POST', '/api/auth/login', body: {'email': email, 'password': password});
    token = data['token'];
    return (token: data['token'] as String, user: UserModel.fromJson(data['user']));
  }

  Future<List<DeliveryZoneModel>> fetchDeliveryZones() async {
    final data = await _request('GET', '/api/delivery/zones');
    return (data['zones'] as List).map((e) => DeliveryZoneModel.fromJson(e)).toList();
  }

  Future<Map<String, dynamic>> fetchDeliveryQuote({
    int? imadaId,
    required double subtotal,
    double? lat,
    double? lng,
  }) async {
    return await _request('POST', '/api/delivery/quote', body: {
      'imada_id': imadaId,
      'subtotal': subtotal,
      'lat': lat,
      'lng': lng,
    });
  }

  Future<OrderModel> createOrder({
    required String name,
    required String phone,
    required String address,
    int? imadaId,
    double? customerLat,
    double? customerLng,
    required List<Map<String, dynamic>> items,
  }) async {
    final data = await _request('POST', '/api/orders', body: {
      'customer_name': name,
      'customer_phone': phone,
      'customer_address': address,
      'imada_id': imadaId,
      'customer_lat': customerLat,
      'customer_lng': customerLng,
      'items': items,
    });
    return OrderModel.fromJson(data['order']);
  }

  Future<List<OrderModel>> fetchMyOrders() async {
    final data = await _request('GET', '/api/orders/my');
    return (data['orders'] as List).map((e) => OrderModel.fromJson(e)).toList();
  }

  Future<List<OrderModel>> fetchAdminOrders() async {
    final data = await _request('GET', '/api/admin/orders');
    return (data['orders'] as List).map((e) => OrderModel.fromJson(e)).toList();
  }

  Future<Map<String, dynamic>> fetchAdminAnalytics() async {
    return await _request('GET', '/api/admin/analytics');
  }

  Future<void> updateOrderStatus(int orderId, String status) async {
    await _request('PATCH', '/api/admin/orders/$orderId/status', body: {'status': status});
  }

  Future<void> upsertProduct({
    int? productId,
    required int categoryId,
    required String nameAr,
    required String nameFr,
    required double price,
    double? discountPrice,
    required int stock,
    String barcode = '',
  }) async {
    final body = {
      'category_id': categoryId,
      'name_ar': nameAr,
      'name_fr': nameFr,
      'price': price,
      'discount_price': discountPrice,
      'stock': stock,
      'barcode': barcode,
      'unit_ar': 'وحدة',
      'unit_fr': 'unité',
      'image_url': '/uploads/products/tomatoes.png',
      'is_active': 1,
    };
    if (productId == null) {
      await _request('POST', '/api/admin/products', body: body);
    } else {
      await _request('PUT', '/api/admin/products/$productId', body: body);
    }
  }

  Future<void> updateStoreSettings({
    required String storeNameAr,
    required String storeNameFr,
    required String taglineAr,
    required String taglineFr,
    required String logoEmoji,
    required String logoUrl,
    required String announcementAr,
    required String announcementFr,
    required String heroTitleAr,
    required String addToCartLabelAr,
    required double deliveryFee,
    required double deliveryPerKmRate,
    required bool enableMornagZones,
    required bool enableGpsLocation,
    required bool enableDistancePricing,
    required bool enablePhoneConfirmation,
    required bool isOpen,
  }) async {
    await _request('PUT', '/api/admin/store/settings', body: {
      'store_name_ar': storeNameAr,
      'store_name_fr': storeNameFr,
      'tagline_ar': taglineAr,
      'tagline_fr': taglineFr,
      'logo_emoji': logoEmoji,
      'logo_url': logoUrl,
      'announcement_ar': announcementAr,
      'announcement_fr': announcementFr,
      'hero_title_ar': heroTitleAr,
      'add_to_cart_label_ar': addToCartLabelAr,
      'delivery_fee': deliveryFee,
      'delivery_per_km_rate': deliveryPerKmRate,
      'enable_mornag_zones': enableMornagZones ? 1 : 0,
      'enable_gps_location': enableGpsLocation ? 1 : 0,
      'enable_distance_pricing': enableDistancePricing ? 1 : 0,
      'enable_phone_confirmation': enablePhoneConfirmation ? 1 : 0,
      'is_open': isOpen ? 1 : 0,
    });
  }
}
