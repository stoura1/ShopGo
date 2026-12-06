import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../models/models.dart';
import '../providers/app_state.dart';

class AdminDashboardScreen extends StatefulWidget {
  const AdminDashboardScreen({super.key});
  @override
  State<AdminDashboardScreen> createState() => _AdminDashboardScreenState();
}

class _AdminDashboardScreenState extends State<AdminDashboardScreen> with SingleTickerProviderStateMixin {
  late TabController _tabs;
  List<OrderModel> _orders = [];
  Map<String, dynamic>? _kpis;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 3, vsync: this);
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final api = context.read<AppState>().api;
      final res = await Future.wait([api.fetchAdminOrders(), api.fetchAdminAnalytics()]);
      _orders = res[0] as List<OrderModel>;
      _kpis = (res[1] as Map<String, dynamic>)['kpis'] as Map<String, dynamic>;
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    return Column(
      children: [
        if (_kpis != null)
          Padding(
            padding: const EdgeInsets.all(10),
            child: Row(
              children: [
                _kpiBox(state.tr('مبيعات اليوم', 'Ventes jour'), '${_kpis!['today_revenue']}'),
                const SizedBox(width: 8),
                _kpiBox(state.tr('قيد التنفيذ', 'En cours'), '${_kpis!['pending_orders']}'),
                const SizedBox(width: 8),
                _kpiBox(state.tr('نقص مخزون', 'Stock bas'), '${_kpis!['low_stock_count']}'),
              ],
            ),
          ),
        TabBar(
          controller: _tabs,
          tabs: [
            Tab(text: state.tr('الطلبات', 'Commandes')),
            Tab(text: state.tr('المنتجات', 'Produits')),
            Tab(text: state.tr('المتجر', 'Boutique')),
          ],
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : TabBarView(
                  controller: _tabs,
                  children: [
                    _ordersTab(state),
                    _productsTab(state),
                    _storeTab(state),
                  ],
                ),
        ),
      ],
    );
  }

  Widget _kpiBox(String label, String val) => Expanded(
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Column(
              children: [
                Text(label, style: const TextStyle(fontSize: 11, color: Colors.grey)),
                const SizedBox(height: 4),
                Text(val, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
              ],
            ),
          ),
        ),
      );

  Widget _ordersTab(AppState state) => RefreshIndicator(
        onRefresh: _load,
        child: ListView.builder(
          padding: const EdgeInsets.all(10),
          itemCount: _orders.length,
          itemBuilder: (_, i) {
            final o = _orders[i];
            return Card(
              child: ListTile(
                title: Text('${o.orderNumber} • ${o.customerName}'),
                subtitle: Text('${o.customerPhone} • ${o.total.toStringAsFixed(0)}'),
                trailing: DropdownButton<String>(
                  value: o.status,
                  items: const ['new', 'preparing', 'delivering', 'completed', 'cancelled']
                      .map((s) => DropdownMenuItem(value: s, child: Text(s)))
                      .toList(),
                  onChanged: (val) async {
                    if (val == null) return;
                    await state.api.updateOrderStatus(o.id, val);
                    await _load();
                  },
                ),
              ),
            );
          },
        ),
      );

  Widget _productsTab(AppState state) => ListView(
        padding: const EdgeInsets.all(10),
        children: [
          FilledButton.icon(
            onPressed: () => _openProductDialog(state, null),
            icon: const Icon(Icons.add),
            label: Text(state.tr('إضافة منتج', 'Ajouter produit')),
          ),
          const SizedBox(height: 8),
          ...state.products.map(
            (p) => Card(
              child: ListTile(
                title: Text(state.isAr ? p.nameAr : p.nameFr),
                subtitle: Text('${p.effectivePrice.toStringAsFixed(3)} • ${state.tr('المخزون', 'Stock')}: ${p.stock} • ${p.barcode}'),
                trailing: IconButton(
                  icon: const Icon(Icons.edit),
                  onPressed: () => _openProductDialog(state, p),
                ),
              ),
            ),
          ),
        ],
      );

  Future<void> _openProductDialog(AppState state, ProductModel? p) async {
    final nar = TextEditingController(text: p?.nameAr ?? '');
    final nfr = TextEditingController(text: p?.nameFr ?? '');
    final price = TextEditingController(text: p != null ? p.price.toStringAsFixed(3) : '');
    final disc = TextEditingController(text: p?.discountPrice != null ? p!.discountPrice!.toStringAsFixed(3) : '');
    final stock = TextEditingController(text: p?.stock.toString() ?? '25');
    final barcode = TextEditingController(text: p?.barcode ?? '');
    int catId = p?.categoryId ?? (state.categories.isNotEmpty ? state.categories.first.id : 1);

    await showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(p == null ? state.tr('إضافة منتج', 'Nouveau produit') : state.tr('تعديل منتج', 'Modifier')),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: nar, decoration: const InputDecoration(labelText: 'الاسم (AR)')),
              TextField(controller: nfr, decoration: const InputDecoration(labelText: 'Nom (FR)')),
              TextField(controller: price, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'السعر (0.000) / Prix')),
              TextField(controller: disc, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'سعر العرض (0.000) / Promo')),
              TextField(controller: stock, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'المخزون / Stock')),
              TextField(controller: barcode, decoration: const InputDecoration(labelText: 'الرمز الشريطي / QR CODE')),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: Text(state.tr('إلغاء', 'Annuler'))),
          FilledButton(
            onPressed: () async {
              await state.api.upsertProduct(
                productId: p?.id,
                categoryId: catId,
                nameAr: nar.text,
                nameFr: nfr.text,
                price: double.tryParse(price.text) ?? 1.000,
                discountPrice: disc.text.trim().isEmpty ? null : double.tryParse(disc.text),
                stock: int.tryParse(stock.text) ?? 0,
                barcode: barcode.text.trim(),
              );
              await state.refreshStore();
              if (ctx.mounted) Navigator.pop(ctx);
            },
            child: Text(state.tr('حفظ', 'Enregistrer')),
          ),
        ],
      ),
    );
  }

  Widget _storeTab(AppState state) {
    final s = state.settings;
    if (s == null) return const SizedBox();
    final lemoji = TextEditingController(text: s.logoEmoji);
    final lurl = TextEditingController(text: s.logoUrl);
    final nar = TextEditingController(text: s.storeNameAr);
    final nfr = TextEditingController(text: s.storeNameFr);
    final tar = TextEditingController(text: s.taglineAr);
    final tfr = TextEditingController(text: s.taglineFr);
    final aar = TextEditingController(text: s.announcementAr);
    final afr = TextEditingController(text: s.announcementFr);
    final htar = TextEditingController(text: s.heroTitleAr);
    final atcar = TextEditingController(text: s.addToCartLabelAr);
    final dfee = TextEditingController(text: s.deliveryFee.toStringAsFixed(3));
    final kmRate = TextEditingController(text: s.deliveryPerKmRate.toStringAsFixed(3));
    bool enableZones = s.enableMornagZones;
    bool enableGps = s.enableGpsLocation;
    bool enableDist = s.enableDistancePricing;
    bool enablePhone = s.enablePhoneConfirmation;
    bool isOpen = s.isOpen;

    return StatefulBuilder(
      builder: (ctx, setInner) => ListView(
        padding: const EdgeInsets.all(14),
        children: [
          TextField(controller: lemoji, decoration: const InputDecoration(labelText: 'أيقونة الشعار (Emoji)', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: lurl, decoration: const InputDecoration(labelText: 'رابط صورة الشعار (اختياري)', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: nar, decoration: const InputDecoration(labelText: 'اسم المتجر (AR)', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: nfr, decoration: const InputDecoration(labelText: 'Nom boutique (FR)', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: tar, decoration: const InputDecoration(labelText: 'الشعار اللفظي (AR)', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: tfr, decoration: const InputDecoration(labelText: 'Slogan (FR)', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: aar, decoration: const InputDecoration(labelText: 'شريط الإعلان (AR)', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: afr, decoration: const InputDecoration(labelText: 'Bandeau (FR)', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: htar, decoration: const InputDecoration(labelText: 'العنوان الترحيبي (AR)', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: atcar, decoration: const InputDecoration(labelText: 'نص زر السلة (AR)', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: dfee, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'رسوم التوصيل القارة / Livraison', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: kmRate, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'سعر الكيلومتر (0.600)', border: OutlineInputBorder())),
          SwitchListTile(title: Text(state.tr('توصيل عمادات مرناق (14)', 'Secteurs Mornag (14)')), value: enableZones, onChanged: (v) => setInner(() => enableZones = v)),
          SwitchListTile(title: Text(state.tr('جهاز تحديد الموقع GPS', 'Localisation GPS')), value: enableGps, onChanged: (v) => setInner(() => enableGps = v)),
          SwitchListTile(title: Text(state.tr('احتساب المسافة × سعر الكم', 'Tarif par distance')), value: enableDist, onChanged: (v) => setInner(() => enableDist = v)),
          SwitchListTile(title: Text(state.tr('تأكيد الطلبية عبر الهاتف', 'Confirmation téléphone')), value: enablePhone, onChanged: (v) => setInner(() => enablePhone = v)),
          SwitchListTile(
            title: Text(state.tr('المتجر مفتوح', 'Boutique ouverte')),
            value: isOpen,
            onChanged: (v) => setInner(() => isOpen = v),
          ),
          FilledButton(
            onPressed: () async {
              await state.api.updateStoreSettings(
                storeNameAr: nar.text,
                storeNameFr: nfr.text,
                taglineAr: tar.text,
                taglineFr: tfr.text,
                logoEmoji: lemoji.text,
                logoUrl: lurl.text,
                announcementAr: aar.text,
                announcementFr: afr.text,
                heroTitleAr: htar.text,
                addToCartLabelAr: atcar.text,
                deliveryFee: double.tryParse(dfee.text) ?? 3.000,
                deliveryPerKmRate: double.tryParse(kmRate.text) ?? 0.600,
                enableMornagZones: enableZones,
                enableGpsLocation: enableGps,
                enableDistancePricing: enableDist,
                enablePhoneConfirmation: enablePhone,
                isOpen: isOpen,
              );
              await state.refreshStore();
              if (mounted) {
                ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(state.tr('تم التحديث', 'Mis à jour'))));
              }
            },
            child: Text(state.tr('حفظ الشعارات والكتابة والإعدادات', 'Enregistrer')),
          ),
        ],
      ),
    );
  }
}
