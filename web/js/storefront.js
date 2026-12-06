const StoreApp = {
  settings: null,
  banners: [],
  categories: [],
  products: [],
  popularProducts: [],
  selectedCategoryId: null,
  offersOnly: false,
  inStockOnly: false,
  maxPrice: null,
  orderby: "popularity",
  viewMode: "grid",
  searchQuery: "",
  page: 1,
  perPage: 36,
  totalProducts: 0,
  totalPages: 1,
  bannerIndex: 0,
  bannerTimer: null,
  deliveryZones: [],
  selectedImadaId: null,
  customerLat: null,
  customerLng: null,
  liveQuote: null,

  async init() {
    this.registerSW();
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get("orderby")) {
      this.orderby = urlParams.get("orderby");
      const sel = document.getElementById("orderby-select");
      if (sel) sel.value = this.orderby;
    }
    document.getElementById("search-input").addEventListener("input", (e) => {
      this.searchQuery = e.target.value.trim();
      this.page = 1;
      this.loadProducts();
    });
    await this.refreshAll();
  },

  registerSW() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  },

  async refreshAll() {
    const [settingsRes, bannersRes, catRes, popRes, zonesRes] = await Promise.all([
      AppCommon.api("/api/store/settings"),
      AppCommon.api("/api/banners"),
      AppCommon.api("/api/categories"),
      AppCommon.api("/api/products?featured=true&orderby=popularity&page=1&per_page=4"),
      AppCommon.api("/api/delivery/zones"),
    ]);
    this.settings = settingsRes.settings;
    this.banners = bannersRes.banners;
    this.categories = catRes.categories;
    this.popularProducts = popRes.products.slice(0, 4);
    this.deliveryZones = zonesRes.zones || [];
    if (!this.selectedImadaId && this.deliveryZones.length) {
      this.selectedImadaId = this.deliveryZones[0].id;
    }
    AppCommon.applyTheme(this.settings);
    await this.loadProducts();
    this.renderHeaderAndSettings();
    this.renderBanners();
    this.renderNavigationAndSidebar();
    this.renderCart();
  },

  async loadProducts() {
    const params = new URLSearchParams();
    if (this.selectedCategoryId) params.set("category_id", this.selectedCategoryId);
    if (this.searchQuery) params.set("q", this.searchQuery);
    if (this.offersOnly) params.set("discounted", "true");
    if (this.inStockOnly) params.set("in_stock_only", "true");
    if (this.maxPrice !== null) params.set("max_price", this.maxPrice);
    if (this.orderby) params.set("orderby", this.orderby);
    params.set("page", this.page);
    params.set("per_page", this.perPage);

    const res = await AppCommon.api(`/api/products?${params.toString()}`);
    this.products = res.products;
    this.totalProducts = res.total ?? res.products.length;
    this.totalPages = res.total_pages ?? 1;
    this.renderProducts();
    this.renderPagination();
    this.updateResultsSummary();
  },

  toggleLang() {
    const next = AppCommon.getLang() === "ar" ? "fr" : "ar";
    AppCommon.setLang(next);
    this.renderHeaderAndSettings();
    this.renderBanners();
    this.renderNavigationAndSidebar();
    this.renderProducts();
    this.renderCart();
    this.updateResultsSummary();
  },

  renderHeaderAndSettings() {
    const s = this.settings;
    if (!s) return;
    const isAr = AppCommon.getLang() === "ar";
    document.querySelectorAll("[data-t]").forEach((el) => {
      el.textContent = AppCommon.t(el.getAttribute("data-t"));
    });

    document.getElementById("search-input").placeholder = AppCommon.uiText(s, "searchPlaceholder", "search_placeholder");
    document.getElementById("store-title").textContent = AppCommon.pick(s, "store_name");
    document.getElementById("store-tagline").textContent = AppCommon.pick(s, "tagline");
    document.getElementById("top-phone").textContent = s.phone ? `📞 ${s.phone}` : "";
    document.getElementById("announcement-bar").textContent = AppCommon.pick(s, "announcement");

    const logoEl = document.getElementById("brand-logo");
    logoEl.innerHTML = s.logo_url ? `<img src="${s.logo_url}" alt="logo" />` : (s.logo_emoji || "🛒");

    document.getElementById("categories-heading").textContent = AppCommon.uiText(s, "categories", "categories_title");
    document.getElementById("label-featured").textContent = AppCommon.uiText(s, "featured", "featured_title");
    document.getElementById("label-offers").textContent = isAr ? "عروض وتخفيضات فقط" : "Promotions uniquement";
    document.getElementById("label-instock").textContent = isAr ? "المتوفر في المخزون فقط" : "En stock uniquement";
    document.getElementById("label-max-price").textContent = isAr ? "السعر الأقصى" : "Prix maximum";
    document.getElementById("filter-widget-title").textContent = isAr ? "تصفية المنتجات" : "Filtrer par";
    document.getElementById("reset-filters-btn").textContent = isAr ? "إعادة تعيين" : "Réinitialiser";
    document.getElementById("footer-cats-title").textContent = AppCommon.uiText(s, "categories", "categories_title");
    document.getElementById("footer-help-title").textContent = isAr ? "خدمة العملاء" : "Service Client";

    // Ordering dropdown labels
    const sel = document.getElementById("orderby-select");
    const optLabels = isAr
      ? [
          ["popularity", "الترتيب حسب الشهرة (الأكثر طلباً)"],
          ["price_asc", "السعر: من الأقل إلى الأعلى"],
          ["price_desc", "السعر: من الأعلى إلى الأقل"],
          ["newest", "الأحدث"],
          ["discount", "أعلى نسبة خصم"],
        ]
      : [
          ["popularity", "Tri par popularité"],
          ["price_asc", "Prix : croissant"],
          ["price_desc", "Prix : décroissant"],
          ["newest", "Nouveautés"],
          ["discount", "Meilleures remises"],
        ];
    sel.innerHTML = optLabels
      .map(([v, txt]) => `<option value="${v}" ${this.orderby === v ? "selected" : ""}>${txt}</option>`)
      .join("");

    // Footer
    document.getElementById("footer-name").textContent = AppCommon.pick(s, "store_name");
    document.getElementById("footer-address").textContent = AppCommon.pick(s, "address");
    document.getElementById("footer-custom-text").textContent = AppCommon.pick(s, "footer_text");
    document.getElementById("footer-phone").textContent = s.phone ? `📞 ${s.phone}` : "";
    document.getElementById("footer-copy").textContent = `© ${new Date().getFullYear()} ${AppCommon.pick(s, "store_name")}`;

    const closedBox = document.getElementById("store-closed-banner");
    closedBox.style.display = s.is_open ? "none" : "block";
    closedBox.textContent = AppCommon.t("storeClosed");

    const user = AppCommon.getUser();
    const authBtn = document.getElementById("auth-btn");
    authBtn.innerHTML = user ? `👤 ${user.name.split(" ")[0]}` : `👤 ${AppCommon.t("login")}`;

    this.updateBreadcrumbAndTitle();
  },

  updateBreadcrumbAndTitle() {
    const s = this.settings;
    const isAr = AppCommon.getLang() === "ar";
    const activeCat = this.categories.find((c) => c.id === this.selectedCategoryId);
    const heroDefault = AppCommon.pick(s, "hero_title") || AppCommon.uiText(s, "allProducts", "all_products_title");
    const pageTitle = activeCat
      ? `${activeCat.icon} ${AppCommon.pick(activeCat, "name")}`
      : this.offersOnly
      ? AppCommon.uiText(s, "offers", "offers_title")
      : heroDefault;

    document.getElementById("hero-title-text").textContent = pageTitle;
    document.getElementById("breadcrumb-current").textContent = activeCat
      ? AppCommon.pick(activeCat, "name")
      : (isAr ? "المتجر" : "Boutique");
  },

  updateResultsSummary() {
    const isAr = AppCommon.getLang() === "ar";
    const total = this.totalProducts;
    if (total === 0) {
      document.getElementById("results-summary").textContent = isAr ? "0 منتج" : "0 produit";
      return;
    }
    const start = (this.page - 1) * this.perPage + 1;
    const end = Math.min(total, start + this.products.length - 1);
    document.getElementById("results-summary").textContent = isAr
      ? `عرض ${start}–${end} من أصل ${total} منتج`
      : `Affichage ${start}–${end} sur ${total} produits`;
  },

  renderBanners() {
    const strip = document.getElementById("banners-strip");
    if (!strip) return;
    if (!this.banners.length) {
      strip.style.display = "none";
      return;
    }
    strip.style.display = "block";
    if (this.bannerIndex >= this.banners.length) this.bannerIndex = 0;

    const slidesHtml = this.banners
      .map(
        (b) => `
      <div class="banner-strip-slide" style="background:${b.bg_gradient};" onclick="StoreApp.selectCategory(${b.link_category_id || "null"})">
        <div class="banner-slide-text">
          ${AppCommon.pick(b, "badge") ? `<span class="banner-badge">${AppCommon.pick(b, "badge")}</span>` : ""}
          <h2>${AppCommon.pick(b, "title")}</h2>
          <p>${AppCommon.pick(b, "subtitle")}</p>
        </div>
        ${b.image_url ? `<img class="banner-thumb" style="width:84px;height:84px;" src="${b.image_url}" alt="" />` : ""}
      </div>`
      )
      .join("");

    const controlsHtml =
      this.banners.length > 1
        ? `
        <button class="banner-strip-arrow prev" onclick="event.stopPropagation();StoreApp.stepBanner(-1)" aria-label="Prev">‹</button>
        <button class="banner-strip-arrow next" onclick="event.stopPropagation();StoreApp.stepBanner(1)" aria-label="Next">›</button>
        <div class="banner-strip-dots">
          ${this.banners
            .map((_, idx) => `<button class="banner-strip-dot ${idx === this.bannerIndex ? "active" : ""}" onclick="event.stopPropagation();StoreApp.goToBanner(${idx})"></button>`)
            .join("")}
        </div>`
        : "";

    strip.innerHTML = `<div id="banner-strip-track" class="banner-strip-track" style="transform:translateX(-${this.bannerIndex * 100}%);">${slidesHtml}</div>${controlsHtml}`;
    this.startBannerTimer();
  },

  stepBanner(delta) {
    if (!this.banners.length) return;
    this.bannerIndex = (this.bannerIndex + delta + this.banners.length) % this.banners.length;
    this.updateBannerPosition();
  },

  goToBanner(idx) {
    this.bannerIndex = idx;
    this.updateBannerPosition();
  },

  updateBannerPosition() {
    const track = document.getElementById("banner-strip-track");
    if (track) track.style.transform = `translateX(-${this.bannerIndex * 100}%)`;
    document.querySelectorAll(".banner-strip-dot").forEach((d, idx) => {
      d.classList.toggle("active", idx === this.bannerIndex);
    });
  },

  pauseBanners() {
    if (this.bannerTimer) {
      clearInterval(this.bannerTimer);
      this.bannerTimer = null;
    }
  },

  startBannerTimer() {
    this.pauseBanners();
    if (this.banners.length > 1) {
      this.bannerTimer = setInterval(() => this.stepBanner(1), 4200);
    }
  },

  renderNavigationAndSidebar() {
    const isAr = AppCommon.getLang() === "ar";
    // Header Nav Strip
    const navList = document.getElementById("main-nav-list");
    navList.innerHTML = `
      <button class="main-nav-link ${this.selectedCategoryId === null && !this.offersOnly ? "active" : ""}" onclick="StoreApp.resetFilters()">${isAr ? "المتجر" : "Boutique"}</button>
      ${this.categories
        .map(
          (c) => `<button class="main-nav-link ${this.selectedCategoryId === c.id ? "active" : ""}" onclick="StoreApp.selectCategory(${c.id})">${c.icon} ${AppCommon.pick(c, "name")}</button>`
        )
        .join("")}
      <button class="main-nav-link ${this.offersOnly ? "active" : ""}" style="color:#dc2626;" onclick="StoreApp.offersOnly=!StoreApp.offersOnly;document.getElementById('chk-offers').checked=StoreApp.offersOnly;StoreApp.onFilterChange()">🔥 ${AppCommon.uiText(this.settings, "offers", "offers_title")}</button>
    `;

    // Sidebar Categories
    const totalCount = this.categories.reduce((s, c) => s + (c.product_count || 0), 0);
    const sideCats = document.getElementById("sidebar-categories");
    sideCats.innerHTML = `
      <li class="sidebar-cat-item ${this.selectedCategoryId === null ? "active" : ""}" onclick="StoreApp.selectCategory(null)">
        <span>🛒 ${AppCommon.t("all")}</span>
        <span class="sidebar-cat-count">${totalCount}</span>
      </li>
      ${this.categories
        .map(
          (c) => `
        <li class="sidebar-cat-item ${this.selectedCategoryId === c.id ? "active" : ""}" onclick="StoreApp.selectCategory(${c.id})">
          <span>${c.icon} ${AppCommon.pick(c, "name")}</span>
          <span class="sidebar-cat-count">${c.product_count}</span>
        </li>`
        )
        .join("")}
    `;

    // Sidebar Popular Products
    document.getElementById("sidebar-popular").innerHTML = this.popularProducts
      .map((p) => {
        const price = p.discount_price ?? p.price;
        return `
        <div class="sidebar-mini-prod" onclick="StoreApp.openProductDetail(${p.id})">
          <img src="${p.image_url || "/uploads/products/tomatoes.png"}" alt="" />
          <div style="flex:1;min-width:0;">
            <div style="font-size:0.84rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${AppCommon.pick(p, "name")}</div>
            <div style="font-size:0.8rem;font-weight:800;color:var(--primary-dark);">${AppCommon.formatPrice(price, this.settings)}</div>
          </div>
        </div>`;
      })
      .join("");

    // Footer Categories
    document.getElementById("footer-cats-list").innerHTML = this.categories
      .map(
        (c) => `<li><a href="#" onclick="event.preventDefault();StoreApp.selectCategory(${c.id});window.scrollTo({top:0,behavior:'smooth'})">${c.icon} ${AppCommon.pick(c, "name")}</a></li>`
      )
      .join("");
  },

  selectCategory(catId) {
    this.selectedCategoryId = catId;
    this.page = 1;
    this.updateBreadcrumbAndTitle();
    this.renderNavigationAndSidebar();
    this.loadProducts();
  },

  onFilterChange() {
    this.offersOnly = document.getElementById("chk-offers").checked;
    this.inStockOnly = document.getElementById("chk-instock").checked;
    this.page = 1;
    this.updateBreadcrumbAndTitle();
    this.renderNavigationAndSidebar();
    this.loadProducts();
  },

  onPriceSlide(val) {
    const num = Number(val);
    this.maxPrice = num >= 100 ? null : num;
    document.getElementById("max-price-val").textContent =
      this.maxPrice === null ? AppCommon.t("all") : AppCommon.formatPrice(this.maxPrice, this.settings);
  },

  resetFilters() {
    this.selectedCategoryId = null;
    this.offersOnly = false;
    this.inStockOnly = false;
    this.maxPrice = null;
    this.searchQuery = "";
    this.page = 1;
    document.getElementById("search-input").value = "";
    document.getElementById("chk-offers").checked = false;
    document.getElementById("chk-instock").checked = false;
    document.getElementById("range-max-price").value = 100;
    document.getElementById("max-price-val").textContent = AppCommon.t("all");
    this.updateBreadcrumbAndTitle();
    this.renderNavigationAndSidebar();
    this.loadProducts();
  },

  onOrderChange(val) {
    this.orderby = val;
    this.page = 1;
    this.loadProducts();
  },

  goToPage(p) {
    if (p < 1 || p > this.totalPages) return;
    this.page = p;
    this.loadProducts();
    window.scrollTo({ top: 180, behavior: "smooth" });
  },

  renderPagination() {
    const bar = document.getElementById("pagination-bar");
    if (!bar) return;
    if (this.totalPages <= 1) {
      bar.innerHTML = "";
      return;
    }
    const btns = [];
    btns.push(`<button class="btn btn-sm" ${this.page <= 1 ? "disabled" : ""} onclick="StoreApp.goToPage(${this.page - 1})">‹</button>`);
    const start = Math.max(1, this.page - 2);
    const end = Math.min(this.totalPages, this.page + 2);
    if (start > 1) {
      btns.push(`<button class="btn btn-sm" onclick="StoreApp.goToPage(1)">1</button>`);
      if (start > 2) btns.push(`<span style="padding:0 4px;">…</span>`);
    }
    for (let i = start; i <= end; i++) {
      btns.push(`<button class="btn btn-sm ${i === this.page ? "btn-primary" : ""}" onclick="StoreApp.goToPage(${i})">${i}</button>`);
    }
    if (end < this.totalPages) {
      if (end < this.totalPages - 1) btns.push(`<span style="padding:0 4px;">…</span>`);
      btns.push(`<button class="btn btn-sm" onclick="StoreApp.goToPage(${this.totalPages})">${this.totalPages}</button>`);
    }
    btns.push(`<button class="btn btn-sm" ${this.page >= this.totalPages ? "disabled" : ""} onclick="StoreApp.goToPage(${this.page + 1})">›</button>`);
    bar.innerHTML = btns.join("");
  },

  setViewMode(mode) {
    this.viewMode = mode;
    document.getElementById("products-grid").classList.toggle("list-view", mode === "list");
    document.getElementById("view-grid-btn").className = `btn btn-sm ${mode === "grid" ? "btn-primary" : ""}`;
    document.getElementById("view-list-btn").className = `btn btn-sm ${mode === "list" ? "btn-primary" : ""}`;
  },

  renderProducts() {
    const grid = document.getElementById("products-grid");
    const cart = AppCommon.getCart();
    grid.classList.toggle("list-view", this.viewMode === "list");

    if (!this.products.length) {
      grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:50px;background:#fff;border:1px solid #e5e7eb;border-radius:8px;color:var(--muted);">لا توجد منتجات مطابقة / Aucun produit trouvé</div>`;
      return;
    }

    const addLabel = AppCommon.uiText(this.settings, "addToCart", "add_to_cart_label");
    grid.innerHTML = this.products
      .map((p) => {
        const hasDiscount = p.discount_price !== null && p.discount_price < p.price;
        const pct = hasDiscount ? Math.round(((p.price - p.discount_price) / p.price) * 100) : 0;
        const finalPrice = hasDiscount ? p.discount_price : p.price;
        const inCart = cart.find((i) => i.product_id === p.id);
        const catName = AppCommon.getLang() === "ar" ? p.category_name_ar : p.category_name_fr;

        return `
        <article class="boutique-card">
          <div class="boutique-img-box" onclick="StoreApp.openProductDetail(${p.id})">
            <img src="${p.image_url || "/uploads/products/tomatoes.png"}" alt="${AppCommon.pick(p, "name")}" />
            ${hasDiscount ? `<span class="boutique-sale-badge">-${pct}%</span>` : ""}
            <button class="boutique-quickview-btn" onclick="event.stopPropagation();StoreApp.openProductDetail(${p.id})">👁️</button>
          </div>
          <div class="boutique-card-body">
            <div class="boutique-cat-label">${catName || ""}</div>
            <h4 class="boutique-prod-title" onclick="StoreApp.openProductDetail(${p.id})">${AppCommon.pick(p, "name")}</h4>
            <div style="font-size:0.78rem;color:#6b7280;">${AppCommon.pick(p, "unit")} • ${p.stock > 0 ? `${AppCommon.t("inStock")}` : `<span style="color:#dc2626;">${AppCommon.t("outOfStock")}</span>`}</div>
            ${p.barcode ? `<div style="font-size:0.72rem;color:#475569;font-family:monospace;">📷 ${p.barcode}</div>` : ""}
            <div class="boutique-price-line">
              <span class="boutique-price-now">${AppCommon.formatPrice(finalPrice, this.settings)}</span>
              ${hasDiscount ? `<span class="boutique-price-old">${AppCommon.formatPrice(p.price, this.settings)}</span>` : ""}
            </div>
            ${
              p.stock <= 0
                ? `<button class="btn btn-sm" disabled style="margin-top:8px;opacity:0.55;width:100%;">${AppCommon.t("outOfStock")}</button>`
                : inCart
                ? `<div class="qty-stepper" style="margin-top:8px;">
                    <button onclick="StoreApp.updateCartQty(${p.id}, -1)">-</button>
                    <span>${inCart.quantity}</span>
                    <button onclick="StoreApp.updateCartQty(${p.id}, 1)">+</button>
                  </div>`
                : `<button class="btn btn-primary" style="margin-top:8px;width:100%;border-radius:6px;" onclick="StoreApp.addToCart(${p.id})">🛒 ${addLabel}</button>`
            }
          </div>
        </article>`;
      })
      .join("");
  },

  openProductDetail(productId) {
    const p = this.products.find((x) => x.id === productId) || this.popularProducts.find((x) => x.id === productId);
    if (!p) return;
    const hasDiscount = p.discount_price !== null && p.discount_price < p.price;
    const finalPrice = hasDiscount ? p.discount_price : p.price;
    const addLabel = AppCommon.uiText(this.settings, "addToCart", "add_to_cart_label");

    this.openModal(`
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:18px;align-items:center;">
        <img src="${p.image_url || "/uploads/products/tomatoes.png"}" style="width:100%;height:240px;object-fit:cover;border-radius:12px;border:1px solid #e5e7eb;" />
        <div>
          <div style="font-size:0.78rem;color:var(--muted);font-weight:700;">${AppCommon.getLang() === "ar" ? p.category_name_ar : p.category_name_fr}</div>
          <h3 style="margin:4px 0 8px;">${AppCommon.pick(p, "name")}</h3>
          <p style="font-size:0.88rem;color:#475569;margin:0 0 10px;">${AppCommon.pick(p, "description") || AppCommon.pick(p, "unit")}</p>
          <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:12px;">
            <strong style="font-size:1.3rem;color:var(--primary-dark);">${AppCommon.formatPrice(finalPrice, this.settings)}</strong>
            ${hasDiscount ? `<span style="text-decoration:line-through;color:var(--muted);">${AppCommon.formatPrice(p.price, this.settings)}</span>` : ""}
          </div>
          <div style="font-size:0.84rem;margin-bottom:10px;">${p.stock > 0 ? `✅ ${AppCommon.t("inStock")}: ${p.stock}` : `⛔ ${AppCommon.t("outOfStock")}`}</div>
          <div style="display:flex;align-items:center;gap:12px;padding:10px;border:1px solid #e5e7eb;border-radius:10px;background:#f8fafc;margin-bottom:14px;">
            <img src="/api/products/${p.id}/qrcode" alt="QR" style="width:68px;height:68px;border-radius:6px;background:#fff;border:1px solid #e2e8f0;" />
            <div>
              <div style="font-size:0.74rem;color:var(--muted);font-weight:700;">الرمز الشريطي / QR CODE</div>
              <div style="font-family:monospace;font-weight:800;font-size:0.95rem;">${p.barcode || ("FM-" + p.id)}</div>
            </div>
          </div>
          <div style="display:flex;gap:8px;">
            ${
              p.stock > 0
                ? `<button class="btn btn-primary" style="flex:1;" onclick="StoreApp.addToCart(${p.id});StoreApp.closeModal();">🛒 ${addLabel}</button>`
                : ""
            }
            <button class="btn" onclick="StoreApp.closeModal()">✕</button>
          </div>
        </div>
      </div>
    `);
  },

  addToCart(productId) {
    const p = this.products.find((x) => x.id === productId) || this.popularProducts.find((x) => x.id === productId);
    if (!p || p.stock <= 0) return;
    const cart = AppCommon.getCart();
    const existing = cart.find((i) => i.product_id === productId);
    if (existing) {
      if (existing.quantity < p.stock) existing.quantity += 1;
    } else {
      cart.push({
        product_id: p.id,
        name_ar: p.name_ar,
        name_fr: p.name_fr,
        image_url: p.image_url,
        price: p.discount_price !== null ? p.discount_price : p.price,
        stock: p.stock,
        quantity: 1,
      });
    }
    AppCommon.saveCart(cart);
    this.renderProducts();
    this.renderCart();
  },

  updateCartQty(productId, delta) {
    let cart = AppCommon.getCart();
    const item = cart.find((i) => i.product_id === productId);
    if (!item) return;
    item.quantity += delta;
    if (item.quantity <= 0) {
      cart = cart.filter((i) => i.product_id !== productId);
    } else if (item.stock && item.quantity > item.stock) {
      item.quantity = item.stock;
    }
    AppCommon.saveCart(cart);
    this.renderProducts();
    this.renderCart();
  },

  renderCart() {
    const cart = AppCommon.getCart();
    const count = cart.reduce((s, i) => s + i.quantity, 0);
    document.getElementById("cart-count").textContent = count;

    const itemsBox = document.getElementById("cart-items");
    const subtotal = cart.reduce((s, i) => s + i.price * i.quantity, 0);
    const s = this.settings || { delivery_fee: 250, free_delivery_threshold: 4000 };
    const free = subtotal === 0 || subtotal >= s.free_delivery_threshold;
    const delivery = subtotal === 0 ? 0 : free ? 0 : s.delivery_fee;
    const total = subtotal + delivery;

    document.getElementById("header-cart-total").textContent = AppCommon.formatPrice(subtotal, s);

    const hintBox = document.getElementById("free-delivery-box");
    if (subtotal > 0 && subtotal < s.free_delivery_threshold) {
      hintBox.style.display = "block";
      hintBox.textContent = AppCommon.t("freeDeliveryHint", {
        amount: AppCommon.formatPrice(s.free_delivery_threshold - subtotal, s),
      });
    } else if (subtotal >= s.free_delivery_threshold) {
      hintBox.style.display = "block";
      hintBox.textContent = `🎉 ${AppCommon.t("freeDelivery")}`;
    } else {
      hintBox.style.display = "none";
    }

    if (!cart.length) {
      itemsBox.innerHTML = `<div style="text-align:center;color:var(--muted);padding:32px 0;">${AppCommon.t("emptyCart")}</div>`;
    } else {
      itemsBox.innerHTML = cart
        .map(
          (i) => `
        <div style="display:flex;align-items:center;gap:10px;padding:10px;border:1px solid var(--border);border-radius:10px;">
          <img src="${i.image_url || "/uploads/products/tomatoes.png"}" style="width:52px;height:52px;border-radius:8px;object-fit:cover;" />
          <div style="flex:1;">
            <div style="font-weight:700;font-size:0.9rem;">${AppCommon.pick(i, "name")}</div>
            <div style="color:var(--primary-dark);font-weight:700;font-size:0.84rem;">${AppCommon.formatPrice(i.price, s)}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button class="btn btn-sm" onclick="StoreApp.updateCartQty(${i.product_id}, -1)">-</button>
            <strong>${i.quantity}</strong>
            <button class="btn btn-sm" onclick="StoreApp.updateCartQty(${i.product_id}, 1)">+</button>
          </div>
        </div>`
        )
        .join("");
    }

    document.getElementById("cart-subtotal").textContent = AppCommon.formatPrice(subtotal, s);
    document.getElementById("cart-delivery").textContent =
      delivery === 0 && subtotal > 0 ? AppCommon.t("freeDelivery") : AppCommon.formatPrice(delivery, s);
    document.getElementById("cart-total").textContent = AppCommon.formatPrice(total, s);
    document.getElementById("checkout-open-btn").disabled = !cart.length || s.is_open === 0;
  },

  toggleCart(open) {
    document.getElementById("cart-drawer").classList.toggle("open", open);
  },

  openModal(html) {
    document.getElementById("app-modal-body").innerHTML = html;
    document.getElementById("app-modal").classList.add("open");
  },

  closeModal() {
    document.getElementById("app-modal").classList.remove("open");
  },

  openAuthModal() {
    const user = AppCommon.getUser();
    if (user) {
      this.openModal(`
        <h3 style="margin-top:0;">👤 ${user.name}</h3>
        <p style="color:var(--muted);">${user.email}</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;">
          <button class="btn btn-soft" onclick="StoreApp.openOrdersModal()">📦 ${AppCommon.t("myOrders")}</button>
          <button class="btn btn-danger" onclick="AppCommon.setAuth('', null); StoreApp.closeModal(); StoreApp.refreshAll();">${AppCommon.t("logout")}</button>
        </div>
      `);
      return;
    }

    this.openModal(`
      <h3 style="margin-top:0;">${AppCommon.t("login")} / ${AppCommon.t("register")}</h3>
      <form onsubmit="StoreApp.submitLogin(event)">
        <div class="form-group"><label>${AppCommon.t("email")}</label><input id="login-email" type="email" required /></div>
        <div class="form-group"><label>${AppCommon.t("password")}</label><input id="login-pass" type="password" required /></div>
        <button class="btn btn-primary" style="width:100%;" type="submit">${AppCommon.t("login")}</button>
      </form>
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-sm btn-soft" onclick="StoreApp.quickLogin('user@freshmarket.com','user123')">🛒 ${AppCommon.t("customerDemo")}</button>
      </div>
      <hr style="margin:16px 0;border:none;border-top:1px solid var(--border);" />
      <form onsubmit="StoreApp.submitRegister(event)">
        <h4 style="margin:0 0 10px;">${AppCommon.t("register")}</h4>
        <div class="form-grid">
          <div class="form-group"><label>${AppCommon.t("customerName")}</label><input id="reg-name" required /></div>
          <div class="form-group"><label>${AppCommon.t("phone")}</label><input id="reg-phone" /></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>${AppCommon.t("email")}</label><input id="reg-email" type="email" required /></div>
          <div class="form-group"><label>${AppCommon.t("password")}</label><input id="reg-pass" type="password" minlength="4" required /></div>
        </div>
        <div class="form-group"><label>${AppCommon.t("address")}</label><input id="reg-address" /></div>
        <button class="btn btn-soft" style="width:100%;" type="submit">${AppCommon.t("register")}</button>
      </form>
    `);
  },

  async quickLogin(email, password) {
    try {
      const res = await AppCommon.api("/api/auth/login", { method: "POST", body: { email, password } });
      AppCommon.setAuth(res.token, res.user);
      AppCommon.toast(`مرحباً ${res.user.name}`);
      this.closeModal();
      await this.refreshAll();
    } catch (e) {
      AppCommon.toast(e.message, "error");
    }
  },

  async submitLogin(e) {
    e.preventDefault();
    await this.quickLogin(
      document.getElementById("login-email").value,
      document.getElementById("login-pass").value
    );
  },

  async submitRegister(e) {
    e.preventDefault();
    try {
      const res = await AppCommon.api("/api/auth/register", {
        method: "POST",
        body: {
          name: document.getElementById("reg-name").value,
          phone: document.getElementById("reg-phone").value,
          email: document.getElementById("reg-email").value,
          password: document.getElementById("reg-pass").value,
          address: document.getElementById("reg-address").value,
        },
      });
      AppCommon.setAuth(res.token, res.user);
      AppCommon.toast(`مرحباً ${res.user.name}`);
      this.closeModal();
      await this.refreshAll();
    } catch (err) {
      AppCommon.toast(err.message, "error");
    }
  },

  async openCheckoutModal() {
    const user = AppCommon.getUser() || {};
    const s = this.settings || {};
    const cart = AppCommon.getCart();
    const subtotal = cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
    this.toggleCart(false);

    const imadaOptions = this.deliveryZones
      .map((z) => {
        const label = AppCommon.pick(z, "name");
        const modeTag =
          z.pricing_mode === "distance" && s.enable_distance_pricing
            ? `(${Number(z.per_km_rate || s.delivery_per_km_rate || 0.6).toFixed(3)} / كم)`
            : `(${AppCommon.formatPrice(z.fixed_fee, s)})`;
        return `<option value="${z.id}" ${this.selectedImadaId === z.id ? "selected" : ""}>${label} ${modeTag}</option>`;
      })
      .join("");

    this.openModal(`
      <h3 style="margin-top:0;">🛍️ ${AppCommon.t("checkout")}</h3>
      ${s.enable_mornag_zones ? `<div style="padding:8px 12px;border-radius:10px;background:#ecfdf5;color:#065f46;font-size:0.84rem;font-weight:700;margin-bottom:10px;">🚚 التوصيل في معتمدية مرناق حسب العمادة (السعر قار)</div>` : ""}
      <form onsubmit="StoreApp.submitOrder(event)">
        <div class="form-group"><label>${AppCommon.t("customerName")}</label><input id="ord-name" value="${user.name || ""}" required /></div>
        <div class="form-group"><label>${AppCommon.t("phone")}</label><input id="ord-phone" value="${user.phone || ""}" required /></div>
        ${
          s.enable_mornag_zones
            ? `<div class="form-group">
                <label>العمادة (معتمدية مرناق)</label>
                <select id="ord-imada" onchange="StoreApp.selectedImadaId=Number(this.value);StoreApp.refreshCheckoutQuote();">${imadaOptions}</select>
              </div>`
            : ""
        }
        ${
          s.enable_gps_location
            ? `<div class="form-group">
                <label>الموقع الجغرافي (جهاز تحديد الموقع GPS)</label>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  <button type="button" class="btn btn-sm btn-soft" onclick="StoreApp.detectCheckoutGps()">📍 تحديد موقعي الآن (GPS)</button>
                  <span id="ord-gps-status" style="font-size:0.8rem;color:var(--muted);">
                    ${this.customerLat ? `✅ ${this.customerLat.toFixed(4)}, ${this.customerLng.toFixed(4)}` : "اختياري — أو اكتب العنوان بالأسفل"}
                  </span>
                </div>
              </div>`
            : ""
        }
        <div class="form-group"><label>${AppCommon.t("address")}</label><input id="ord-addr" value="${user.address || ""}" placeholder="الشارع، الحي، علامة قريبة..." required /></div>
        <div class="form-group"><label>${AppCommon.t("notes")}</label><textarea id="ord-notes" rows="2"></textarea></div>

        <div id="ord-quote-box" style="padding:12px;border-radius:10px;background:#f8fafc;border:1px solid var(--border);margin-bottom:12px;font-size:0.9rem;">
          <div style="display:flex;justify-content:space-between;"><span>${AppCommon.t("subtotal")}:</span><strong>${AppCommon.formatPrice(subtotal, s)}</strong></div>
          <div style="display:flex;justify-content:space-between;margin-top:4px;"><span>${AppCommon.t("deliveryFee")}:</span><strong id="ord-quote-fee">...</strong></div>
          <div style="display:flex;justify-content:space-between;margin-top:6px;padding-top:6px;border-top:1px solid var(--border);font-size:1.05rem;"><span>${AppCommon.t("total")}:</span><strong id="ord-quote-total" style="color:var(--primary-dark);">...</strong></div>
          <div id="ord-quote-note" style="font-size:0.78rem;color:var(--muted);margin-top:4px;"></div>
        </div>

        ${s.enable_phone_confirmation ? `<div style="padding:9px 12px;border-radius:10px;background:#fef3c7;color:#92400e;font-size:0.82rem;font-weight:700;margin-bottom:12px;">📞 سيتم تأكيد طلبيتك عبر الهاتف بعد إرسال الطلب مباشرة.</div>` : ""}
        <div style="display:flex;gap:10px;">
          <button class="btn btn-primary" style="flex:1;" type="submit">${AppCommon.t("placeOrder")}</button>
          <button class="btn" type="button" onclick="StoreApp.closeModal()">${AppCommon.t("cancel")}</button>
        </div>
      </form>
    `);
    await this.refreshCheckoutQuote();
  },

  detectCheckoutGps() {
    if (!navigator.geolocation) {
      AppCommon.toast("المتصفح لا يدعم تحديد الموقع", "error");
      return;
    }
    const statusEl = document.getElementById("ord-gps-status");
    if (statusEl) statusEl.textContent = "⏳ جاري تحديد الموقع...";
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        this.customerLat = pos.coords.latitude;
        this.customerLng = pos.coords.longitude;
        if (statusEl) {
          statusEl.textContent = `✅ تم تحديد الموقع (${this.customerLat.toFixed(4)}, ${this.customerLng.toFixed(4)})`;
        }
        await this.refreshCheckoutQuote();
      },
      () => {
        if (statusEl) statusEl.textContent = "⚠️ تعذر تحديد الموقع، يمكنك كتابة العنوان يدوياً";
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  },

  async refreshCheckoutQuote() {
    const cart = AppCommon.getCart();
    const subtotal = cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const s = this.settings || {};
    try {
      const q = await AppCommon.api("/api/delivery/quote", {
        method: "POST",
        body: {
          imada_id: s.enable_mornag_zones ? this.selectedImadaId : null,
          subtotal,
          lat: s.enable_gps_location ? this.customerLat : null,
          lng: s.enable_gps_location ? this.customerLng : null,
        },
      });
      this.liveQuote = q;
      const feeEl = document.getElementById("ord-quote-fee");
      const totEl = document.getElementById("ord-quote-total");
      const noteEl = document.getElementById("ord-quote-note");
      if (feeEl) feeEl.textContent = q.delivery_fee === 0 ? AppCommon.t("freeDelivery") : AppCommon.formatPrice(q.delivery_fee, s);
      if (totEl) totEl.textContent = AppCommon.formatPrice(subtotal + q.delivery_fee, s);
      if (noteEl) {
        noteEl.textContent =
          q.mode === "distance" && q.distance_km
            ? `احتساب حسب المسافة (${q.distance_km} كم × ${Number(s.delivery_per_km_rate || 0.6).toFixed(3)} د.ت/كم) — السعر قار`
            : "سعر التوصيل قار ومعتمد من الإدارة";
      }
    } catch {}
  },

  async submitOrder(e) {
    e.preventDefault();
    const cart = AppCommon.getCart();
    if (!cart.length) return;
    const s = this.settings || {};
    try {
      const res = await AppCommon.api("/api/orders", {
        method: "POST",
        body: {
          customer_name: document.getElementById("ord-name").value,
          customer_phone: document.getElementById("ord-phone").value,
          customer_address: document.getElementById("ord-addr").value,
          notes: document.getElementById("ord-notes").value,
          imada_id: s.enable_mornag_zones ? this.selectedImadaId : null,
          customer_lat: s.enable_gps_location ? this.customerLat : null,
          customer_lng: s.enable_gps_location ? this.customerLng : null,
          items: cart.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
        },
      });
      AppCommon.saveCart([]);
      localStorage.setItem("fm_last_order", res.order.order_number);
      this.closeModal();
      await this.refreshAll();
      this.openModal(`
        <div style="text-align:center;padding:12px;">
          <div style="font-size:3rem;">🎉</div>
          <h3>${AppCommon.t("orderSuccess")}</h3>
          <p>${AppCommon.t("orderNumber")}: <strong>${res.order.order_number}</strong></p>
          ${res.order.imada_name_ar ? `<p>العمادة: <strong>${AppCommon.pick(res.order, "imada_name")}</strong></p>` : ""}
          <p>${AppCommon.t("deliveryFee")}: <strong>${AppCommon.formatPrice(res.order.delivery_fee, s)}</strong></p>
          <p>${AppCommon.t("total")}: <strong>${AppCommon.formatPrice(res.order.total, s)}</strong></p>
          ${
            s.enable_phone_confirmation
              ? `<div style="padding:10px;border-radius:10px;background:#fef3c7;color:#92400e;font-size:0.86rem;font-weight:700;margin:10px 0;">
                  📞 سيتم الاتصال بك على <strong>${res.order.customer_phone}</strong> لتأكيد الطلبية عبر الهاتف.
                  ${s.phone ? `<div style="margin-top:8px;"><a href="tel:${s.phone}" class="btn btn-sm btn-primary">📞 اتصل بالمتجر (${s.phone})</a></div>` : ""}
                </div>`
              : ""
          }
          <button class="btn btn-primary" onclick="StoreApp.closeModal()">OK</button>
        </div>
      `);
    } catch (err) {
      AppCommon.toast(err.message, "error");
    }
  },

  async openOrdersModal() {
    const lastOrd = localStorage.getItem("fm_last_order") || "";
    const user = AppCommon.getUser();
    let ordersHtml = "";
    if (user) {
      try {
        const res = await AppCommon.api("/api/orders/my");
        ordersHtml = res.orders.length
          ? res.orders
              .map(
                (o) => `
              <div style="padding:12px;border:1px solid var(--border);border-radius:10px;margin-bottom:10px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong>${o.order_number}</strong>
                  <span class="status-pill status-${o.status}">${AppCommon.t("status_" + o.status)}</span>
                </div>
                <div style="font-size:0.84rem;color:var(--muted);margin-top:4px;">${o.created_at} • ${AppCommon.formatPrice(o.total, this.settings)}</div>
              </div>`
              )
              .join("")
          : `<p style="color:var(--muted);">لا توجد طلبات سابقة / Aucune commande</p>`;
      } catch {}
    }

    this.openModal(`
      <h3 style="margin-top:0;">📦 ${AppCommon.t("trackOrder")}</h3>
      <div style="display:flex;gap:8px;margin-bottom:14px;">
        <input id="track-input" value="${lastOrd}" placeholder="FM-..." style="flex:1;padding:9px 12px;border:1.5px solid var(--border);border-radius:8px;" />
        <button class="btn btn-primary" onclick="StoreApp.trackOrder()">${AppCommon.t("trackOrder")}</button>
      </div>
      <div id="track-result"></div>
      ${user ? `<h4 style="margin:14px 0 8px;">${AppCommon.t("myOrders")}</h4>${ordersHtml}` : ""}
    `);
  },

  async trackOrder() {
    const num = document.getElementById("track-input").value.trim();
    if (!num) return;
    const box = document.getElementById("track-result");
    try {
      const res = await AppCommon.api(`/api/orders/track/${encodeURIComponent(num)}`);
      const o = res.order;
      box.innerHTML = `
        <div style="padding:12px;background:#f8fafc;border-radius:10px;border:1px solid var(--border);">
          <div style="display:flex;justify-content:space-between;"><strong>${o.order_number}</strong><span class="status-pill status-${o.status}">${AppCommon.t("status_" + o.status)}</span></div>
          <div style="margin-top:6px;font-size:0.88rem;">${o.customer_name} • ${AppCommon.formatPrice(o.total, this.settings)}</div>
          <ul style="margin:8px 0 0;padding-inline-start:18px;font-size:0.84rem;">
            ${o.items.map((it) => `<li>${AppCommon.getLang() === "ar" ? it.product_name_ar : it.product_name_fr} × ${it.quantity}</li>`).join("")}
          </ul>
        </div>`;
    } catch (err) {
      box.innerHTML = `<div style="color:var(--danger);font-size:0.88rem;">${err.message}</div>`;
    }
  },

  async openQrModal() {
    try {
      const info = await AppCommon.api("/api/network-info?port=" + (location.port || 8080));
      const qrSrc = `/api/qrcode?url=${encodeURIComponent(info.mobile_url)}`;
      this.openModal(`
        <div style="text-align:center;">
          <h3 style="margin-top:0;">📱 ${AppCommon.t("scanQr")}</h3>
          <p style="font-size:0.88rem;color:var(--muted);">امسح الرمز بهاتفك المتصل بنفس شبكة Wi-Fi لفتح التطبيق وتثبيته</p>
          <img src="${qrSrc}" alt="QR Code" style="width:220px;height:220px;border:1px solid var(--border);border-radius:12px;" />
          <div style="margin-top:10px;font-family:monospace;font-size:0.85rem;background:#f1f5f9;padding:8px;border-radius:8px;">${info.mobile_url}</div>
        </div>
      `);
    } catch (e) {
      AppCommon.toast(e.message, "error");
    }
  },
};

StoreApp.init();
