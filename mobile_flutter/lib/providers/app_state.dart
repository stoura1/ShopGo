import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/models.dart';
import '../services/api_service.dart';

class CartItem {
  final ProductModel product;
  int quantity;
  CartItem({required this.product, this.quantity = 1});
}

class AppState extends ChangeNotifier {
  final ApiService api = ApiService();
  String lang = 'ar';
  bool loading = false;
  StoreSettings? settings;
  List<CategoryModel> categories = [];
  List<ProductModel> products = [];
  List<DeliveryZoneModel> deliveryZones = [];
  int? selectedImadaId;
  double quotedDeliveryFee = 0.0;
  List<CartItem> cart = [];
  UserModel? user;
  int? selectedCategoryId;
  String searchQuery = '';

  bool get isAr => lang == 'ar';

  String tr(String ar, String fr) => isAr ? ar : fr;

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    lang = prefs.getString('fm_lang') ?? 'ar';
    final savedUrl = prefs.getString('fm_api_url');
    if (savedUrl != null && savedUrl.isNotEmpty) {
      api.baseUrl = savedUrl;
    }
    api.token = prefs.getString('fm_token');
    await refreshStore();
  }

  Future<void> setServerUrl(String url) async {
    final clean = url.trim().replaceAll(RegExp(r'/+$'), '');
    api.baseUrl = clean;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('fm_api_url', clean);
    await refreshStore();
  }

  Future<void> toggleLang() async {
    lang = isAr ? 'fr' : 'ar';
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('fm_lang', lang);
    notifyListeners();
  }

  Future<void> refreshStore() async {
    loading = true;
    notifyListeners();
    try {
      settings = await api.fetchSettings();
      categories = await api.fetchCategories();
      deliveryZones = await api.fetchDeliveryZones();
      if (selectedImadaId == null && deliveryZones.isNotEmpty) {
        selectedImadaId = deliveryZones.first.id;
      }
      products = await api.fetchProducts(categoryId: selectedCategoryId, query: searchQuery);
      await refreshDeliveryQuote();
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> selectCategory(int? catId) async {
    selectedCategoryId = catId;
    products = await api.fetchProducts(categoryId: selectedCategoryId, query: searchQuery);
    notifyListeners();
  }

  Future<void> setSearch(String q) async {
    searchQuery = q;
    products = await api.fetchProducts(categoryId: selectedCategoryId, query: searchQuery);
    notifyListeners();
  }

  void addToCart(ProductModel p) {
    final idx = cart.indexWhere((i) => i.product.id == p.id);
    if (idx >= 0) {
      if (cart[idx].quantity < p.stock) cart[idx].quantity++;
    } else if (p.stock > 0) {
      cart.add(CartItem(product: p));
    }
    notifyListeners();
  }

  void changeQty(int productId, int delta) {
    final idx = cart.indexWhere((i) => i.product.id == productId);
    if (idx < 0) return;
    cart[idx].quantity += delta;
    if (cart[idx].quantity <= 0) cart.removeAt(idx);
    notifyListeners();
  }

  double get cartSubtotal => cart.fold(0, (s, i) => s + i.product.effectivePrice * i.quantity);

  double get deliveryFee => quotedDeliveryFee;

  double get cartTotal => cartSubtotal + deliveryFee;

  Future<void> refreshDeliveryQuote({double? lat, double? lng}) async {
    if (cart.isEmpty) {
      quotedDeliveryFee = 0.0;
      notifyListeners();
      return;
    }
    try {
      final q = await api.fetchDeliveryQuote(
        imadaId: (settings?.enableMornagZones ?? true) ? selectedImadaId : null,
        subtotal: cartSubtotal,
        lat: lat,
        lng: lng,
      );
      quotedDeliveryFee = (q['delivery_fee'] as num?)?.toDouble() ?? 0.0;
      notifyListeners();
    } catch (_) {}
  }

  Future<void> setSelectedImada(int? imadaId) async {
    selectedImadaId = imadaId;
    await refreshDeliveryQuote();
  }

  Future<void> login(String email, String password) async {
    final res = await api.login(email, password);
    user = res.user;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('fm_token', res.token);
    notifyListeners();
  }

  Future<void> logout() async {
    user = null;
    api.token = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('fm_token');
    notifyListeners();
  }

  Future<OrderModel> checkout(String name, String phone, String address, {double? lat, double? lng}) async {
    final ord = await api.createOrder(
      name: name,
      phone: phone,
      address: address,
      imadaId: (settings?.enableMornagZones ?? true) ? selectedImadaId : null,
      customerLat: lat,
      customerLng: lng,
      items: cart.map((c) => {'product_id': c.product.id, 'quantity': c.quantity}).toList(),
    );
    cart.clear();
    await refreshStore();
    return ord;
  }
}
