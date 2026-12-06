import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../models/models.dart';
import '../providers/app_state.dart';

class StoreHomeView extends StatefulWidget {
  const StoreHomeView({super.key});
  @override
  State<StoreHomeView> createState() => _StoreHomeViewState();
}

class _StoreHomeViewState extends State<StoreHomeView> {
  Timer? _bgTimer;
  int _bgIdx = 0;

  @override
  void dispose() {
    _bgTimer?.cancel();
    super.dispose();
  }

  void _syncTimer(StoreSettings? s) {
    _bgTimer?.cancel();
    if (s != null && s.bgMode == 'slideshow' && s.bgImages.length > 1) {
      _bgTimer = Timer.periodic(Duration(seconds: s.bgSlideshowSeconds.clamp(2, 60)), (_) {
        if (mounted) setState(() => _bgIdx = (_bgIdx + 1) % s.bgImages.length);
      });
    }
  }

  Color _parseHexColor(String hex) {
    final clean = hex.replaceAll('#', '');
    if (clean.length == 6) {
      return Color(int.parse('FF$clean', radix: 16));
    }
    return const Color(0xFFF8FAFC);
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final s = state.settings;
    _syncTimer(s);
    final cur = state.isAr ? (s?.currencyAr ?? 'د.ت') : (s?.currencyFr ?? 'DT');

    String? activeBgImg;
    if (s != null && s.bgMode == 'image' && s.bgImageUrl.isNotEmpty) {
      activeBgImg = state.api.resolveImageUrl(s.bgImageUrl);
    } else if (s != null && s.bgMode == 'slideshow' && s.bgImages.isNotEmpty) {
      activeBgImg = state.api.resolveImageUrl(s.bgImages[_bgIdx % s.bgImages.length]);
    }

    return Stack(
      children: [
        Positioned.fill(
          child: Container(
            color: _parseHexColor(s?.bgColor ?? '#f8fafc'),
            child: activeBgImg != null
                ? Stack(
                    fit: StackFit.expand,
                    children: [
                      AnimatedSwitcher(
                        duration: const Duration(milliseconds: 900),
                        child: Image.network(
                          activeBgImg,
                          key: ValueKey(activeBgImg),
                          fit: BoxFit.cover,
                          width: double.infinity,
                          height: double.infinity,
                          errorBuilder: (_, __, ___) => const SizedBox(),
                        ),
                      ),
                      Container(color: Colors.white.withOpacity((s?.bgOverlayOpacity ?? 0.78).clamp(0.0, 0.95))),
                    ],
                  )
                : null,
          ),
        ),
        RefreshIndicator(
          onRefresh: state.refreshStore,
          child: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          if (state.settings != null && (state.isAr ? state.settings!.announcementAr : state.settings!.announcementFr).isNotEmpty)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              margin: const EdgeInsets.only(bottom: 10),
              decoration: BoxDecoration(color: Colors.green.shade700, borderRadius: BorderRadius.circular(12)),
              child: Text(
                state.isAr ? state.settings!.announcementAr : state.settings!.announcementFr,
                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 13),
                textAlign: TextAlign.center,
              ),
            ),
          if (state.settings != null && (state.isAr ? state.settings!.heroTitleAr : state.settings!.heroTitleFr).isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                state.isAr ? state.settings!.heroTitleAr : state.settings!.heroTitleFr,
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
              ),
            ),
          TextField(
            onChanged: state.setSearch,
            decoration: InputDecoration(
              hintText: (state.isAr ? state.settings?.searchPlaceholderAr : state.settings?.searchPlaceholderFr)?.isNotEmpty == true
                  ? (state.isAr ? state.settings!.searchPlaceholderAr : state.settings!.searchPlaceholderFr)
                  : state.tr('ابحث عن خضار، فواكه، ألبان...', 'Rechercher un produit...'),
              prefixIcon: const Icon(Icons.search),
              filled: true,
              fillColor: Colors.white,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(30), borderSide: BorderSide.none),
            ),
          ),
          const SizedBox(height: 12),
          SizedBox(
            height: 42,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  child: ChoiceChip(
                    label: Text(state.tr('الكل', 'Tout')),
                    selected: state.selectedCategoryId == null,
                    onSelected: (_) => state.selectCategory(null),
                  ),
                ),
                ...state.categories.map(
                  (c) => Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: ChoiceChip(
                      label: Text('${c.icon} ${state.isAr ? c.nameAr : c.nameFr}'),
                      selected: state.selectedCategoryId == c.id,
                      onSelected: (_) => state.selectCategory(c.id),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          if (state.loading)
            const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator()))
          else
            GridView.builder(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              itemCount: state.products.length,
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                childAspectRatio: 0.72,
                crossAxisSpacing: 10,
                mainAxisSpacing: 10,
              ),
              itemBuilder: (_, idx) => _ProductTile(product: state.products[idx], currency: cur),
            ),
        ],
      ),
    ),
      ],
    );
  }
}

class _ProductTile extends StatelessWidget {
  final ProductModel product;
  final String currency;
  const _ProductTile({required this.product, required this.currency});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final inCart = state.cart.where((c) => c.product.id == product.id).firstOrNull;
    final imgUrl = state.api.resolveImageUrl(product.imageUrl);

    return Card(
      elevation: 1,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(
            child: imgUrl.isNotEmpty
                ? Image.network(imgUrl, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const Icon(Icons.shopping_bag, size: 48))
                : const Icon(Icons.shopping_bag, size: 48),
          ),
          Padding(
            padding: const EdgeInsets.all(8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(state.isAr ? product.nameAr : product.nameFr, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.bold)),
                Text(
                  product.barcode.isNotEmpty ? product.barcode : (state.isAr ? product.unitAr : product.unitFr),
                  style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                ),
                const SizedBox(height: 4),
                Text('${product.effectivePrice.toStringAsFixed(3)} $currency', style: TextStyle(color: Colors.green.shade800, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                if (product.stock <= 0)
                  SizedBox(width: double.infinity, child: OutlinedButton(onPressed: null, child: Text(state.tr('نفدت', 'Rupture'))))
                else if (inCart != null)
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      IconButton.filled(onPressed: () => state.changeQty(product.id, -1), icon: const Icon(Icons.remove, size: 16)),
                      Text('${inCart.quantity}', style: const TextStyle(fontWeight: FontWeight.bold)),
                      IconButton.filled(onPressed: () => state.changeQty(product.id, 1), icon: const Icon(Icons.add, size: 16)),
                    ],
                  )
                else
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: () => state.addToCart(product),
                      child: Text(
                        (state.isAr ? state.settings?.addToCartLabelAr : state.settings?.addToCartLabelFr)?.isNotEmpty == true
                            ? (state.isAr ? state.settings!.addToCartLabelAr : state.settings!.addToCartLabelFr)
                            : state.tr('أضف للسلة', 'Ajouter'),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class CartView extends StatefulWidget {
  const CartView({super.key});
  @override
  State<CartView> createState() => _CartViewState();
}

class _CartViewState extends State<CartView> {
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _addrCtrl = TextEditingController();
  bool _submitting = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final u = context.read<AppState>().user;
    if (u != null && _nameCtrl.text.isEmpty) {
      _nameCtrl.text = u.name;
      _phoneCtrl.text = u.phone;
      _addrCtrl.text = u.address;
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final cur = state.isAr ? (state.settings?.currencyAr ?? 'د.ج') : (state.settings?.currencyFr ?? 'DA');

    if (state.cart.isEmpty) {
      return Center(child: Text(state.tr('السلة فارغة', 'Votre panier est vide')));
    }

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        ...state.cart.map(
          (item) => Card(
            child: ListTile(
              title: Text(state.isAr ? item.product.nameAr : item.product.nameFr),
              subtitle: Text('${item.product.effectivePrice.toStringAsFixed(3)} $cur'),
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(onPressed: () => state.changeQty(item.product.id, -1), icon: const Icon(Icons.remove_circle_outline)),
                  Text('${item.quantity}', style: const TextStyle(fontWeight: FontWeight.bold)),
                  IconButton(onPressed: () => state.changeQty(item.product.id, 1), icon: const Icon(Icons.add_circle_outline)),
                ],
              ),
            ),
          ),
        ),
        const Divider(height: 24),
        if (state.settings?.enableMornagZones ?? true) ...[
          Text(state.tr('العمادة — معتمدية مرناق (السعر قار)', 'Secteur — Délégation de Mornag (Tarif fixe)'), style: const TextStyle(fontWeight: FontWeight.bold)),
          const SizedBox(height: 6),
          DropdownButtonFormField<int>(
            value: state.selectedImadaId,
            decoration: const InputDecoration(border: OutlineInputBorder()),
            items: state.deliveryZones
                .map((z) => DropdownMenuItem(value: z.id, child: Text(state.isAr ? z.nameAr : z.nameFr)))
                .toList(),
            onChanged: (v) => state.setSelectedImada(v),
          ),
          const SizedBox(height: 10),
        ],
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(state.tr('رسوم التوصيل (قار)', 'Livraison (Fixe)')),
            Text('${state.deliveryFee.toStringAsFixed(3)} $cur', style: const TextStyle(fontWeight: FontWeight.bold)),
          ],
        ),
        const SizedBox(height: 4),
        Text('${state.tr('الإجمالي', 'Total')}: ${state.cartTotal.toStringAsFixed(3)} $cur', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
        if (state.settings?.enablePhoneConfirmation ?? true)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              state.tr('📞 سيتم تأكيد الطلبية عبر الهاتف بعد الإرسال', '📞 Confirmation par téléphone après commande'),
              style: TextStyle(color: Colors.amber.shade900, fontWeight: FontWeight.w600, fontSize: 12),
            ),
          ),
        const SizedBox(height: 12),
        TextField(controller: _nameCtrl, decoration: InputDecoration(labelText: state.tr('الاسم الكامل', 'Nom complet'), border: const OutlineInputBorder())),
        const SizedBox(height: 8),
        TextField(controller: _phoneCtrl, decoration: InputDecoration(labelText: state.tr('رقم الهاتف', 'Téléphone'), border: const OutlineInputBorder())),
        const SizedBox(height: 8),
        TextField(controller: _addrCtrl, decoration: InputDecoration(labelText: state.tr('عنوان التوصيل', 'Adresse'), border: const OutlineInputBorder())),
        const SizedBox(height: 14),
        FilledButton(
          onPressed: _submitting
              ? null
              : () async {
                  setState(() => _submitting = true);
                  try {
                    final ord = await state.checkout(_nameCtrl.text, _phoneCtrl.text, _addrCtrl.text);
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('${state.tr('تم الطلب بنجاح', 'Commande envoyée')} ${ord.orderNumber}')));
                    }
                  } catch (e) {
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
                    }
                  } finally {
                    if (mounted) setState(() => _submitting = false);
                  }
                },
          child: Text(_submitting ? '...' : state.tr('تأكيد الطلب', 'Confirmer la commande')),
        ),
      ],
    );
  }
}
