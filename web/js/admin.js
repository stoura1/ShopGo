const AdminApp = {
  tab: "overview",
  settings: null,
  analytics: null,
  orders: [],
  products: [],
  categories: [],
  banners: [],
  ads: [],
  musicTracks: [],
  customers: [],
  deliveryZones: [],
  orderStatusFilter: "all",
  prodSearch: "",
  prodPage: 1,
  prodPerPage: 40,
  prodTotal: 0,
  prodTotalPages: 1,

  async init() {
    this.translateStatic();
    const user = AppCommon.getUser();
    if (!user || user.role !== "admin" || !AppCommon.getToken()) {
      document.getElementById("admin-login-screen").style.display = "flex";
      document.getElementById("admin-shell").style.display = "none";
      return;
    }
    try {
      const me = await AppCommon.api("/api/auth/me");
      if (me.user.role !== "admin") throw new Error("Not admin");
      AppCommon.setAuth(AppCommon.getToken(), me.user);
      document.getElementById("adm-user-name").textContent = me.user.name;
      document.getElementById("admin-login-screen").style.display = "none";
      document.getElementById("admin-shell").style.display = "grid";
      await this.loadAll();
      this.renderTab();
    } catch {
      AppCommon.setAuth("", null);
      document.getElementById("admin-login-screen").style.display = "flex";
      document.getElementById("admin-shell").style.display = "none";
    }
  },

  translateStatic() {
    document.querySelectorAll("[data-t]").forEach((el) => {
      el.textContent = AppCommon.t(el.getAttribute("data-t"));
    });
  },

  async demoLogin() {
    await this.doLogin("admin@freshmarket.com", "admin123");
  },

  async login(e) {
    e.preventDefault();
    await this.doLogin(
      document.getElementById("adm-email").value,
      document.getElementById("adm-pass").value
    );
  },

  async doLogin(email, password) {
    try {
      const res = await AppCommon.api("/api/auth/login", { method: "POST", body: { email, password } });
      if (res.user.role !== "admin") throw new Error("هذا الحساب ليس حساب إدارة");
      AppCommon.setAuth(res.token, res.user);
      await this.init();
    } catch (err) {
      AppCommon.toast(err.message, "error");
    }
  },

  logout() {
    AppCommon.setAuth("", null);
    this.init();
  },

  toggleLang() {
    AppCommon.setLang(AppCommon.getLang() === "ar" ? "fr" : "ar");
    this.translateStatic();
    this.renderTab();
  },

  async loadAll() {
    const [setRes, anaRes, ordRes, prodRes, catRes, banRes, adsRes, musicRes, custRes, dzRes] = await Promise.all([
      AppCommon.api("/api/store/settings"),
      AppCommon.api("/api/admin/analytics"),
      AppCommon.api("/api/admin/orders"),
      AppCommon.api(`/api/products?include_inactive=true&page=${this.prodPage}&per_page=${this.prodPerPage}${this.prodSearch ? "&q=" + encodeURIComponent(this.prodSearch) : ""}`),
      AppCommon.api("/api/categories?include_inactive=true"),
      AppCommon.api("/api/banners?include_inactive=true"),
      AppCommon.api("/api/ads?include_inactive=true"),
      AppCommon.api("/api/music?include_inactive=true"),
      AppCommon.api("/api/admin/customers"),
      AppCommon.api("/api/delivery/zones?include_inactive=true"),
    ]);
    this.settings = setRes.settings;
    this.analytics = anaRes;
    this.orders = ordRes.orders;
    this.products = prodRes.products;
    this.prodTotal = prodRes.total ?? prodRes.products.length;
    this.prodTotalPages = prodRes.total_pages ?? 1;
    this.categories = catRes.categories;
    this.banners = banRes.banners;
    this.ads = adsRes.ads || [];
    this.musicTracks = musicRes.tracks || [];
    this.customers = custRes.customers;
    this.deliveryZones = dzRes.zones;
    AppCommon.applyTheme(this.settings);
    const brandTitleEl = document.getElementById("adm-brand-title");
    if (brandTitleEl && this.settings) {
      brandTitleEl.textContent = `${this.settings.logo_emoji || "🛒"} ${AppCommon.pick(this.settings, "store_name")}`;
    }
  },

  switchTab(tab) {
    this.tab = tab;
    document.querySelectorAll(".admin-nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    this.renderTab();
  },

  viewOverview() {
    const k = this.analytics.kpis;
    const maxRev = Math.max(...this.analytics.daily_sales.map((d) => d.revenue), 1);
    return `
      <div class="section-head" style="margin-top:0;">
        <h2 style="margin:0;">📊 ${AppCommon.t("dashboard")}</h2>
        <div style="display:flex;gap:8px;">
          <a class="btn btn-sm btn-soft" href="/api/admin/orders/export">📥 ${AppCommon.t("exportCsv")}</a>
          <button class="btn btn-sm" onclick="AdminApp.loadAll().then(()=>AdminApp.renderTab())">🔄 تحديث</button>
        </div>
      </div>
      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-label">${AppCommon.t("todayRevenue")}</div><div class="kpi-value" style="color:var(--primary-dark);">${AppCommon.formatPrice(k.today_revenue, this.settings)}</div></div>
        <div class="kpi-card"><div class="kpi-label">${AppCommon.t("totalRevenue")}</div><div class="kpi-value">${AppCommon.formatPrice(k.total_revenue, this.settings)}</div></div>
        <div class="kpi-card"><div class="kpi-label">${AppCommon.t("pendingOrders")}</div><div class="kpi-value" style="color:var(--warning);font-size:2.35rem;font-weight:900;line-height:1.1;">${k.pending_orders} / ${k.total_orders}</div></div>
        <div class="kpi-card"><div class="kpi-label">${AppCommon.t("totalCustomers")}</div><div class="kpi-value">${k.customer_count}</div></div>
        <div class="kpi-card"><div class="kpi-label">${AppCommon.t("lowStockAlerts")}</div><div class="kpi-value" style="color:var(--danger);">${k.low_stock_count}</div></div>
      </div>

      <div class="form-grid" style="align-items:start;">
        <div class="kpi-card">
          <h4 style="margin-top:0;">📈 المبيعات اليومية (آخر 7 أيام)</h4>
          ${
            this.analytics.daily_sales.length
              ? this.analytics.daily_sales
                  .map(
                    (d) => `
                  <div style="margin-bottom:10px;">
                    <div style="display:flex;justify-content:space-between;font-size:0.84rem;">
                      <span>${d.day} (${d.orders_count})</span>
                      <strong>${AppCommon.formatPrice(d.revenue, this.settings)}</strong>
                    </div>
                    <div style="height:8px;background:#e2e8f0;border-radius:999px;overflow:hidden;margin-top:4px;">
                      <div style="height:100%;width:${Math.max(6, (d.revenue / maxRev) * 100)}%;background:var(--primary);"></div>
                    </div>
                  </div>`
                  )
                  .join("")
              : `<p style="color:var(--muted);">لا توجد مبيعات مسجلة بعد</p>`
          }
        </div>

        <div class="kpi-card">
          <h4 style="margin-top:0;">🏆 الأكثر مبيعاً & تنبيهات المخزون</h4>
          ${this.analytics.top_products
            .map(
              (tp) => `
            <div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border);font-size:0.86rem;">
              <span>${AppCommon.getLang() === "ar" ? tp.product_name_ar : tp.product_name_fr} (${tp.total_qty})</span>
              <strong>${AppCommon.formatPrice(tp.total_sales, this.settings)}</strong>
            </div>`
            )
            .join("")}
          <h5 style="margin:14px 0 8px;color:var(--danger);">⚠️ مخزون منخفض (≤ 10)</h5>
          ${
            this.analytics.low_stock_items.length
              ? this.analytics.low_stock_items
                  .map(
                    (ls) => `<div style="display:flex;justify-content:space-between;font-size:0.84rem;padding:4px 0;">
                      <span>${AppCommon.pick(ls, "name")}</span>
                      <strong style="color:var(--danger);">${ls.stock}</strong>
                    </div>`
                  )
                  .join("")
              : `<div style="font-size:0.84rem;color:var(--primary-dark);">المخزون جيد ✅</div>`
          }
        </div>
      </div>
    `;
  },

  viewOrders() {
    const filtered =
      this.orderStatusFilter === "all"
        ? this.orders
        : this.orders.filter((o) => o.status === this.orderStatusFilter);
    const statuses = ["all", "new", "preparing", "delivering", "completed", "cancelled"];
    return `
      <div class="section-head" style="margin-top:0;">
        <h2 style="margin:0;display:flex;align-items:center;gap:10px;">
          <span>📦 ${AppCommon.t("orders")}</span>
          <span style="display:inline-flex;align-items:center;justify-content:center;padding:4px 16px;border-radius:999px;background:var(--primary-soft);color:var(--primary-dark);font-size:1.55rem;font-weight:900;line-height:1.2;">${filtered.length}</span>
        </h2>
        <a class="btn btn-sm btn-soft" href="/api/admin/orders/export">📥 ${AppCommon.t("exportCsv")}</a>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
        ${statuses
          .map(
            (st) => `<button class="btn btn-sm ${this.orderStatusFilter === st ? "btn-primary" : ""}" onclick="AdminApp.orderStatusFilter='${st}';AdminApp.renderTab();">
              ${st === "all" ? AppCommon.t("all") : AppCommon.t("status_" + st)}
            </button>`
          )
          .join("")}
      </div>
      <div class="data-table-wrap">
        <table>
          <thead><tr><th>#</th><th>العميل</th><th>العنوان / العمادة / GPS</th><th>المنتجات</th><th>الإجمالي والتوصيل</th><th>تأكيد هاتفي</th><th>الحالة</th></tr></thead>
          <tbody>
            ${filtered
              .map(
                (o) => `
              <tr>
                <td><strong style="font-size:1.15rem;font-weight:900;color:var(--primary-dark);">${o.order_number}</strong><br/><small style="color:var(--muted);">${o.created_at}</small></td>
                <td><strong>${o.customer_name}</strong><br/><a href="tel:${o.customer_phone}" style="color:var(--primary-dark);font-weight:700;">📞 ${o.customer_phone}</a></td>
                <td>
                  ${o.imada_name_ar ? `<span style="background:#dcfce7;color:#15803d;padding:2px 8px;border-radius:999px;font-size:0.75rem;font-weight:700;">📍 ${o.imada_name_ar}</span><br/>` : ""}
                  <small style="color:var(--muted);">${o.customer_address}</small>
                  ${o.distance_km ? `<br/><small style="color:#0369a1;">المسافة: ${o.distance_km} كم</small>` : ""}
                  ${o.customer_lat && o.customer_lng ? `<br/><a target="_blank" href="https://maps.google.com/?q=${o.customer_lat},${o.customer_lng}" style="font-size:0.76rem;color:#2563eb;font-weight:700;">🗺️ فتح GPS على الخريطة</a>` : ""}
                </td>
                <td>${o.items.map((it) => `${AppCommon.getLang() === "ar" ? it.product_name_ar : it.product_name_fr} × ${it.quantity}`).join("<br/>")}</td>
                <td>
                  <strong>${AppCommon.formatPrice(o.total, this.settings)}</strong><br/>
                  <small style="color:var(--muted);">التوصيل: ${AppCommon.formatPrice(o.delivery_fee, this.settings)}</small>
                </td>
                <td>
                  <button class="btn btn-sm ${o.phone_confirmed ? "btn-soft" : ""}" onclick="AdminApp.togglePhoneConfirm(${o.id})">
                    ${o.phone_confirmed ? "✅ مؤكد هاتفياً" : "📞 تأكيد عبر الهاتف"}
                  </button>
                </td>
                <td>
                  <select onchange="AdminApp.updateOrderStatus(${o.id}, this.value)" style="padding:6px 10px;border-radius:10px;border:1px solid var(--border);font-weight:700;">
                    ${["new", "preparing", "delivering", "completed", "cancelled"]
                      .map((st) => `<option value="${st}" ${o.status === st ? "selected" : ""}>${AppCommon.t("status_" + st)}</option>`)
                      .join("")}
                  </select>
                </td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  },

  async togglePhoneConfirm(orderId) {
    await AppCommon.api(`/api/admin/orders/${orderId}/phone-confirm`, { method: "PATCH" });
    AppCommon.toast("تم تحديث حالة التأكيد الهاتفي");
    await this.loadAll();
    this.renderTab();
  },

  viewDelivery() {
    const s = this.settings;
    return `
      <div class="section-head" style="margin-top:0;">
        <h2 style="margin:0;">🚚 إدارة التوصيل — معتمدية مرناق (14 عمادة)</h2>
      </div>

      <div class="kpi-card" style="margin-bottom:18px;">
        <h4 style="margin-top:0;color:var(--primary-dark);">⚙️ تفعيل وإلغاء خصائص التوصيل (للإدارة فقط — السعر لدى المستخدم قار)</h4>
        <form onsubmit="AdminApp.saveDeliveryConfig(event)">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;margin-bottom:14px;">
            <label style="display:flex;align-items:center;gap:8px;padding:10px;border:1px solid var(--border);border-radius:10px;cursor:pointer;">
              <input id="dc-zones" type="checkbox" ${s.enable_mornag_zones ? "checked" : ""} />
              <span><strong>تفعيل التوصيل حسب عمادات مرناق (14)</strong></span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;padding:10px;border:1px solid var(--border);border-radius:10px;cursor:pointer;">
              <input id="dc-gps" type="checkbox" ${s.enable_gps_location ? "checked" : ""} />
              <span><strong>تفعيل جهاز تحديد الموقع (GPS) عند الطلب</strong></span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;padding:10px;border:1px solid var(--border);border-radius:10px;cursor:pointer;">
              <input id="dc-dist" type="checkbox" ${s.enable_distance_pricing ? "checked" : ""} />
              <span><strong>تفعيل احتساب المسافة × سعر الكم</strong></span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;padding:10px;border:1px solid var(--border);border-radius:10px;cursor:pointer;">
              <input id="dc-phone" type="checkbox" ${s.enable_phone_confirmation ? "checked" : ""} />
              <span><strong>تفعيل تأكيد الطلبية عبر الهاتف بعد الطلب</strong></span>
            </label>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>سعر الكم الافتراضي (د.ت/كم)</label><input id="dc-kmrate" type="number" step="0.001" value="${Number(s.delivery_per_km_rate ?? 0.6).toFixed(3)}" required /></div>
            <div class="form-group"><label>السعر القار العام (عند تعطيل العمادات)</label><input id="dc-dfee" type="number" step="0.001" value="${Number(s.delivery_fee).toFixed(3)}" required /></div>
            <div class="form-group"><label>حد التوصيل المجاني (0 = معطل)</label><input id="dc-fthr" type="number" step="0.001" value="${Number(s.free_delivery_threshold).toFixed(3)}" required /></div>
            <div class="form-group"><label>خط العرض للمتجر (مرناق Lat)</label><input id="dc-lat" type="number" step="0.0001" value="${s.store_lat ?? 36.6794}" required /></div>
            <div class="form-group"><label>خط الطول للمتجر (مرناق Lng)</label><input id="dc-lng" type="number" step="0.0001" value="${s.store_lng ?? 10.2917}" required /></div>
          </div>
          <button class="btn btn-primary" type="submit">💾 حفظ إعدادات التوصيل</button>
        </form>
      </div>

      <div class="data-table-wrap">
        <table>
          <thead><tr><th>#</th><th>العمادة (عربي / FR)</th><th>طريقة التسعير</th><th>السعر القار (د.ت)</th><th>سعر الكم (د.ت/كم)</th><th>المسافة الافتراضية (كم)</th><th>الحالة</th><th>حفظ</th></tr></thead>
          <tbody>
            ${this.deliveryZones
              .map(
                (z, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td><strong>${z.name_ar}</strong><br/><small style="color:var(--muted);">${z.name_fr}</small></td>
                <td>
                  <select id="dz-mode-${z.id}" style="padding:6px;border-radius:8px;border:1px solid var(--border);font-weight:700;">
                    <option value="fixed" ${z.pricing_mode === "fixed" ? "selected" : ""}>سعر قار</option>
                    <option value="distance" ${z.pricing_mode === "distance" ? "selected" : ""}>المسافة × سعر الكم</option>
                  </select>
                </td>
                <td><input id="dz-fee-${z.id}" type="number" step="0.001" value="${Number(z.fixed_fee).toFixed(3)}" style="width:92px;padding:5px;border:1px solid var(--border);border-radius:8px;" /></td>
                <td><input id="dz-rate-${z.id}" type="number" step="0.001" value="${Number(z.per_km_rate).toFixed(3)}" style="width:92px;padding:5px;border:1px solid var(--border);border-radius:8px;" /></td>
                <td><input id="dz-dist-${z.id}" type="number" step="0.1" value="${z.default_distance_km}" style="width:80px;padding:5px;border:1px solid var(--border);border-radius:8px;" /></td>
                <td><input id="dz-act-${z.id}" type="checkbox" ${z.is_active ? "checked" : ""} /></td>
                <td><button class="btn btn-sm btn-primary" onclick="AdminApp.saveZone(${z.id})">حفظ</button></td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  },

  async saveDeliveryConfig(e) {
    e.preventDefault();
    await AppCommon.api("/api/admin/store/settings", {
      method: "PUT",
      body: {
        enable_mornag_zones: document.getElementById("dc-zones").checked ? 1 : 0,
        enable_gps_location: document.getElementById("dc-gps").checked ? 1 : 0,
        enable_distance_pricing: document.getElementById("dc-dist").checked ? 1 : 0,
        enable_phone_confirmation: document.getElementById("dc-phone").checked ? 1 : 0,
        delivery_per_km_rate: Number(document.getElementById("dc-kmrate").value),
        delivery_fee: Number(document.getElementById("dc-dfee").value),
        free_delivery_threshold: Number(document.getElementById("dc-fthr").value),
        store_lat: Number(document.getElementById("dc-lat").value),
        store_lng: Number(document.getElementById("dc-lng").value),
      },
    });
    AppCommon.toast("تم حفظ خصائص التوصيل بنجاح");
    await this.loadAll();
    this.renderTab();
  },

  async saveZone(zoneId) {
    await AppCommon.api(`/api/admin/delivery/zones/${zoneId}`, {
      method: "PUT",
      body: {
        pricing_mode: document.getElementById(`dz-mode-${zoneId}`).value,
        fixed_fee: Number(document.getElementById(`dz-fee-${zoneId}`).value),
        per_km_rate: Number(document.getElementById(`dz-rate-${zoneId}`).value),
        default_distance_km: Number(document.getElementById(`dz-dist-${zoneId}`).value),
        is_active: document.getElementById(`dz-act-${zoneId}`).checked ? 1 : 0,
      },
    });
    AppCommon.toast("تم تحديث عمادة التوصيل");
    await this.loadAll();
  },

  async updateOrderStatus(orderId, status) {
    try {
      await AppCommon.api(`/api/admin/orders/${orderId}/status`, { method: "PATCH", body: { status } });
      AppCommon.toast("تم تحديث حالة الطلب");
      await this.loadAll();
      this.renderTab();
    } catch (e) {
      AppCommon.toast(e.message, "error");
    }
  },

  async loadProductsPage() {
    const res = await AppCommon.api(
      `/api/products?include_inactive=true&page=${this.prodPage}&per_page=${this.prodPerPage}${this.prodSearch ? "&q=" + encodeURIComponent(this.prodSearch) : ""}`
    );
    this.products = res.products;
    this.prodTotal = res.total ?? res.products.length;
    this.prodTotalPages = res.total_pages ?? 1;
    this.renderTab();
  },

  viewProducts() {
    return `
      <div class="section-head" style="margin-top:0;">
        <h2 style="margin:0;">🥦 ${AppCommon.t("products")} (${this.prodTotal})</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input id="adm-prod-search" value="${this.prodSearch}" placeholder="ابحث بالاسم أو الرمز الشريطي..." style="padding:7px 12px;border:1px solid var(--border);border-radius:10px;min-width:220px;" onkeydown="if(event.key==='Enter'){AdminApp.prodSearch=this.value;AdminApp.prodPage=1;AdminApp.loadProductsPage();}" />
          <button class="btn btn-sm" onclick="AdminApp.prodSearch=document.getElementById('adm-prod-search').value;AdminApp.prodPage=1;AdminApp.loadProductsPage();">🔍 بحث</button>
          <button class="btn btn-primary" onclick="AdminApp.openProductModal()">+ ${AppCommon.t("addProduct")}</button>
        </div>
      </div>
      <div class="data-table-wrap">
        <table>
          <thead><tr><th>ظهور بالرئيسية</th><th>الصورة</th><th>المنتج (AR / FR)</th><th>الرمز الشريطي / QR CODE</th><th>القسم</th><th>السعر</th><th>المخزون</th><th>إجراءات</th></tr></thead>
          <tbody>
            ${this.products
              .map(
                (p) => `
              <tr>
                <td>
                  <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:700;">
                    <input type="checkbox" ${p.is_active ? "checked" : ""} onchange="AdminApp.toggleProductActive(${p.id}, this.checked)" />
                    <span id="prod-vis-${p.id}">${p.is_active ? "✅ يظهر" : "⛔ مخفي"}</span>
                  </label>
                </td>
                <td><img src="${p.image_url || "/uploads/products/tomatoes.png"}" style="width:46px;height:46px;border-radius:10px;object-fit:cover;" /></td>
                <td><strong>${p.name_ar}</strong><br/><small style="color:var(--muted);">${p.name_fr}</small></td>
                <td>
                  <span style="font-family:monospace;font-size:0.82rem;font-weight:700;">${p.barcode || "-"}</span><br/>
                  <button class="btn btn-sm" style="margin-top:4px;padding:2px 8px;font-size:0.74rem;" onclick="AdminApp.openProductQrModal(${p.id})">📷 QR</button>
                </td>
                <td>${p.category_icon || ""} ${p.category_name_ar}</td>
                <td>
                  <strong>${AppCommon.formatPrice(p.discount_price ?? p.price, this.settings)}</strong>
                  ${p.discount_price ? `<br/><small style="text-decoration:line-through;color:var(--muted);">${AppCommon.formatPrice(p.price, this.settings)}</small>` : ""}
                </td>
                <td>
                  <input type="number" value="${p.stock}" style="width:72px;padding:4px 8px;border:1px solid var(--border);border-radius:8px;" onchange="AdminApp.quickStock(${p.id}, this.value)" />
                </td>
                <td>
                  <button class="btn btn-sm" onclick="AdminApp.openProductModal(${p.id})">✏️</button>
                  <button class="btn btn-sm btn-danger" onclick="AdminApp.deleteProduct(${p.id})">🗑️</button>
                </td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:center;align-items:center;gap:10px;margin-top:14px;">
        <button class="btn btn-sm" ${this.prodPage <= 1 ? "disabled" : ""} onclick="AdminApp.prodPage--;AdminApp.loadProductsPage();">‹ السابق</button>
        <span style="font-size:0.86rem;font-weight:700;">صفحة ${this.prodPage} / ${this.prodTotalPages}</span>
        <button class="btn btn-sm" ${this.prodPage >= this.prodTotalPages ? "disabled" : ""} onclick="AdminApp.prodPage++;AdminApp.loadProductsPage();">التالي ›</button>
      </div>
    `;
  },

  openProductQrModal(id) {
    const p = this.products.find((x) => x.id === id);
    if (!p) return;
    this.openModal(`
      <div style="text-align:center;">
        <h3 style="margin-top:0;">📷 الرمز الشريطي / QR CODE</h3>
        <p style="font-weight:700;margin-bottom:8px;">${p.name_fr}</p>
        <img src="/api/products/${p.id}/qrcode" alt="QR" style="width:200px;height:200px;border:1px solid var(--border);border-radius:12px;" />
        <div style="margin-top:10px;font-family:monospace;font-size:1rem;font-weight:800;background:#f1f5f9;padding:8px;border-radius:10px;">${p.barcode || ("FM-" + p.id)}</div>
        <button class="btn btn-primary" style="margin-top:12px;" onclick="AdminApp.closeModal()">إغلاق</button>
      </div>
    `);
  },

  async quickStock(id, stockVal) {
    try {
      await AppCommon.api(`/api/admin/products/${id}`, { method: "PATCH", body: { stock: Number(stockVal) } });
      AppCommon.toast("تم تحديث المخزون");
    } catch (e) {
      AppCommon.toast(e.message, "error");
    }
  },

  async toggleProductActive(id, isActive) {
    try {
      const res = await AppCommon.api(`/api/admin/products/${id}`, {
        method: "PATCH",
        body: { is_active: isActive ? 1 : 0 },
      });
      const prod = this.products.find((x) => x.id === id);
      if (prod) prod.is_active = res.product.is_active;
      const lbl = document.getElementById(`prod-vis-${id}`);
      if (lbl) lbl.textContent = isActive ? "✅ يظهر" : "⛔ مخفي";
      AppCommon.toast(isActive ? "سيظهر المنتج في الصفحة الرئيسية" : "تم إخفاء المنتج من الصفحة الرئيسية");
    } catch (e) {
      AppCommon.toast(e.message, "error");
    }
  },

  openProductModal(productId = null) {
    const p = productId ? this.products.find((x) => x.id === productId) : null;
    const catOpts = this.categories
      .map((c) => `<option value="${c.id}" ${p && p.category_id === c.id ? "selected" : ""}>${c.icon} ${c.name_ar} / ${c.name_fr}</option>`)
      .join("");
    this.openModal(`
      <h3 style="margin-top:0;">${p ? AppCommon.t("editProduct") : AppCommon.t("addProduct")}</h3>
      <form onsubmit="AdminApp.saveProduct(event, ${p ? p.id : "null"})">
        <div class="form-group"><label>القسم</label><select id="p-cat">${catOpts}</select></div>
        <div class="form-grid">
          <div class="form-group"><label>الاسم (عربي)</label><input id="p-nar" value="${p ? p.name_ar : ""}" required /></div>
          <div class="form-group"><label>Nom (FR)</label><input id="p-nfr" value="${p ? p.name_fr : ""}" required /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>الوصف (عربي)</label><input id="p-dar" value="${p ? p.description_ar : ""}" /></div>
          <div class="form-group"><label>Description (FR)</label><input id="p-dfr" value="${p ? p.description_fr : ""}" /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>الوحدة (عربي)</label><input id="p-uar" value="${p ? p.unit_ar : "1 كغ"}" required /></div>
          <div class="form-group"><label>Unité (FR)</label><input id="p-ufr" value="${p ? p.unit_fr : "1 kg"}" required /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>السعر (0.000)</label><input id="p-price" type="number" step="0.001" value="${p ? Number(p.price).toFixed(3) : ""}" required /></div>
          <div class="form-group"><label>سعر العرض (0.000)</label><input id="p-disc" type="number" step="0.001" value="${p && p.discount_price !== null ? Number(p.discount_price).toFixed(3) : ""}" /></div>
          <div class="form-group"><label>المخزون</label><input id="p-stock" type="number" value="${p ? p.stock : 30}" required /></div>
        </div>
        <div class="form-group">
          <label>الرمز الشريطي / QR CODE (يولّد تلقائياً إذا تُرك فارغاً)</label>
          <div style="display:flex;gap:10px;align-items:center;">
            <input id="p-barcode" style="flex:1;font-family:monospace;" value="${p ? (p.barcode || "") : ""}" placeholder="619..." />
            ${p ? `<img src="/api/products/${p.id}/qrcode" style="width:46px;height:46px;border:1px solid var(--border);border-radius:8px;" />` : ""}
          </div>
        </div>
        <div class="form-group">
          <label>الصورة</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <input id="p-img" style="flex:1;" value="${p ? p.image_url : "/uploads/products/tomatoes.png"}" />
            <input type="file" accept="image/*" onchange="AdminApp.uploadImage(this, 'p-img', 'products')" />
          </div>
        </div>
        <div style="display:flex;gap:16px;margin:10px 0 14px;">
          <label><input id="p-feat" type="checkbox" ${p && p.is_featured ? "checked" : ""} /> ⭐ مميز</label>
          <label><input id="p-act" type="checkbox" ${!p || p.is_active ? "checked" : ""} /> 👁️ نشط</label>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary" type="submit">${AppCommon.t("save")}</button>
          <button class="btn" type="button" onclick="AdminApp.closeModal()">${AppCommon.t("cancel")}</button>
        </div>
      </form>
    `);
  },

  async uploadImage(input, targetId, folder) {
    const file = input.files && input.files[0];
    if (!file) return;
    try {
      const b64 = await AppCommon.fileToBase64(file);
      const res = await AppCommon.api("/api/admin/upload", {
        method: "POST",
        body: { filename: file.name, folder, data_base64: b64 },
      });
      document.getElementById(targetId).value = res.url;
      AppCommon.toast("تم رفع الصورة");
    } catch (e) {
      AppCommon.toast(e.message, "error");
    }
  },

  async saveProduct(e, id) {
    e.preventDefault();
    const dval = document.getElementById("p-disc").value.trim();
    const body = {
      category_id: Number(document.getElementById("p-cat").value),
      name_ar: document.getElementById("p-nar").value,
      name_fr: document.getElementById("p-nfr").value,
      description_ar: document.getElementById("p-dar").value,
      description_fr: document.getElementById("p-dfr").value,
      unit_ar: document.getElementById("p-uar").value,
      unit_fr: document.getElementById("p-ufr").value,
      price: Number(document.getElementById("p-price").value),
      discount_price: dval ? Number(dval) : null,
      stock: Number(document.getElementById("p-stock").value),
      barcode: document.getElementById("p-barcode").value.trim(),
      image_url: document.getElementById("p-img").value,
      is_featured: document.getElementById("p-feat").checked ? 1 : 0,
      is_active: document.getElementById("p-act").checked ? 1 : 0,
    };
    try {
      if (id) await AppCommon.api(`/api/admin/products/${id}`, { method: "PUT", body });
      else await AppCommon.api("/api/admin/products", { method: "POST", body });
      this.closeModal();
      AppCommon.toast("تم حفظ المنتج");
      await this.loadAll();
      this.renderTab();
    } catch (err) {
      AppCommon.toast(err.message, "error");
    }
  },

  async deleteProduct(id) {
    if (!confirm(AppCommon.t("confirmDelete"))) return;
    await AppCommon.api(`/api/admin/products/${id}`, { method: "DELETE" });
    AppCommon.toast("تم الحذف");
    await this.loadAll();
    this.renderTab();
  },

  viewCategories() {
    return `
      <div class="section-head" style="margin-top:0;">
        <h2 style="margin:0;">🗂️ ${AppCommon.t("categories")}</h2>
        <button class="btn btn-primary" onclick="AdminApp.openCategoryModal()">+ قسم جديد</button>
      </div>
      <div class="data-table-wrap">
        <table>
          <thead><tr><th>الأيقونة</th><th>الاسم (عربي)</th><th>Nom (FR)</th><th>الترتيب</th><th>المنتجات</th><th>إجراءات</th></tr></thead>
          <tbody>
            ${this.categories
              .map(
                (c) => `
              <tr>
                <td style="font-size:1.4rem;">${c.icon}</td>
                <td><strong>${c.name_ar}</strong></td>
                <td>${c.name_fr}</td>
                <td>${c.sort_order}</td>
                <td>${c.product_count}</td>
                <td>
                  <button class="btn btn-sm" onclick="AdminApp.openCategoryModal(${c.id})">✏️</button>
                  <button class="btn btn-sm btn-danger" onclick="AdminApp.deleteCategory(${c.id})">🗑️</button>
                </td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  },

  openCategoryModal(id = null) {
    const c = id ? this.categories.find((x) => x.id === id) : null;
    this.openModal(`
      <h3 style="margin-top:0;">${c ? "تعديل القسم" : "إضافة قسم"}</h3>
      <form onsubmit="AdminApp.saveCategory(event, ${c ? c.id : "null"})">
        <div class="form-grid">
          <div class="form-group"><label>الاسم (عربي)</label><input id="c-nar" value="${c ? c.name_ar : ""}" required /></div>
          <div class="form-group"><label>Nom (FR)</label><input id="c-nfr" value="${c ? c.name_fr : ""}" required /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>الأيقونة (Emoji)</label><input id="c-icon" value="${c ? c.icon : "🛒"}" required /></div>
          <div class="form-group"><label>الترتيب</label><input id="c-sort" type="number" value="${c ? c.sort_order : 1}" /></div>
          <div class="form-group"><label>اللون</label><input id="c-color" type="color" value="${c ? c.color : "#dcfce7"}" /></div>
        </div>
        <label style="display:block;margin-bottom:12px;"><input id="c-act" type="checkbox" ${!c || c.is_active ? "checked" : ""} /> نشط</label>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary" type="submit">${AppCommon.t("save")}</button>
          <button class="btn" type="button" onclick="AdminApp.closeModal()">${AppCommon.t("cancel")}</button>
        </div>
      </form>
    `);
  },

  async saveCategory(e, id) {
    e.preventDefault();
    const body = {
      name_ar: document.getElementById("c-nar").value,
      name_fr: document.getElementById("c-nfr").value,
      icon: document.getElementById("c-icon").value,
      sort_order: Number(document.getElementById("c-sort").value),
      color: document.getElementById("c-color").value,
      is_active: document.getElementById("c-act").checked ? 1 : 0,
    };
    if (id) await AppCommon.api(`/api/admin/categories/${id}`, { method: "PUT", body });
    else await AppCommon.api("/api/admin/categories", { method: "POST", body });
    this.closeModal();
    AppCommon.toast("تم الحفظ");
    await this.loadAll();
    this.renderTab();
  },

  async deleteCategory(id) {
    if (!confirm(AppCommon.t("confirmDelete"))) return;
    await AppCommon.api(`/api/admin/categories/${id}`, { method: "DELETE" });
    AppCommon.toast("تم حذف القسم");
    await this.loadAll();
    this.renderTab();
  },

  viewBanners() {
    return `
      <div class="section-head" style="margin-top:0;">
        <h2 style="margin:0;">🖼️ ${AppCommon.t("banners")}</h2>
        <button class="btn btn-primary" onclick="AdminApp.openBannerModal()">+ بنر جديد</button>
      </div>
      <div class="banners-grid">
        ${this.banners
          .map(
            (b) => `
          <div class="kpi-card">
            <div class="banner-card" style="background:${b.bg_gradient};margin-bottom:12px;min-height:130px;">
              <div>
                <span class="banner-badge">${b.badge_ar}</span>
                <h3 style="margin:0;">${b.title_ar}</h3>
                <p style="margin:4px 0 0;font-size:0.84rem;">${b.subtitle_ar}</p>
              </div>
              ${b.image_url ? `<img class="banner-thumb" style="width:76px;height:76px;" src="${b.image_url}" />` : ""}
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span>${b.is_active ? "✅ نشط" : "⛔ مخفي"}</span>
              <div style="display:flex;gap:8px;">
                <button class="btn btn-sm" onclick="AdminApp.openBannerModal(${b.id})">✏️ تعديل</button>
                <button class="btn btn-sm btn-danger" onclick="AdminApp.deleteBanner(${b.id})">🗑️</button>
              </div>
            </div>
          </div>`
          )
          .join("")}
      </div>
    `;
  },

  openBannerModal(id = null) {
    const b = id ? this.banners.find((x) => x.id === id) : null;
    this.openModal(`
      <h3 style="margin-top:0;">${b ? "تعديل البنر" : "إضافة بنر"}</h3>
      <form onsubmit="AdminApp.saveBanner(event, ${b ? b.id : "null"})">
        <div class="form-grid">
          <div class="form-group"><label>العنوان (عربي)</label><input id="b-tar" value="${b ? b.title_ar : ""}" required /></div>
          <div class="form-group"><label>Titre (FR)</label><input id="b-tfr" value="${b ? b.title_fr : ""}" required /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>الوصف (عربي)</label><input id="b-sar" value="${b ? b.subtitle_ar : ""}" /></div>
          <div class="form-group"><label>Sous-titre (FR)</label><input id="b-sfr" value="${b ? b.subtitle_fr : ""}" /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>الشارة (عربي)</label><input id="b-bar" value="${b ? b.badge_ar : "عرض خاص"}" /></div>
          <div class="form-group"><label>Badge (FR)</label><input id="b-bfr" value="${b ? b.badge_fr : "Promo"}" /></div>
        </div>
        <div class="form-group">
          <label>صورة البنر</label>
          <div style="display:flex;gap:8px;">
            <input id="b-img" style="flex:1;" value="${b ? b.image_url : "/uploads/banners/banner_fresh.png"}" />
            <input type="file" accept="image/*" onchange="AdminApp.uploadImage(this, 'b-img', 'banners')" />
          </div>
        </div>
        <div class="form-group"><label>التدرج اللوني (CSS)</label><input id="b-grad" value="${b ? b.bg_gradient : "linear-gradient(135deg, #14532d 0%, #16a34a 55%, #4ade80 100%)"}" /></div>
        <label style="display:block;margin-bottom:12px;"><input id="b-act" type="checkbox" ${!b || b.is_active ? "checked" : ""} /> نشط</label>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary" type="submit">${AppCommon.t("save")}</button>
          <button class="btn" type="button" onclick="AdminApp.closeModal()">${AppCommon.t("cancel")}</button>
        </div>
      </form>
    `);
  },

  async saveBanner(e, id) {
    e.preventDefault();
    const body = {
      title_ar: document.getElementById("b-tar").value,
      title_fr: document.getElementById("b-tfr").value,
      subtitle_ar: document.getElementById("b-sar").value,
      subtitle_fr: document.getElementById("b-sfr").value,
      badge_ar: document.getElementById("b-bar").value,
      badge_fr: document.getElementById("b-bfr").value,
      image_url: document.getElementById("b-img").value,
      bg_gradient: document.getElementById("b-grad").value,
      is_active: document.getElementById("b-act").checked ? 1 : 0,
      sort_order: 1,
    };
    if (id) await AppCommon.api(`/api/admin/banners/${id}`, { method: "PUT", body });
    else await AppCommon.api("/api/admin/banners", { method: "POST", body });
    this.closeModal();
    AppCommon.toast("تم حفظ البنر");
    await this.loadAll();
    this.renderTab();
  },

  async deleteBanner(id) {
    if (!confirm(AppCommon.t("confirmDelete"))) return;
    await AppCommon.api(`/api/admin/banners/${id}`, { method: "DELETE" });
    AppCommon.toast("تم حذف البنر");
    await this.loadAll();
    this.renderTab();
  },

  viewAds() {
    const s = this.settings || {};
    const enabled = Number(s.popup_ads_enabled ?? 1) === 1;
    const intervalSec = Number(s.popup_ads_interval_seconds || 30);
    const adWidth = Number(s.popup_ads_max_width || 860);
    const adImgHeight = Number(s.popup_ads_image_height || 440);
    const presetVal = adWidth === 580 && adImgHeight === 300
      ? "medium"
      : adWidth === 860 && adImgHeight === 440
      ? "large"
      : adWidth === 1080 && adImgHeight === 560
      ? "xlarge"
      : "custom";
    const totalViews = this.ads.reduce((acc, a) => acc + Number(a.views_count || 0), 0);
    return `
      <div class="section-head" style="margin-top:0;">
        <h2 style="margin:0;">📢 ${AppCommon.t("popupAds")} (${this.ads.length})</h2>
        <div style="display:flex;gap:8px;align-items:center;">
          <span style="background:#eff6ff;color:#1d4ed8;padding:6px 14px;border-radius:999px;font-weight:800;font-size:0.9rem;">👁️ إجمالي المشاهدات: ${totalViews}</span>
          <button class="btn btn-primary" onclick="AdminApp.openAdModal()">+ إعلان منبثق جديد</button>
        </div>
      </div>

      <div class="kpi-card" style="margin-bottom:16px;">
        <h4 style="margin-top:0;">⏱️ توقيت وحجم النافذة الإشهارية المنبثقة</h4>
        <form onsubmit="AdminApp.saveAdsTiming(event)">
          <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:end;">
            <label style="display:flex;align-items:center;gap:8px;font-weight:700;padding:8px 0;">
              <input id="ads-enabled" type="checkbox" ${enabled ? "checked" : ""} />
              تفعيل الإشهارات المنبثقة تلقائياً
            </label>
            <div class="form-group" style="margin:0;min-width:190px;">
              <label>المدة بين كل ظهور وآخر (بالثواني)</label>
              <input id="ads-interval" type="number" min="3" max="600" value="${intervalSec}" required />
            </div>
            <div class="form-group" style="margin:0;min-width:190px;">
              <label>حجم مربع الإعلان</label>
              <select id="ads-size-preset" onchange="AdminApp.applyAdSizePreset(this.value)">
                <option value="medium" ${presetVal === "medium" ? "selected" : ""}>متوسط (580 × 300)</option>
                <option value="large" ${presetVal === "large" ? "selected" : ""}>كبير (860 × 440)</option>
                <option value="xlarge" ${presetVal === "xlarge" ? "selected" : ""}>ضخم جداً (1080 × 560)</option>
                <option value="custom" ${presetVal === "custom" ? "selected" : ""}>مخصص</option>
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:165px;">
              <label>العرض الأقصى (بكسل px)</label>
              <input id="ads-width" type="number" min="360" max="1400" value="${adWidth}" oninput="document.getElementById('ads-size-preset').value='custom'" required />
            </div>
            <div class="form-group" style="margin:0;min-width:175px;">
              <label>ارتفاع الصورة (بكسل px)</label>
              <input id="ads-height" type="number" min="160" max="800" value="${adImgHeight}" oninput="document.getElementById('ads-size-preset').value='custom'" required />
            </div>
            <button class="btn btn-primary" type="submit">💾 حفظ التوقيت والحجم</button>
          </div>
        </form>
      </div>

      ${
        this.ads.length
          ? `<div class="data-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>الترتيب</th>
                    <th>الصورة</th>
                    <th>الإعلان</th>
                    <th>الشارة / الرابط</th>
                    <th>👁️ المشاهدات</th>
                    <th>الحالة</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  ${this.ads
                    .map(
                      (ad, idx) => {
                        const cat = this.categories.find((c) => c.id === ad.link_category_id);
                        return `
                    <tr>
                      <td>
                        <div style="display:flex;align-items:center;gap:6px;">
                          <span style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:999px;background:var(--primary-soft);color:var(--primary-dark);font-weight:900;">${idx + 1}</span>
                          <div style="display:flex;flex-direction:column;gap:2px;">
                            <button class="btn btn-sm" style="padding:2px 7px;" ${idx === 0 ? "disabled" : ""} onclick="AdminApp.moveAdOrder(${ad.id}, -1)" title="رفع للأعلى">⬆️</button>
                            <button class="btn btn-sm" style="padding:2px 7px;" ${idx === this.ads.length - 1 ? "disabled" : ""} onclick="AdminApp.moveAdOrder(${ad.id}, 1)" title="إنزال للأسفل">⬇️</button>
                          </div>
                        </div>
                      </td>
                      <td>
                        ${
                          ad.image_url
                            ? `<img src="${ad.image_url}" style="width:76px;height:56px;object-fit:cover;border-radius:10px;border:1px solid var(--border);" />`
                            : `<div style="width:76px;height:56px;display:flex;align-items:center;justify-content:center;background:#f1f5f9;border-radius:10px;font-size:1.5rem;">📢</div>`
                        }
                      </td>
                      <td>
                        <strong>${ad.title_ar}</strong><br/>
                        <small style="color:var(--muted);">${ad.title_fr}</small>
                        ${ad.subtitle_ar ? `<div style="font-size:0.78rem;color:#475569;margin-top:3px;">${ad.subtitle_ar}</div>` : ""}
                      </td>
                      <td>
                        ${ad.badge_ar ? `<span style="background:var(--primary-soft);color:var(--primary-dark);padding:2px 8px;border-radius:999px;font-size:0.76rem;font-weight:800;">${ad.badge_ar}</span><br/>` : ""}
                        ${cat ? `<small style="color:#0369a1;">🔗 ${cat.name_ar}</small>` : `<small style="color:var(--muted);">بدون رابط قسم</small>`}
                      </td>
                      <td>
                        <span style="display:inline-block;background:#eff6ff;color:#1d4ed8;padding:4px 12px;border-radius:999px;font-size:1.15rem;font-weight:900;">
                          👁️ ${ad.views_count || 0}
                        </span>
                      </td>
                      <td>${ad.is_active ? "✅ نشط" : "⛔ مخفي"}</td>
                      <td>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <button class="btn btn-sm" onclick="AdminApp.previewAd(${ad.id})" title="معاينة">👁️</button>
                          <button class="btn btn-sm" onclick="AdminApp.openAdModal(${ad.id})">✏️</button>
                          <button class="btn btn-sm btn-danger" onclick="AdminApp.deleteAd(${ad.id})">🗑️</button>
                        </div>
                      </td>
                    </tr>`;
                      }
                    )
                    .join("")}
                </tbody>
              </table>
            </div>`
          : `<div class="kpi-card" style="text-align:center;padding:28px;color:var(--muted);">لا توجد إعلانات منبثقة بعد. أضف أول إعلان الآن!</div>`
      }
    `;
  },

  applyAdSizePreset(val) {
    const presets = {
      medium: [580, 300],
      large: [860, 440],
      xlarge: [1080, 560],
    };
    const p = presets[val];
    if (!p) return;
    document.getElementById("ads-width").value = p[0];
    document.getElementById("ads-height").value = p[1];
  },

  async saveAdsTiming(e) {
    e.preventDefault();
    const body = {
      popup_ads_enabled: document.getElementById("ads-enabled").checked ? 1 : 0,
      popup_ads_interval_seconds: Number(document.getElementById("ads-interval").value || 30),
      popup_ads_max_width: Number(document.getElementById("ads-width").value || 860),
      popup_ads_image_height: Number(document.getElementById("ads-height").value || 440),
    };
    await AppCommon.api("/api/admin/store/settings", { method: "PUT", body });
    AppCommon.toast("تم حفظ توقيت وحجم الإشهارات");
    await this.loadAll();
    this.renderTab();
  },

  openAdModal(id = null) {
    const ad = id ? this.ads.find((x) => x.id === id) : null;
    const nextOrder = this.ads.length ? Math.max(...this.ads.map((x) => Number(x.sort_order || 0))) + 1 : 1;
    const curBadgeAr = ad && ad.badge_ar && ad.badge_ar !== "إعلان مميز" ? ad.badge_ar : "";
    this.openModal(`
      <h3 style="margin-top:0;">${ad ? "✏️ تعديل الإعلان المنبثق" : "📢 إضافة إعلان منبثق"}</h3>
      <form onsubmit="AdminApp.saveAd(event, ${ad ? ad.id : "null"})">
        <div class="form-grid">
          <div class="form-group"><label>العنوان (عربي)</label><input id="ad-tar" value="${ad ? ad.title_ar : ""}" required /></div>
          <div class="form-group"><label>Titre (FR)</label><input id="ad-tfr" value="${ad ? ad.title_fr : ""}" required /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>الوصف / النص (عربي)</label><input id="ad-sar" value="${ad ? ad.subtitle_ar : ""}" /></div>
          <div class="form-group"><label>Description (FR)</label><input id="ad-sfr" value="${ad ? ad.subtitle_fr : ""}" /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>الشارة العلوية (اختياري)</label><input id="ad-bar" value="${curBadgeAr}" placeholder="اختياري — اتركه فارغاً" /></div>
          <div class="form-group"><label>Badge (FR - Optionnel)</label><input id="ad-bfr" value="${ad ? ad.badge_fr : ""}" placeholder="Optionnel" /></div>
        </div>
        <div class="form-group">
          <label>صورة الإعلان</label>
          <div style="display:flex;gap:8px;align-items:center;">
            <input id="ad-img" style="flex:1;" value="${ad ? ad.image_url : ""}" placeholder="https://... أو ارفع صورة" />
            <input type="file" accept="image/*" onchange="AdminApp.uploadImage(this, 'ad-img', 'ads')" />
          </div>
        </div>
        <div class="form-grid">
          <div class="form-group">
            <label>الانتقال لقسم (اختياري)</label>
            <select id="ad-cat">
              <option value="">-- بدون رابط قسم --</option>
              ${this.categories
                .map(
                  (c) => `<option value="${c.id}" ${ad && ad.link_category_id === c.id ? "selected" : ""}>${c.icon || ""} ${c.name_ar}</option>`
                )
                .join("")}
            </select>
          </div>
          <div class="form-group"><label>الترتيب في القائمة</label><input id="ad-ord" type="number" value="${ad ? ad.sort_order : nextOrder}" required /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>نص زر العرض (عربي)</label><input id="ad-ctar" value="${ad ? ad.cta_label_ar : "تصفح العرض"}" /></div>
          <div class="form-group"><label>Bouton d'action (FR)</label><input id="ad-ctfr" value="${ad ? ad.cta_label_fr : "Voir l'offre"}" /></div>
        </div>
        <label style="display:block;margin-bottom:12px;"><input id="ad-act" type="checkbox" ${!ad || ad.is_active ? "checked" : ""} /> نشط ويظهر للعملاء</label>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary" type="submit">${AppCommon.t("save")}</button>
          <button class="btn" type="button" onclick="AdminApp.closeModal()">${AppCommon.t("cancel")}</button>
        </div>
      </form>
    `);
  },

  async saveAd(e, id) {
    e.preventDefault();
    const catVal = document.getElementById("ad-cat").value;
    const body = {
      title_ar: document.getElementById("ad-tar").value.trim(),
      title_fr: document.getElementById("ad-tfr").value.trim(),
      subtitle_ar: document.getElementById("ad-sar").value.trim(),
      subtitle_fr: document.getElementById("ad-sfr").value.trim(),
      badge_ar: document.getElementById("ad-bar").value.trim(),
      badge_fr: document.getElementById("ad-bfr").value.trim(),
      image_url: document.getElementById("ad-img").value.trim(),
      cta_label_ar: document.getElementById("ad-ctar").value.trim(),
      cta_label_fr: document.getElementById("ad-ctfr").value.trim(),
      link_category_id: catVal ? Number(catVal) : null,
      sort_order: Number(document.getElementById("ad-ord").value || 0),
      is_active: document.getElementById("ad-act").checked ? 1 : 0,
    };
    if (id) await AppCommon.api(`/api/admin/ads/${id}`, { method: "PUT", body });
    else await AppCommon.api("/api/admin/ads", { method: "POST", body });
    this.closeModal();
    AppCommon.toast("تم حفظ الإعلان بنجاح");
    await this.loadAll();
    this.renderTab();
  },

  async deleteAd(id) {
    if (!confirm(AppCommon.t("confirmDelete"))) return;
    await AppCommon.api(`/api/admin/ads/${id}`, { method: "DELETE" });
    AppCommon.toast("تم حذف الإعلان");
    await this.loadAll();
    this.renderTab();
  },

  async moveAdOrder(id, dir) {
    const idx = this.ads.findIndex((a) => a.id === id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= this.ads.length) return;
    const reordered = [...this.ads];
    const [item] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, item);
    await Promise.all(
      reordered.map((ad, i) =>
        AppCommon.api(`/api/admin/ads/${ad.id}`, {
          method: "PUT",
          body: {
            title_ar: ad.title_ar,
            title_fr: ad.title_fr,
            subtitle_ar: ad.subtitle_ar || "",
            subtitle_fr: ad.subtitle_fr || "",
            badge_ar: ad.badge_ar || "",
            badge_fr: ad.badge_fr || "",
            image_url: ad.image_url || "",
            cta_label_ar: ad.cta_label_ar || "",
            cta_label_fr: ad.cta_label_fr || "",
            link_category_id: ad.link_category_id || null,
            is_active: ad.is_active ? 1 : 0,
            sort_order: i + 1,
          },
        })
      )
    );
    await this.loadAll();
    this.renderTab();
  },

  previewAd(id) {
    const ad = this.ads.find((a) => a.id === id);
    if (!ad) return;
    const previewSettings = {
      ...(this.settings || {}),
      popup_ads_max_width: Number(document.getElementById("ads-width")?.value || this.settings?.popup_ads_max_width || 860),
      popup_ads_image_height: Number(document.getElementById("ads-height")?.value || this.settings?.popup_ads_image_height || 440),
    };
    this.openModal(AppCommon.renderPopupAd(ad, previewSettings, "AdminApp.closeModal()"), {
      isAd: true,
      width: previewSettings.popup_ads_max_width,
    });
  },

  viewMusic() {
    const s = this.settings || {};
    const enabled = Number(s.bg_music_enabled ?? 1) === 1;
    const volPct = Math.round(Number(s.bg_music_volume ?? 0.35) * 100);
    return `
      <div class="section-head" style="margin-top:0;">
        <h2 style="margin:0;">🎵 ${AppCommon.t("bgMusic")} (${this.musicTracks.length})</h2>
        <button class="btn btn-primary" onclick="AdminApp.openMusicModal()">+ إضافة أغنية / ملف صوتي</button>
      </div>

      <div class="kpi-card" style="margin-bottom:16px;">
        <h4 style="margin-top:0;">🎚️ إعدادات التشغيل التلقائي والصوت في المتجر وتطبيق الهاتف</h4>
        <form onsubmit="AdminApp.saveMusicSettings(event)">
          <div style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;">
            <label style="display:flex;align-items:center;gap:8px;font-weight:700;">
              <input id="mu-enabled" type="checkbox" ${enabled ? "checked" : ""} />
              تفعيل موسيقى الخلفية تلقائياً للزوار (مع زر تشغيل/إيقاف وكتم الصوت)
            </label>
            <div class="form-group" style="margin:0;min-width:230px;flex:1;max-width:320px;">
              <label>مستوى الصوت الافتراضي (<span id="mu-vol-val">${volPct}%</span>)</label>
              <input id="mu-volume" type="range" min="5" max="100" step="5" value="${volPct}" oninput="document.getElementById('mu-vol-val').textContent=this.value+'%'" />
            </div>
            <button class="btn btn-primary" type="submit">💾 حفظ الإعدادات</button>
          </div>
        </form>
      </div>

      ${
        this.musicTracks.length
          ? `<div class="data-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>الترتيب</th>
                    <th>اسم الأغنية (عربي / FR)</th>
                    <th>معاينة وتشغيل</th>
                    <th>الحالة</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  ${this.musicTracks
                    .map(
                      (tr, idx) => `
                    <tr>
                      <td>
                        <div style="display:flex;align-items:center;gap:6px;">
                          <span style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:999px;background:var(--primary-soft);color:var(--primary-dark);font-weight:900;">${idx + 1}</span>
                          <div style="display:flex;flex-direction:column;gap:2px;">
                            <button class="btn btn-sm" style="padding:2px 7px;" ${idx === 0 ? "disabled" : ""} onclick="AdminApp.moveMusicOrder(${tr.id}, -1)" title="رفع للأعلى">⬆️</button>
                            <button class="btn btn-sm" style="padding:2px 7px;" ${idx === this.musicTracks.length - 1 ? "disabled" : ""} onclick="AdminApp.moveMusicOrder(${tr.id}, 1)" title="إنزال للأسفل">⬇️</button>
                          </div>
                        </div>
                      </td>
                      <td>
                        <strong>${tr.title_ar}</strong><br/>
                        <small style="color:var(--muted);">${tr.title_fr}</small><br/>
                        <small style="color:#64748b;font-family:monospace;word-break:break-all;">${tr.audio_url}</small>
                      </td>
                      <td>
                        <audio controls preload="none" src="${tr.audio_url}" style="max-width:260px;height:38px;"></audio>
                      </td>
                      <td>
                        <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:700;">
                          <input type="checkbox" ${tr.is_active ? "checked" : ""} onchange="AdminApp.toggleMusicTrackActive(${tr.id}, this.checked)" />
                          <span>${tr.is_active ? "✅ مفعّلة" : "⛔ مخفية"}</span>
                        </label>
                      </td>
                      <td>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <button class="btn btn-sm" onclick="AdminApp.openMusicModal(${tr.id})">✏️</button>
                          <button class="btn btn-sm btn-danger" onclick="AdminApp.deleteMusicTrack(${tr.id})">🗑️</button>
                        </div>
                      </td>
                    </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>`
          : `<div class="kpi-card" style="text-align:center;padding:28px;color:var(--muted);">لا توجد أغاني بعد. أضف أول أغنية الآن!</div>`
      }
    `;
  },

  async saveMusicSettings(e) {
    e.preventDefault();
    const vol = Math.max(0.05, Math.min(1, Number(document.getElementById("mu-volume").value || 35) / 100));
    await AppCommon.api("/api/admin/store/settings", {
      method: "PUT",
      body: {
        bg_music_enabled: document.getElementById("mu-enabled").checked ? 1 : 0,
        bg_music_volume: vol,
      },
    });
    AppCommon.toast("تم حفظ إعدادات موسيقى الخلفية");
    await this.loadAll();
    this.renderTab();
  },

  openMusicModal(id = null) {
    const tr = id ? this.musicTracks.find((x) => x.id === id) : null;
    const nextOrder = this.musicTracks.length ? Math.max(...this.musicTracks.map((x) => Number(x.sort_order || 0))) + 1 : 1;
    this.openModal(`
      <h3 style="margin-top:0;">${tr ? "✏️ تعديل الأغنية" : "🎵 إضافة أغنية جديدة"}</h3>
      <form onsubmit="AdminApp.saveMusicTrack(event, ${tr ? tr.id : "null"})">
        <div class="form-grid">
          <div class="form-group"><label>اسم الأغنية (عربي)</label><input id="mu-tar" value="${tr ? tr.title_ar : ""}" placeholder="مثال: موسيقى هادئة للمتجر" required /></div>
          <div class="form-group"><label>Titre (FR)</label><input id="mu-tfr" value="${tr ? tr.title_fr : ""}" placeholder="Ex: Musique d'ambiance" required /></div>
        </div>
        <div class="form-group">
          <label>ملف الصوت (رفع ملف MP3 / WAV / OGG من جهازك أو وضع رابط مباشر)</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input id="mu-url" style="flex:1;min-width:200px;" value="${tr ? tr.audio_url : ""}" placeholder="/uploads/music/... أو https://..." required />
            <input type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.webm" onchange="AdminApp.uploadAudioFile(this, 'mu-url')" />
          </div>
          <div id="mu-upload-status" style="font-size:0.78rem;color:var(--muted);margin-top:4px;"></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>الترتيب</label><input id="mu-ord" type="number" value="${tr ? tr.sort_order : nextOrder}" required /></div>
        </div>
        <label style="display:block;margin-bottom:14px;"><input id="mu-act" type="checkbox" ${!tr || tr.is_active ? "checked" : ""} /> مفعّلة وتعمل في المتجر والتطبيق</label>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary" type="submit">${AppCommon.t("save")}</button>
          <button class="btn" type="button" onclick="AdminApp.closeModal()">${AppCommon.t("cancel")}</button>
        </div>
      </form>
    `);
  },

  async uploadAudioFile(input, targetId) {
    const file = input.files && input.files[0];
    if (!file) return;
    const statusEl = document.getElementById("mu-upload-status");
    if (statusEl) statusEl.textContent = `⏳ جاري رفع "${file.name}" (${(file.size / 1024 / 1024).toFixed(1)} MB)...`;
    try {
      const headers = {
        "X-Filename": encodeURIComponent(file.name),
        "Content-Type": file.type || "application/octet-stream",
      };
      const token = AppCommon.getToken();
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const res = await fetch("/api/admin/upload-audio", { method: "POST", headers, body: file });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Error ${res.status}`);
      document.getElementById(targetId).value = data.url;
      const baseTitle = file.name.replace(/\.[^/.]+$/, "");
      const tarEl = document.getElementById("mu-tar");
      const tfrEl = document.getElementById("mu-tfr");
      if (tarEl && !tarEl.value.trim()) tarEl.value = baseTitle;
      if (tfrEl && !tfrEl.value.trim()) tfrEl.value = baseTitle;
      if (statusEl) statusEl.textContent = "✅ تم رفع الملف الصوتي بنجاح";
      AppCommon.toast("تم رفع الملف الصوتي بنجاح");
    } catch (err) {
      if (statusEl) statusEl.textContent = `⚠️ ${err.message}`;
      AppCommon.toast(err.message, "error");
    }
  },

  async saveMusicTrack(e, id) {
    e.preventDefault();
    const body = {
      title_ar: document.getElementById("mu-tar").value.trim(),
      title_fr: document.getElementById("mu-tfr").value.trim(),
      audio_url: document.getElementById("mu-url").value.trim(),
      sort_order: Number(document.getElementById("mu-ord").value || 0),
      is_active: document.getElementById("mu-act").checked ? 1 : 0,
    };
    if (id) await AppCommon.api(`/api/admin/music/${id}`, { method: "PUT", body });
    else await AppCommon.api("/api/admin/music", { method: "POST", body });
    this.closeModal();
    AppCommon.toast("تم حفظ الأغنية بنجاح");
    await this.loadAll();
    this.renderTab();
  },

  async toggleMusicTrackActive(id, isActive) {
    const tr = this.musicTracks.find((x) => x.id === id);
    if (!tr) return;
    await AppCommon.api(`/api/admin/music/${id}`, {
      method: "PUT",
      body: {
        title_ar: tr.title_ar,
        title_fr: tr.title_fr,
        audio_url: tr.audio_url,
        sort_order: tr.sort_order || 0,
        is_active: isActive ? 1 : 0,
      },
    });
    AppCommon.toast(isActive ? "تم تفعيل الأغنية" : "تم إيقاف الأغنية");
    await this.loadAll();
    this.renderTab();
  },

  async deleteMusicTrack(id) {
    if (!confirm(AppCommon.t("confirmDelete"))) return;
    await AppCommon.api(`/api/admin/music/${id}`, { method: "DELETE" });
    AppCommon.toast("تم حذف الأغنية");
    await this.loadAll();
    this.renderTab();
  },

  async moveMusicOrder(id, dir) {
    const idx = this.musicTracks.findIndex((t) => t.id === id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= this.musicTracks.length) return;
    const reordered = [...this.musicTracks];
    const [item] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, item);
    await Promise.all(
      reordered.map((tr, i) =>
        AppCommon.api(`/api/admin/music/${tr.id}`, {
          method: "PUT",
          body: {
            title_ar: tr.title_ar,
            title_fr: tr.title_fr,
            audio_url: tr.audio_url,
            is_active: tr.is_active ? 1 : 0,
            sort_order: i + 1,
          },
        })
      )
    );
    await this.loadAll();
    this.renderTab();
  },

  viewBranding() {
    const s = this.settings;
    const fonts = ["Cairo", "Tajawal", "Almarai", "Readex Pro", "Changa", "Segoe UI"];
    const fontOpts = fonts
      .map((f) => `<option value="${f}" ${s.font_family === f ? "selected" : ""}>${f}</option>`)
      .join("");
    const logoPreview = s.logo_url
      ? `<img src="${s.logo_url}" style="width:54px;height:54px;border-radius:14px;object-fit:cover;border:1px solid var(--border);" />`
      : `<div style="width:54px;height:54px;border-radius:14px;background:var(--primary);color:#fff;display:grid;place-items:center;font-size:1.7rem;">${s.logo_emoji || "🛒"}</div>`;
    const bgMode = s.bg_mode || "color";
    const bgImages = AppCommon.parseBgImages(s.bg_images);
    this._bgImagesDraft = [...bgImages];
    const bgSec = s.bg_slideshow_seconds || 6;
    const bgOpacity = s.bg_overlay_opacity !== undefined && s.bg_overlay_opacity !== null ? Number(s.bg_overlay_opacity) : 0.78;
    const navCfg = AppCommon.getMobileNavConfig(s);
    const navTitlesAr = {
      orders: "الطلبات",
      categories: "الأقسام",
      home: "الرئيسية",
      cart: "السلة",
      account: "حسابي",
    };
    const presetIcons = [
      ["orders", "📄 أيقونة الطلبات"],
      ["home", "🏠 أيقونة الرئيسية"],
      ["categories", "⊞ أيقونة الأقسام"],
      ["cart", "🛒 أيقونة السلة"],
      ["bag", "🛍️ أيقونة الحقيبة"],
      ["account", "👤 أيقونة الحساب"],
      ["star", "⭐ نجمة"],
      ["heart", "❤️ قلب"],
      ["📦", "📦 صندوق"],
      ["🏠", "🏠 بيت"],
      ["🗂️", "🗂️ أقسام"],
      ["🛒", "🛒 سلة"],
      ["👤", "👤 شخص"],
    ];
    const mobileNavRowsHtml = AppCommon.MOBILE_NAV_KEYS.map((k) => {
      const cfg = navCfg[k];
      const presets = presetIcons
        .map(([val, lbl]) => `<option value="${val}" ${cfg.icon === val ? "selected" : ""}>${lbl}</option>`)
        .join("");
      return `
        <div style="border:1px solid var(--border);border-radius:12px;padding:12px;background:#fff;margin-bottom:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:8px;font-weight:800;">
              <span id="br-nav-prev-${k}" style="width:36px;height:36px;border-radius:10px;background:#f1f5f9;display:inline-flex;align-items:center;justify-content:center;color:var(--primary-dark);">
                ${AppCommon.renderMobileNavIcon(cfg.icon, k, 24)}
              </span>
              <span>زر ${navTitlesAr[k]}</span>
            </div>
            <button type="button" class="btn btn-sm" onclick="AdminApp.resetMobileNavItem('${k}')">↺ افتراضي</button>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>الاسم (عربي)</label><input id="br-nav-${k}-ar" value="${cfg.label_ar}" required /></div>
            <div class="form-group"><label>Nom (FR)</label><input id="br-nav-${k}-fr" value="${cfg.label_fr}" required /></div>
            <div class="form-group">
              <label>اختيار أيقونة جاهزة</label>
              <select onchange="if(this.value){document.getElementById('br-nav-${k}-ico').value=this.value;AdminApp.previewMobileNavIcon('${k}');}">
                <option value="">-- مخصص / Custom --</option>
                ${presets}
              </select>
            </div>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label>الأيقونة (اسم الأيقونة أو Emoji أو رابط/رفع صورة)</label>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <input id="br-nav-${k}-ico" style="flex:1;min-width:180px;" value="${cfg.icon}" oninput="AdminApp.previewMobileNavIcon('${k}')" />
              <input type="file" accept="image/*" onchange="AdminApp.uploadNavIcon(this, '${k}')" />
            </div>
          </div>
        </div>`;
    }).join("");

    return `
      <div class="section-head" style="margin-top:0;">
        <h2 style="margin:0;">🎨 ${AppCommon.t("branding")}</h2>
      </div>
      <div class="kpi-card">
        <form onsubmit="AdminApp.saveBranding(event)">
          <div style="display:flex;align-items:center;gap:14px;padding:12px;background:#f8fafc;border-radius:14px;margin-bottom:16px;">
            ${logoPreview}
            <div>
              <div style="font-weight:800;font-size:1.05rem;">${AppCommon.pick(s, "store_name")}</div>
              <div style="font-size:0.84rem;color:var(--muted);">${AppCommon.pick(s, "tagline")}</div>
            </div>
          </div>

          <h4 style="margin:0 0 10px;color:var(--primary-dark);">🖼️ الثيم الخلفي للمتجر (لون / صورة / مجموعة صور متغيرة — دون إخفاء المنتجات)</h4>
          <div style="padding:14px;border:1px solid var(--border);border-radius:14px;background:#f8fafc;margin-bottom:16px;">
            <div class="form-grid">
              <div class="form-group">
                <label>نوع الخلفية</label>
                <select id="br-bgmode" onchange="AdminApp.toggleBgModeInputs();AdminApp.updateBgPreview();">
                  <option value="color" ${bgMode === "color" ? "selected" : ""}>🎨 لون أو تدرج لوني</option>
                  <option value="image" ${bgMode === "image" ? "selected" : ""}>🖼️ صورة خلفية ثابتة</option>
                  <option value="slideshow" ${bgMode === "slideshow" ? "selected" : ""}>🎞️ مجموعة صور متغيرة تلقائياً</option>
                </select>
              </div>
              <div class="form-group">
                <label>طبقة التناسق والوضوح (<span id="br-bgop-val">${Math.round(bgOpacity * 100)}%</span>)</label>
                <input id="br-bgop" type="range" min="0" max="0.95" step="0.05" value="${bgOpacity}" oninput="document.getElementById('br-bgop-val').textContent=Math.round(this.value*100)+'%';AdminApp.updateBgPreview();" />
              </div>
              <div class="form-group">
                <label>سرعة تغيير الصور (ثواني)</label>
                <input id="br-bgsec" type="number" min="2" max="60" value="${bgSec}" />
              </div>
            </div>

            <div id="bg-sec-color" style="margin-top:8px;">
              <div class="form-group">
                <label>لون الخلفية أو التدرج (CSS Color / Gradient)</label>
                <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                  <input id="br-bgcol" style="flex:1;min-width:200px;" value="${s.bg_color || "#f8fafc"}" oninput="AdminApp.updateBgPreview()" />
                  <input type="color" value="${(s.bg_color || "#f8fafc").startsWith("#") ? (s.bg_color || "#f8fafc") : "#f8fafc"}" onchange="document.getElementById('br-bgcol').value=this.value;AdminApp.updateBgPreview()" />
                  <button type="button" class="btn btn-sm" onclick="document.getElementById('br-bgcol').value='#f0fdf4';AdminApp.updateBgPreview()">أخضر ناعم</button>
                  <button type="button" class="btn btn-sm" onclick="document.getElementById('br-bgcol').value='#fefce8';AdminApp.updateBgPreview()">كريمي دافئ</button>
                  <button type="button" class="btn btn-sm" onclick="document.getElementById('br-bgcol').value='linear-gradient(135deg,#f0fdf4 0%,#fef9c3 100%)';AdminApp.updateBgPreview()">تدرج طبيعي</button>
                </div>
              </div>
            </div>

            <div id="bg-sec-image" style="margin-top:8px;display:none;">
              <div class="form-group">
                <label>رابط صورة الخلفية الواحدة</label>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  <input id="br-bgimg" style="flex:1;" value="${s.bg_image_url || ""}" placeholder="/uploads/branding/..." oninput="AdminApp.updateBgPreview()" />
                  <input type="file" accept="image/*" onchange="AdminApp.uploadBgSingle(this)" />
                </div>
              </div>
            </div>

            <div id="bg-sec-slideshow" style="margin-top:8px;display:none;">
              <div class="form-group">
                <label>مجموعة الصور المتغيرة للخلفية</label>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                  <input id="br-bgslide-add" style="flex:1;" placeholder="أضف رابط صورة أو ارفع صورة/صور من جهازك..." />
                  <button type="button" class="btn btn-sm btn-primary" onclick="AdminApp.addBgSlideUrl()">+ إضافة</button>
                  <input type="file" accept="image/*" multiple onchange="AdminApp.uploadBgSlides(this)" />
                </div>
                <div id="br-bgslides-list" style="display:flex;gap:10px;flex-wrap:wrap;"></div>
              </div>
            </div>

            <div style="margin-top:12px;">
              <div style="font-size:0.78rem;font-weight:700;color:var(--muted);margin-bottom:6px;">معاينة تناسق الخلفية مع بطاقة المنتج:</div>
              <div id="br-bg-preview" style="position:relative;border-radius:12px;padding:18px;border:1px solid var(--border);overflow:hidden;min-height:110px;display:flex;align-items:center;justify-content:center;">
                <div id="br-bg-preview-overlay" style="position:absolute;inset:0;"></div>
                <div style="position:relative;z-index:2;background:#fff;border:1px solid #e5e7eb;border-radius:8px;padding:10px 14px;width:210px;box-shadow:0 4px 12px rgba(0,0,0,0.08);">
                  <div style="font-weight:800;font-size:0.85rem;">🥦 منتج تجريبي</div>
                  <div style="font-size:0.78rem;color:var(--primary-dark);font-weight:800;">3.500 د.ت — واضح 100%</div>
                </div>
              </div>
            </div>
          </div>

          <h4 style="margin:0 0 10px;color:var(--primary-dark);">1. الشعار ونوع الكتابة (الخط) والألوان</h4>
          <div class="form-grid">
            <div class="form-group"><label>أيقونة الشعار (Emoji)</label><input id="br-lemoji" value="${s.logo_emoji || "🛒"}" /></div>
            <div class="form-group"><label>نوع الخط (الكتابة)</label><select id="br-font">${fontOpts}</select></div>
            <div class="form-group"><label>اللون الرئيسي للموقع والتطبيق</label><input id="br-color" type="color" value="${s.primary_color}" /></div>
          </div>
          <div class="form-group">
            <label>صورة الشعار (Logo Image — اختياري)</label>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <input id="br-lurl" style="flex:1;" value="${s.logo_url || ""}" placeholder="رابط الصورة أو ارفع صورة من الجهاز" />
              <input type="file" accept="image/*" onchange="AdminApp.uploadImage(this, 'br-lurl', 'branding')" />
              <button type="button" class="btn btn-sm" onclick="document.getElementById('br-lurl').value=''">استخدام الأيقونة</button>
            </div>
          </div>

          <h4 style="margin:16px 0 10px;color:var(--primary-dark);">2. الأسماء والشعارات اللفظية وعنوان المتصفح</h4>
          <div class="form-grid">
            <div class="form-group"><label>اسم المتجر (عربي)</label><input id="br-nar" value="${s.store_name_ar}" required /></div>
            <div class="form-group"><label>Nom Boutique (FR)</label><input id="br-nfr" value="${s.store_name_fr}" required /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>الشعار اللفظي (عربي)</label><input id="br-tar" value="${s.tagline_ar}" /></div>
            <div class="form-group"><label>Slogan (FR)</label><input id="br-tfr" value="${s.tagline_fr}" /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>عنوان الصفحة في المتصفح (عربي)</label><input id="br-star" value="${s.site_title_ar || ""}" /></div>
            <div class="form-group"><label>Titre navigateur (FR)</label><input id="br-stfr" value="${s.site_title_fr || ""}" /></div>
          </div>

          <h4 style="margin:16px 0 10px;color:var(--primary-dark);">3. العناوين والكتابة داخل الموقع والتطبيق</h4>
          <div class="form-grid">
            <div class="form-group"><label>العنوان الترحيبي أعلى الصفحة (عربي)</label><input id="br-htar" value="${s.hero_title_ar || ""}" /></div>
            <div class="form-group"><label>Titre d'accueil (FR)</label><input id="br-htfr" value="${s.hero_title_fr || ""}" /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>عنوان الأقسام (عربي)</label><input id="br-ctar" value="${s.categories_title_ar || ""}" /></div>
            <div class="form-group"><label>Titre catégories (FR)</label><input id="br-ctfr" value="${s.categories_title_fr || ""}" /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>عنوان جميع المنتجات (عربي)</label><input id="br-apar" value="${s.all_products_title_ar || ""}" /></div>
            <div class="form-group"><label>Titre tous produits (FR)</label><input id="br-apfr" value="${s.all_products_title_fr || ""}" /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>عنوان العروض (عربي)</label><input id="br-ofar" value="${s.offers_title_ar || ""}" /></div>
            <div class="form-group"><label>Titre promotions (FR)</label><input id="br-offr" value="${s.offers_title_fr || ""}" /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>عنوان المميزة (عربي)</label><input id="br-ftar" value="${s.featured_title_ar || ""}" /></div>
            <div class="form-group"><label>Titre vedettes (FR)</label><input id="br-ftfr" value="${s.featured_title_fr || ""}" /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>نص مربع البحث (عربي)</label><input id="br-spar" value="${s.search_placeholder_ar || ""}" /></div>
            <div class="form-group"><label>Placeholder recherche (FR)</label><input id="br-spfr" value="${s.search_placeholder_fr || ""}" /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>نص زر الإضافة للسلة (عربي)</label><input id="br-atcar" value="${s.add_to_cart_label_ar || ""}" /></div>
            <div class="form-group"><label>Bouton Ajouter (FR)</label><input id="br-atcfr" value="${s.add_to_cart_label_fr || ""}" /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>شريط الإعلان (عربي)</label><input id="br-anar" value="${s.announcement_ar || ""}" /></div>
            <div class="form-group"><label>Bandeau annonce (FR)</label><input id="br-anfr" value="${s.announcement_fr || ""}" /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>كتابة التذييل Footer (عربي)</label><input id="br-ftxar" value="${s.footer_text_ar || ""}" /></div>
            <div class="form-group"><label>Texte pied de page (FR)</label><input id="br-ftxfr" value="${s.footer_text_fr || ""}" /></div>
          </div>

          <h4 style="margin:18px 0 10px;color:var(--primary-dark);">4. أيقونات وأسماء الشريط السفلي في تطبيق الهاتف (الطلبات، الأقسام، الرئيسية، السلة، حسابي)</h4>
          <div style="padding:14px;border:1px solid var(--border);border-radius:14px;background:#f8fafc;margin-bottom:16px;">
            ${mobileNavRowsHtml}
          </div>
      <button class="btn btn-primary" type="submit">💾 ${AppCommon.t("save")}</button>
        </form>
      </div>
    `;
  },

  _bgImagesDraft: [],

  renderTab() {
    const box = document.getElementById("admin-content");
    if (this.tab === "overview") box.innerHTML = this.viewOverview();
    else if (this.tab === "orders") box.innerHTML = this.viewOrders();
    else if (this.tab === "delivery") box.innerHTML = this.viewDelivery();
    else if (this.tab === "products") box.innerHTML = this.viewProducts();
    else if (this.tab === "categories") box.innerHTML = this.viewCategories();
    else if (this.tab === "banners") box.innerHTML = this.viewBanners();
    else if (this.tab === "ads") box.innerHTML = this.viewAds();
    else if (this.tab === "music") box.innerHTML = this.viewMusic();
    else if (this.tab === "branding") {
      box.innerHTML = this.viewBranding();
      this.toggleBgModeInputs();
      this.renderBgSlidesDraft();
      this.updateBgPreview();
    } else if (this.tab === "customers") box.innerHTML = this.viewCustomers();
    else if (this.tab === "settings") box.innerHTML = this.viewSettings();
  },

  toggleBgModeInputs() {
    const modeEl = document.getElementById("br-bgmode");
    if (!modeEl) return;
    const mode = modeEl.value;
    document.getElementById("bg-sec-color").style.display = mode === "color" ? "block" : "none";
    document.getElementById("bg-sec-image").style.display = mode === "image" ? "block" : "none";
    document.getElementById("bg-sec-slideshow").style.display = mode === "slideshow" ? "block" : "none";
  },

  renderBgSlidesDraft() {
    const list = document.getElementById("br-bgslides-list");
    if (!list) return;
    if (!this._bgImagesDraft.length) {
      list.innerHTML = `<span style="font-size:0.8rem;color:var(--muted);">لم تتم إضافة صور بعد</span>`;
      return;
    }
    list.innerHTML = this._bgImagesDraft
      .map(
        (u, idx) => `
      <div style="position:relative;width:82px;height:62px;border-radius:8px;overflow:hidden;border:1px solid var(--border);background:#fff;">
        <img src="${u}" style="width:100%;height:100%;object-fit:cover;" />
        <button type="button" onclick="AdminApp.removeBgSlide(${idx})" style="position:absolute;top:2px;right:2px;background:#dc2626;color:#fff;border:none;border-radius:999px;width:20px;height:20px;font-size:0.7rem;cursor:pointer;">✕</button>
      </div>`
      )
      .join("");
  },

  addBgSlideUrl() {
    const inp = document.getElementById("br-bgslide-add");
    const val = inp ? inp.value.trim() : "";
    if (!val) return;
    this._bgImagesDraft.push(val);
    inp.value = "";
    this.renderBgSlidesDraft();
    this.updateBgPreview();
  },

  removeBgSlide(idx) {
    this._bgImagesDraft.splice(idx, 1);
    this.renderBgSlidesDraft();
    this.updateBgPreview();
  },

  async uploadBgSingle(input) {
    await this.uploadImage(input, "br-bgimg", "branding");
    this.updateBgPreview();
  },

  previewMobileNavIcon(key) {
    const inp = document.getElementById(`br-nav-${key}-ico`);
    const prev = document.getElementById(`br-nav-prev-${key}`);
    if (inp && prev) {
      prev.innerHTML = AppCommon.renderMobileNavIcon(inp.value, key, 24);
    }
  },

  resetMobileNavItem(key) {
    const def = AppCommon.DEFAULT_MOBILE_NAV[key];
    if (!def) return;
    document.getElementById(`br-nav-${key}-ar`).value = def.label_ar;
    document.getElementById(`br-nav-${key}-fr`).value = def.label_fr;
    document.getElementById(`br-nav-${key}-ico`).value = def.icon;
    this.previewMobileNavIcon(key);
  },

  async uploadNavIcon(input, key) {
    await this.uploadImage(input, `br-nav-${key}-ico`, "branding");
    this.previewMobileNavIcon(key);
  },

  async uploadBgSlides(input) {
    const files = Array.from(input.files || []);
    for (const file of files) {
      try {
        const b64 = await AppCommon.fileToBase64(file);
        const res = await AppCommon.api("/api/admin/upload", {
          method: "POST",
          body: { filename: file.name, folder: "branding", data_base64: b64 },
        });
        this._bgImagesDraft.push(res.url);
      } catch (e) {
        AppCommon.toast(e.message, "error");
      }
    }
    if (files.length) {
      AppCommon.toast("تمت إضافة الصور للمجموعة");
      this.renderBgSlidesDraft();
      this.updateBgPreview();
    }
  },

  updateBgPreview() {
    const box = document.getElementById("br-bg-preview");
    const ov = document.getElementById("br-bg-preview-overlay");
    if (!box || !ov) return;
    const mode = document.getElementById("br-bgmode").value;
    const col = document.getElementById("br-bgcol").value || "#f8fafc";
    const op = Number(document.getElementById("br-bgop").value || 0.78);
    if (mode === "color") {
      box.style.background = col;
      ov.style.background = "transparent";
    } else if (mode === "image") {
      const img = document.getElementById("br-bgimg").value.trim();
      box.style.background = img ? `center/cover no-repeat url("${img}")` : col;
      ov.style.background = `rgba(248, 250, 252, ${op})`;
    } else {
      const img = this._bgImagesDraft[0] || "";
      box.style.background = img ? `center/cover no-repeat url("${img}")` : col;
      ov.style.background = `rgba(248, 250, 252, ${op})`;
    }
  },

  async saveBranding(e) {
    e.preventDefault();
    const body = {
      bg_mode: document.getElementById("br-bgmode").value,
      bg_color: document.getElementById("br-bgcol").value.trim(),
      bg_image_url: document.getElementById("br-bgimg").value.trim(),
      bg_images: JSON.stringify(this._bgImagesDraft || []),
      bg_slideshow_seconds: Number(document.getElementById("br-bgsec").value || 6),
      bg_overlay_opacity: Number(document.getElementById("br-bgop").value || 0.78),
      logo_emoji: document.getElementById("br-lemoji").value,
      logo_url: document.getElementById("br-lurl").value.trim(),
      font_family: document.getElementById("br-font").value,
      primary_color: document.getElementById("br-color").value,
      store_name_ar: document.getElementById("br-nar").value,
      store_name_fr: document.getElementById("br-nfr").value,
      tagline_ar: document.getElementById("br-tar").value,
      tagline_fr: document.getElementById("br-tfr").value,
      site_title_ar: document.getElementById("br-star").value,
      site_title_fr: document.getElementById("br-stfr").value,
      hero_title_ar: document.getElementById("br-htar").value,
      hero_title_fr: document.getElementById("br-htfr").value,
      categories_title_ar: document.getElementById("br-ctar").value,
      categories_title_fr: document.getElementById("br-ctfr").value,
      all_products_title_ar: document.getElementById("br-apar").value,
      all_products_title_fr: document.getElementById("br-apfr").value,
      offers_title_ar: document.getElementById("br-ofar").value,
      offers_title_fr: document.getElementById("br-offr").value,
      featured_title_ar: document.getElementById("br-ftar").value,
      featured_title_fr: document.getElementById("br-ftfr").value,
      search_placeholder_ar: document.getElementById("br-spar").value,
      search_placeholder_fr: document.getElementById("br-spfr").value,
      add_to_cart_label_ar: document.getElementById("br-atcar").value,
      add_to_cart_label_fr: document.getElementById("br-atcfr").value,
      announcement_ar: document.getElementById("br-anar").value,
      announcement_fr: document.getElementById("br-anfr").value,
      footer_text_ar: document.getElementById("br-ftxar").value,
      footer_text_fr: document.getElementById("br-ftxfr").value,
      mobile_nav_config: JSON.stringify(
        Object.fromEntries(
          AppCommon.MOBILE_NAV_KEYS.map((k) => [
            k,
            {
              label_ar: document.getElementById(`br-nav-${k}-ar`).value.trim(),
              label_fr: document.getElementById(`br-nav-${k}-fr`).value.trim(),
              icon: document.getElementById(`br-nav-${k}-ico`).value.trim(),
            },
          ])
        )
      ),
    };
    await AppCommon.api("/api/admin/store/settings", { method: "PUT", body });
    AppCommon.toast("تم حفظ الشعارات والكتابة والعناوين");
    await this.loadAll();
    this.renderTab();
  },

  viewCustomers() {
    return `
      <div class="section-head" style="margin-top:0;">
        <h2 style="margin:0;">👥 ${AppCommon.t("customers")} (${this.customers.length})</h2>
        <button class="btn btn-primary" onclick="AdminApp.openCustomerModal()">+ إضافة عميل</button>
      </div>
      <div class="data-table-wrap">
        <table>
          <thead><tr><th>الاسم</th><th>البريد</th><th>الهاتف</th><th>العنوان</th><th>الدور</th><th>الطلبات</th><th>الإنفاق</th><th>إجراءات</th></tr></thead>
          <tbody>
            ${this.customers
              .map(
                (c) => `
              <tr>
                <td><strong>${c.name}</strong></td>
                <td>${c.email}</td>
                <td>${c.phone || "-"}</td>
                <td><small style="color:var(--muted);">${c.address || "-"}</small></td>
                <td>${c.role}</td>
                <td>
                  <span style="display:inline-flex;align-items:center;justify-content:center;min-width:34px;padding:3px 11px;border-radius:999px;background:var(--primary-soft);color:var(--primary-dark);font-size:1.25rem;font-weight:900;">
                    ${c.orders_count ?? 0}
                  </span>
                </td>
                <td>${AppCommon.formatPrice(c.total_spent, this.settings)}</td>
                <td>
                  ${
                    c.role === "admin"
                      ? "🔒 Admin"
                      : `<div style="display:flex;gap:6px;flex-wrap:wrap;">
                           <button class="btn btn-sm ${c.is_active ? "btn-soft" : "btn-danger"}" onclick="AdminApp.toggleCustomer(${c.id})">${c.is_active ? "✅ نشط" : "⛔ معطل"}</button>
                           <button class="btn btn-sm btn-danger" onclick="AdminApp.deleteCustomer(${c.id})" title="حذف العميل">🗑️</button>
                         </div>`
                  }
                </td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  },

  openCustomerModal() {
    this.openModal(`
      <h3 style="margin-top:0;">👤 إضافة عميل جديد</h3>
      <form onsubmit="AdminApp.saveCustomer(event)">
        <div class="form-grid">
          <div class="form-group"><label>الاسم الكامل</label><input id="cu-name" required minlength="2" /></div>
          <div class="form-group"><label>البريد الإلكتروني</label><input id="cu-email" type="email" required /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>رقم الهاتف</label><input id="cu-phone" placeholder="مثال: 20123456" /></div>
          <div class="form-group"><label>كلمة المرور</label><input id="cu-pass" type="password" required minlength="4" /></div>
        </div>
        <div class="form-group"><label>العنوان</label><input id="cu-addr" placeholder="العنوان بالتفصيل" /></div>
        <label style="display:block;margin-bottom:14px;"><input id="cu-act" type="checkbox" checked /> حساب نشط</label>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary" type="submit">${AppCommon.t("save")}</button>
          <button class="btn" type="button" onclick="AdminApp.closeModal()">${AppCommon.t("cancel")}</button>
        </div>
      </form>
    `);
  },

  async saveCustomer(e) {
    e.preventDefault();
    try {
      const body = {
        name: document.getElementById("cu-name").value.trim(),
        email: document.getElementById("cu-email").value.trim(),
        phone: document.getElementById("cu-phone").value.trim(),
        password: document.getElementById("cu-pass").value,
        address: document.getElementById("cu-addr").value.trim(),
        is_active: document.getElementById("cu-act").checked ? 1 : 0,
      };
      await AppCommon.api("/api/admin/customers", { method: "POST", body });
      this.closeModal();
      AppCommon.toast("تمت إضافة العميل بنجاح");
      await this.loadAll();
      this.renderTab();
    } catch (err) {
      AppCommon.toast(err.message, "error");
    }
  },

  async deleteCustomer(id) {
    if (!confirm(AppCommon.t("confirmDelete"))) return;
    try {
      await AppCommon.api(`/api/admin/customers/${id}`, { method: "DELETE" });
      AppCommon.toast("تم حذف العميل");
      await this.loadAll();
      this.renderTab();
    } catch (err) {
      AppCommon.toast(err.message, "error");
    }
  },

  async toggleCustomer(id) {
    await AppCommon.api(`/api/admin/customers/${id}/toggle`, { method: "PATCH" });
    AppCommon.toast("تم تحديث حالة الحساب");
    await this.loadAll();
    this.renderTab();
  },

  viewSettings() {
    const s = this.settings;
    return `
      <div class="section-head" style="margin-top:0;">
        <h2 style="margin:0;">⚙️ ${AppCommon.t("settings")}</h2>
      </div>
      <div class="kpi-card">
        <form onsubmit="AdminApp.saveSettings(event)">
          <div class="form-grid">
            <div class="form-group"><label>اسم المتجر (عربي)</label><input id="s-nar" value="${s.store_name_ar}" required /></div>
            <div class="form-group"><label>Nom Boutique (FR)</label><input id="s-nfr" value="${s.store_name_fr}" required /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>الوصف المختصر (عربي)</label><input id="s-tar" value="${s.tagline_ar}" /></div>
            <div class="form-group"><label>Slogan (FR)</label><input id="s-tfr" value="${s.tagline_fr}" /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>العملة (عربي)</label><input id="s-car" value="${s.currency_ar}" required /></div>
            <div class="form-group"><label>Devise (FR)</label><input id="s-cfr" value="${s.currency_fr}" required /></div>
            <div class="form-group"><label>رسوم التوصيل</label><input id="s-dfee" type="number" value="${s.delivery_fee}" required /></div>
            <div class="form-group"><label>حد التوصيل المجاني</label><input id="s-fthr" type="number" value="${s.free_delivery_threshold}" required /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>الهاتف</label><input id="s-phone" value="${s.phone}" /></div>
            <div class="form-group"><label>واتساب</label><input id="s-wa" value="${s.whatsapp}" /></div>
            <div class="form-group"><label>اللون الرئيسي</label><input id="s-color" type="color" value="${s.primary_color}" /></div>
            <div class="form-group"><label>حالة المتجر</label>
              <select id="s-open"><option value="1" ${s.is_open ? "selected" : ""}>مفتوح / Ouvert</option><option value="0" ${!s.is_open ? "selected" : ""}>مغلق / Fermé</option></select>
            </div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>العنوان (عربي)</label><input id="s-adar" value="${s.address_ar}" /></div>
            <div class="form-group"><label>Adresse (FR)</label><input id="s-adfr" value="${s.address_fr}" /></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>شريط الإعلان (عربي)</label><input id="s-anar" value="${s.announcement_ar}" /></div>
            <div class="form-group"><label>Bandeau annonce (FR)</label><input id="s-anfr" value="${s.announcement_fr}" /></div>
          </div>
          <button class="btn btn-primary" type="submit">💾 ${AppCommon.t("save")}</button>
        </form>
      </div>
    `;
  },

  async saveSettings(e) {
    e.preventDefault();
    const body = {
      store_name_ar: document.getElementById("s-nar").value,
      store_name_fr: document.getElementById("s-nfr").value,
      tagline_ar: document.getElementById("s-tar").value,
      tagline_fr: document.getElementById("s-tfr").value,
      currency_ar: document.getElementById("s-car").value,
      currency_fr: document.getElementById("s-cfr").value,
      delivery_fee: Number(document.getElementById("s-dfee").value),
      free_delivery_threshold: Number(document.getElementById("s-fthr").value),
      phone: document.getElementById("s-phone").value,
      whatsapp: document.getElementById("s-wa").value,
      primary_color: document.getElementById("s-color").value,
      is_open: Number(document.getElementById("s-open").value),
      address_ar: document.getElementById("s-adar").value,
      address_fr: document.getElementById("s-adfr").value,
      announcement_ar: document.getElementById("s-anar").value,
      announcement_fr: document.getElementById("s-anfr").value,
    };
    await AppCommon.api("/api/admin/store/settings", { method: "PUT", body });
    AppCommon.toast("تم حفظ إعدادات المتجر");
    await this.loadAll();
    this.renderTab();
  },

  openModal(html, opts = {}) {
    const card = document.getElementById("admin-modal-body");
    AppCommon.applyModalCardMode(card, opts);
    card.innerHTML = html;
    document.getElementById("admin-modal").classList.add("open");
  },
  closeModal() {
    AppCommon.applyModalCardMode(document.getElementById("admin-modal-body"), {});
    document.getElementById("admin-modal").classList.remove("open");
  },
};

AdminApp.init();