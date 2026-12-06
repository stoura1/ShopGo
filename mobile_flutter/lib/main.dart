import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'providers/app_state.dart';
import 'screens/admin_screen.dart';
import 'screens/store_screen.dart';

void main() {
  runApp(
    ChangeNotifierProvider(
      create: (_) => AppState()..init(),
      child: const FreshMarketApp(),
    ),
  );
}

class FreshMarketApp extends StatelessWidget {
  const FreshMarketApp({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'FreshMarket',
      theme: ThemeData(colorSchemeSeed: Colors.green, useMaterial3: true),
      builder: (context, child) => Directionality(
        textDirection: state.isAr ? TextDirection.rtl : TextDirection.ltr,
        child: child ?? const SizedBox(),
      ),
      home: const MainShell(),
    );
  }
}

class MainShell extends StatefulWidget {
  const MainShell({super.key});
  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final isAdmin = state.user?.isAdmin ?? false;
    final pages = [
      const StoreHomeView(),
      const CartView(),
      if (isAdmin) const AdminDashboardScreen(),
      const AccountView(),
    ];
    final safeIdx = _index >= pages.length ? 0 : _index;

    return Scaffold(
      appBar: AppBar(
        title: Text('${state.settings?.logoEmoji ?? '🛒'} ${state.isAr ? (state.settings?.storeNameAr ?? 'سوق الطازج') : (state.settings?.storeNameFr ?? 'FreshMarket')}'),
        actions: [
          TextButton(onPressed: state.toggleLang, child: Text(state.isAr ? 'FR' : 'عربي')),
        ],
      ),
      body: pages[safeIdx],
      bottomNavigationBar: NavigationBar(
        selectedIndex: safeIdx,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: [
          NavigationDestination(icon: const Icon(Icons.storefront), label: state.tr('المتجر', 'Boutique')),
          NavigationDestination(
            icon: Badge(label: Text('${state.cart.fold(0, (s, i) => s + i.quantity)}'), child: const Icon(Icons.shopping_cart)),
            label: state.tr('السلة', 'Panier'),
          ),
          if (isAdmin) NavigationDestination(icon: const Icon(Icons.admin_panel_settings), label: state.tr('الإدارة', 'Admin')),
          NavigationDestination(icon: const Icon(Icons.person), label: state.tr('حسابي', 'Compte')),
        ],
      ),
    );
  }
}

class AccountView extends StatefulWidget {
  const AccountView({super.key});
  @override
  State<AccountView> createState() => _AccountViewState();
}

class _AccountViewState extends State<AccountView> {
  final _email = TextEditingController();
  final _pass = TextEditingController();
  final _urlCtrl = TextEditingController();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _urlCtrl.text = context.read<AppState>().api.baseUrl;
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(state.tr('رابط الخادم (API URL)', 'URL du serveur API'), style: const TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                TextField(controller: _urlCtrl, decoration: const InputDecoration(border: OutlineInputBorder(), hintText: 'http://192.168.1.X:8080')),
                const SizedBox(height: 8),
                OutlinedButton(
                  onPressed: () => state.setServerUrl(_urlCtrl.text),
                  child: Text(state.tr('حفظ واتصال', 'Connecter')),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        if (state.user != null)
          Card(
            child: ListTile(
              title: Text(state.user!.name),
              subtitle: Text('${state.user!.email} (${state.user!.role})'),
              trailing: FilledButton(onPressed: state.logout, child: Text(state.tr('خروج', 'Déconnexion'))),
            ),
          )
        else
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(state.tr('تسجيل الدخول', 'Connexion'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
                  const SizedBox(height: 10),
                  TextField(controller: _email, decoration: InputDecoration(labelText: state.tr('البريد', 'Email'), border: const OutlineInputBorder())),
                  const SizedBox(height: 8),
                  TextField(controller: _pass, obscureText: true, decoration: InputDecoration(labelText: state.tr('كلمة المرور', 'Mot de passe'), border: const OutlineInputBorder())),
                  const SizedBox(height: 10),
                  FilledButton(
                    onPressed: () async {
                      try {
                        await state.login(_email.text.trim(), _pass.text);
                      } catch (e) {
                        if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
                      }
                    },
                    child: Text(state.tr('دخول', 'Se connecter')),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    children: [
                      ActionChip(label: const Text('Demo Admin'), onPressed: () => state.login('admin@freshmarket.com', 'admin123')),
                      ActionChip(label: const Text('Demo Client'), onPressed: () => state.login('user@freshmarket.com', 'user123')),
                    ],
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}
