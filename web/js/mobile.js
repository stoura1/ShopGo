const MobileApp = {
  tab: "home",
  adminSubTab: "orders",
  settings: null,
  banners: [],
  ads: [],
  musicTracks: [],
  categories: [],
  products: [],
  selectedCat: null,
  search: "",
  page: 1,
  perPage: 20,
  totalProducts: 0,
  totalPages: 1,
  hasMore: true,
  loadingMore: false,
  _observer: null,
  _scrollBound: false,
  deferredPrompt: null,
  adminOrders: [],
  adminAnalytics: null,
  deliveryZones: [],
  selectedImadaId: null,
  customerLat: null,
  customerLng: null,
  liveQuote: null,

  async init() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      this.deferredPrompt = e;
      document.getElementById("m-install-btn").style.display = "inline-flex";
    });
    document.getElementById("m-search").addEventListener("input", (e) => {
      this.search = e.target.value.trim();
      this.page = 1;
      if (this.tab !== "home" && this.tab !== "categories") this.tab = "home";
      this.loadProducts(false).then(() => this.render());
    });
    if (!this._scrollBound) {
      this._scrollBound = true;
      const onScrollCheck = () => {
        if (this.tab !== "home" || !this.hasMore || this.loadingMore) return;
        const scrollTop = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
        const docHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
        if (window.innerHeight + scrollTop >= docHeight - 650) {
          this.loadMoreProducts();
        }
      };
      window.addEventListener("scroll", onScrollCheck, { passive: true });
      document.addEventListener("scroll", onScrollCheck, { passive: true });
    }
    await this.refresh();
  },

  async promptInstall() {
    if (!this.deferredPrompt) return;
    this.deferredPrompt.prompt();
    await this.deferredPrompt.userChoice;
    this.deferredPrompt = null;
    document.getElementById("m-install-btn").style.display = "none";
  },

  async refresh() {
    const [setRes, banRes, adsRes, musicRes, catRes, dzRes] = await Promise.all([
      AppCommon.api("/api/store/settings"),
      AppCommon.api("/api/banners"),
      AppCommon.api("/api/ads"),
      AppCommon.api("/api/music"),
      AppCommon.api("/api/categories"),
      AppCommon.api("/api/delivery/zones"),
    ]);
    this.settings = setRes.settings;
    this.banners = banRes.banners;
    this.ads = adsRes.ads || [];
    this.musicTracks = musicRes.tracks || [];
    this.categories = catRes.categories;
    this.deliveryZones = dzRes.zones || [];
    if (!this.selectedImadaId && this.deliveryZones.length) {
      this.selectedImadaId = this.deliveryZones[0].id;
    }
    AppCommon.applyTheme(this.settings);
    await this.loadProducts();
    const user = AppCommon.getUser();
    const isAdmin = user && user.role === "admin";
    document.getElementById("m-admin-nav").style.display = isAdmin ? "flex" : "none";
    if (isAdmin) {
      await this.loadAdminData().catch(() => {});
    }
    this.updateHeader();
    this.render();
    this.startPopupAds();
    AppCommon.initBgMusic({ tracks: this.musicTracks, settings: this.settings, mode: "mobile" });
  },

  startPopupAds() {
    AppCommon.startPopupAdScheduler({
      ads: this.ads,
      settings: this.settings,
      isModalOpen: () => document.getElementById("m-modal")?.classList.contains("open"),
      openModal: (html, opts = {}) => {
        const card = document.getElementById("m-modal-body");
        AppCommon.applyModalCardMode(card, opts);
        card.innerHTML = html;
        document.getElementById("m-modal").classList.add("open");
      },
      closeModal: () => this.closeModal(),
      appVar: "MobileApp",
    });
  },

  jumpFromAd(categoryId) {
    this.closeModal();
    this.selectedCat = categoryId;
    this.page = 1;
    this.loadProducts(false).then(() => this.setTab("home"));
  },

  async loadProducts(append = false) {
    if (!append) {
      this.page = 1;
      this.hasMore = true;
    }
    const params = new URLSearchParams();
    if (this.selectedCat) params.set("category_id", this.selectedCat);
    if (this.search) params.set("q", this.search);
    params.set("page", this.page);
    params.set("per_page", this.perPage);
    const res = await AppCommon.api(`/api/products?${params.toString()}`);
    const fetched = res.products || [];
    this.totalProducts = res.total ?? fetched.length;
    this.totalPages = res.total_pages ?? 1;

    if (append) {
      const existingIds = new Set(this.products.map((p) => p.id));
      const newOnes = fetched.filter((p) => !existingIds.has(p.id));
      this.products = this.products.concat(newOnes);
      this.hasMore = this.page < this.totalPages && fetched.length > 0;
      const grid = document.getElementById("m-products-grid");
      if (grid && newOnes.length) {
        grid.insertAdjacentHTML("beforeend", newOnes.map((p) => this.renderProductCard(p)).join(""));
      }
      this.updateInfiniteStatus();
    } else {
      this.products = fetched;
      this.hasMore = this.page < this.totalPages && fetched.length > 0;
    }
  },

  async loadMoreProducts() {
    if (this.loadingMore || !this.hasMore) return;
    this.loadingMore = true;
    this.updateInfiniteStatus();
    try {
      this.page += 1;
      await this.loadProducts(true);
    } catch {
      this.page = Math.max(1, this.page - 1);
    } finally {
      this.loadingMore = false;
      this.updateInfiniteStatus();
    }
  },

  updateInfiniteStatus() {
    const el = document.getElementById("m-infinite-sentinel");
    if (!el) return;
    const isAr = AppCommon.getLang() === "ar";
    if (this.loadingMore) {
      el.textContent = isAr ? "⏳ جاري تحميل المزيد من المنتجات..." : "⏳ Chargement des produits...";
    } else if (!this.products.length) {
      el.textContent = "";
    } else if (this.hasMore) {
      el.textContent = isAr ? "مرر للأسفل لعرض المزيد..." : "Faites défiler pour voir plus...";
    } else {
      el.textContent = isAr ? `تم عرض جميع المنتجات (${this.products.length})` : `Tous les produits affichés (${this.products.length})`;
    }
  },

  setupInfiniteScroll() {
    if (this._observer) {
      this._observer.disconnect();
      this._observer = null;
    }
    const sentinel = document.getElementById("m-infinite-sentinel");
    if (!sentinel || !("IntersectionObserver" in window)) return;
    this._observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          this.loadMoreProducts();
        }
      },
      { rootMargin: "600px 0px" }
    );
    this._observer.observe(sentinel);
    this.updateInfiniteStatus();
  },

  async loadAdminData() {
    const [ordRes, anaRes] = await Promise.all([
      AppCommon.api("/api/admin/orders"),
      AppCommon.api("/api/admin/analytics"),
    ]);
    this.adminOrders = ordRes.orders;
    this.adminAnalytics = anaRes;
  },

  toggleLang() {
    AppCommon.setLang(AppCommon.getLang() === "ar" ? "fr" : "ar");
    this.updateHeader();
    this.render();
    AppCommon.renderMusicControls();
  },

  updateHeader() {
    if (!this.settings) return;
    const s = this.settings;
    const iconEl = document.getElementById("m-brand-icon");
    if (iconEl) {
      iconEl.src = s.logo_url || "/static/icons/icon-192.png";
    }
    document.getElementById("m-store-name").textContent = AppCommon.pick(s, "store_name") || "ShopGo";
    document.getElementById("m-store-sub").textContent = AppCommon.pick(s, "announcement");
    document.getElementById("m-search").placeholder = AppCommon.uiText(s, "searchPlaceholder", "search_placeholder");
    document.querySelectorAll("[data-t]").forEach((el) => {
      el.textContent = AppCommon.t(el.getAttribute("data-t"));
    });
    const cartCount = AppCommon.getCart().reduce((s, i) => s + i.quantity, 0);
    const badgeEl = document.getElementById("m-cart-badge");
    if (badgeEl) badgeEl.textContent = cartCount;

    const user = AppCommon.getUser();
    const accLabel = document.getElementById("m-top-account-label");
    if (accLabel) {
      accLabel.textContent = user && user.name ? user.name.split(" ")[0] : AppCommon.t("account");
    }
    const topCartBtn = document.getElementById("m-top-cart-btn");
    const topAccBtn = document.getElementById("m-top-account-btn");
    if (topCartBtn) topCartBtn.classList.toggle("active", this.tab === "cart");
    if (topAccBtn) topAccBtn.classList.toggle("active", this.tab === "account");

    this.updateBottomNav(cartCount);
  },

  updateBottomNav(cartCount) {
    const navCfg = AppCommon.getMobileNavConfig(this.settings);
    const lang = AppCommon.getLang();
    for (const k of AppCommon.MOBILE_NAV_KEYS) {
      const cfg = navCfg[k];
      const lblEl = document.querySelector(`[data-nav-label="${k}"]`);
      if (lblEl) {
        lblEl.textContent = lang === "fr" ? (cfg.label_fr || cfg.label_ar) : (cfg.label_ar || cfg.label_fr);
      }
      const icoEl = document.querySelector(`[data-nav-icon="${k}"]`);
      if (icoEl) {
        const sizePx = k === "home" ? 30 : 28;
        icoEl.innerHTML = AppCommon.renderMobileNavIcon(cfg.icon, k, sizePx);
      }
    }
    const navBadge = document.getElementById("m-nav-cart-badge");
    if (navBadge) {
      navBadge.textContent = cartCount;
      navBadge.style.display = cartCount > 0 ? "inline-grid" : "none";
    }
  },

  setTab(tab) {
    this.tab = tab;
    document.querySelectorAll(".mobile-nav-item").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    const topCartBtn = document.getElementById("m-top-cart-btn");
    const topAccBtn = document.getElementById("m-top-account-btn");
    if (topCartBtn) topCartBtn.classList.toggle("active", tab === "cart");
    if (topAccBtn) topAccBtn.classList.toggle("active", tab === "account");
    this.render();
  },

  render() {
    this.updateHeader();
    const searchWrap = document.getElementById("m-search-wrap");
    if (searchWrap) {
      searchWrap.style.display = (this.tab === "home" || this.tab === "categories") ? "block" : "none";
    }
    const box = document.getElementById("m-content");
    if (this.tab === "home") {
      box.innerHTML = this.renderHome();
      this.setupInfiniteScroll();
    } else if (this.tab === "categories") box.innerHTML = this.renderCategories();
    else if (this.tab === "cart") { box.innerHTML = this.renderCart(); this.refreshMobileQuote(); }
    else if (this.tab === "orders") this.renderOrders(box);
    else if (this.tab === "admin") box.innerHTML = this.renderAdmin();
    else if (this.tab === "account") box.innerHTML = this.renderAccount();
  },

  renderProductCard(p) {
    const cart = AppCommon.getCart();
    const inCart = cart.find((i) => i.product_id === p.id);
    const hasDisc = p.discount_price !== null && p.discount_price < p.price;
    const price = hasDisc ? p.discount_price : p.price;
    return `
      <div class="mobile-product-card">
        <div class="mobile-product-img-wrap" onclick="MobileApp.openProductModal(${p.id})">
          <img src="${p.image_url || "/uploads/products/tomatoes.png"}" alt="${AppCommon.pick(p, "name")}" loading="lazy" />
          ${hasDisc ? `<span class="discount-tag" style="font-size:0.72rem;padding:3px 7px;">-${Math.round(((p.price - p.discount_price) / p.price) * 100)}%</span>` : ""}
        </div>
        <div class="mobile-product-body">
          <div class="mobile-product-title" onclick="MobileApp.openProductModal(${p.id})">${AppCommon.pick(p, "name")}</div>
          <div style="font-size:0.78rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${AppCommon.pick(p, "unit")}</div>
          <div style="margin-top:auto;display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;padding-top:2px;">
            <strong style="color:var(--primary-dark);font-size:1rem;">${AppCommon.formatPrice(price, this.settings)}</strong>
            ${hasDisc ? `<small style="text-decoration:line-through;color:var(--muted);font-size:0.78rem;">${AppCommon.formatPrice(p.price, this.settings)}</small>` : ""}
          </div>
          ${
            p.stock <= 0
              ? `<button class="btn btn-sm" style="margin-top:4px;padding:8px;font-size:0.84rem;width:100%;" disabled>${AppCommon.t("outOfStock")}</button>`
              : inCart
              ? `<div class="qty-stepper" style="margin-top:4px;"><button onclick="MobileApp.qty(${p.id},-1)">-</button><span>${inCart.quantity}</span><button onclick="MobileApp.qty(${p.id},1)">+</button></div>`
              : `<button class="btn btn-primary" style="margin-top:4px;padding:8px 10px;font-size:0.86rem;width:100%;border-radius:10px;" onclick="MobileApp.add(${p.id})">+ ${AppCommon.uiText(this.settings, "addToCart", "add_to_cart_label")}</button>`
          }
        </div>
      </div>`;
  },

  openProductModal(pid) {
    const p = this.products.find((x) => x.id === pid);
    if (!p) return;
    const hasDisc = p.discount_price !== null && p.discount_price < p.price;
    const finalPrice = hasDisc ? p.discount_price : p.price;
    document.getElementById("m-modal-body").innerHTML = `
      <div>
        <div style="width:100%;aspect-ratio:1/1;background:#f8fafc;border-radius:14px;overflow:hidden;border:1px solid var(--border);">
          <img src="${p.image_url || "/uploads/products/tomatoes.png"}" style="width:100%;height:100%;object-fit:cover;display:block;" alt="${AppCommon.pick(p, "name")}" />
        </div>
        <h3 style="margin:12px 0 4px;">${AppCommon.pick(p, "name")}</h3>
        <div style="font-size:0.84rem;color:var(--muted);margin-bottom:8px;">${AppCommon.pick(p, "description") || AppCommon.pick(p, "unit")}</div>
        <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:12px;">
          <strong style="font-size:1.25rem;color:var(--primary-dark);">${AppCommon.formatPrice(finalPrice, this.settings)}</strong>
          ${hasDisc ? `<span style="text-decoration:line-through;color:var(--muted);">${AppCommon.formatPrice(p.price, this.settings)}</span>` : ""}
        </div>
        <div style="display:flex;gap:8px;">
          ${
            p.stock > 0
              ? `<button class="btn btn-primary" style="flex:1;" onclick="MobileApp.add(${p.id});MobileApp.closeModal();">+ ${AppCommon.uiText(this.settings, "addToCart", "add_to_cart_label")}</button>`
              : `<button class="btn" style="flex:1;" disabled>${AppCommon.t("outOfStock")}</button>`
          }
          <button class="btn" onclick="MobileApp.closeModal()">✕</button>
        </div>
      </div>`;
    document.getElementById("m-modal").classList.add("open");
  },

  renderHome() {
    const bannersHtml = this.banners
      .map(
        (b) => `
      <div class="banner-card" style="background:${b.bg_gradient};padding:0.9rem;min-height:6.2rem;margin-bottom:0.6rem;max-width:100%;border-radius:1rem;" onclick="MobileApp.selectedCat=${b.link_category_id || "null"};MobileApp.loadProducts(false).then(()=>MobileApp.render());">
        <div style="min-width:0;flex:1;">
          <span class="banner-badge" style="font-size:0.75rem;">${AppCommon.pick(b, "badge")}</span>
          <h3 style="margin:0 0 0.25rem;font-size:1.05rem;">${AppCommon.pick(b, "title")}</h3>
          <p style="font-size:0.8rem;margin:0;">${AppCommon.pick(b, "subtitle")}</p>
        </div>
        ${b.image_url ? `<img src="${b.image_url}" style="width:4.5rem;height:4.5rem;border-radius:0.75rem;object-fit:cover;flex-shrink:0;" />` : ""}
      </div>`
      )
      .join("");

    const catsHtml = `
      <div class="categories-row">
        <button class="cat-pill ${this.selectedCat === null ? "active" : ""}" onclick="MobileApp.selectedCat=null;MobileApp.loadProducts(false).then(()=>MobileApp.render())">🛒 ${AppCommon.t("all")}</button>
        ${this.categories
          .map(
            (c) => `<button class="cat-pill ${this.selectedCat === c.id ? "active" : ""}" onclick="MobileApp.selectedCat=${c.id};MobileApp.loadProducts(false).then(()=>MobileApp.render())">${c.icon} ${AppCommon.pick(c, "name")}</button>`
          )
          .join("")}
      </div>`;

    return `
      ${bannersHtml}
      ${catsHtml}
      <div id="m-products-grid" class="mobile-products-grid">
        ${this.products.map((p) => this.renderProductCard(p)).join("")}
      </div>
      <div id="m-infinite-sentinel" class="infinite-scroll-status"></div>
    `;
  },

  showQr(pid, code) {
    document.getElementById("m-modal-body").innerHTML = `
      <div style="text-align:center;">
        <h3 style="margin-top:0;">📷 الرمز الشريطي / QR CODE</h3>
        <img src="/api/products/${pid}/qrcode" style="width:190px;height:190px;border:1px solid var(--border);border-radius:12px;" />
        <div style="margin-top:8px;font-family:monospace;font-weight:800;">${code}</div>
        <button class="btn btn-primary" style="margin-top:12px;" onclick="MobileApp.closeModal()">OK</button>
      </div>`;
    document.getElementById("m-modal").classList.add("open");
  },

  renderCategories() {
    return `
      <h3 style="margin:6px 0 12px;">🗂️ ${AppCommon.t("categories")}</h3>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        ${this.categories
          .map(
            (c) => `
          <div style="background:${c.color};border-radius:16px;padding:16px;cursor:pointer;" onclick="MobileApp.selectedCat=${c.id};MobileApp.tab='home';MobileApp.loadProducts(false).then(()=>MobileApp.render());">
            <div style="font-size:2rem;">${c.icon}</div>
            <div style="font-weight:800;margin-top:6px;">${AppCommon.pick(c, "name")}</div>
            <div style="font-size:0.78rem;color:#334155;">${c.product_count} منتج</div>
          </div>`
          )
          .join("")}
      </div>
    `;
  },

  add(pid) {
    const p = this.products.find((x) => x.id === pid);
    if (!p) return;
    const cart = AppCommon.getCart();
    const ex = cart.find((i) => i.product_id === pid);
    if (ex) ex.quantity += 1;
    else
      cart.push({
        product_id: p.id,
        name_ar: p.name_ar,
        name_fr: p.name_fr,
        image_url: p.image_url,
        price: p.discount_price ?? p.price,
        stock: p.stock,
        quantity: 1,
      });
    AppCommon.saveCart(cart);
    this.render();
  },

  qty(pid, d) {
    let cart = AppCommon.getCart();
    const item = cart.find((i) => i.product_id === pid);
    if (!item) return;
    item.quantity += d;
    if (item.quantity <= 0) cart = cart.filter((i) => i.product_id !== pid);
    AppCommon.saveCart(cart);
    this.render();
  },

  renderCart() {
    const cart = AppCommon.getCart();
    if (!cart.length) {
      return `<div style="text-align:center;padding:50px 16px;color:var(--muted);">🛍️ ${AppCommon.t("emptyCart")}</div>`;
    }
    const s = this.settings || {};
    const sub = cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const dfee = this.liveQuote ? this.liveQuote.delivery_fee : (s.free_delivery_threshold > 0 && sub >= s.free_delivery_threshold ? 0 : s.delivery_fee);
    const tot = sub + dfee;
    const user = AppCommon.getUser() || {};
    const imadaOptions = this.deliveryZones
      .map((z) => {
        const modeTag = z.pricing_mode === "distance" && s.enable_distance_pricing
          ? `(${Number(z.per_km_rate || s.delivery_per_km_rate || 0.6).toFixed(3)}/كم)`
          : `(${AppCommon.formatPrice(z.fixed_fee, s)})`;
        return `<option value="${z.id}" ${this.selectedImadaId === z.id ? "selected" : ""}>${AppCommon.pick(z, "name")} ${modeTag}</option>`;
      })
      .join("");

    return `
      <h3 style="margin:6px 0 12px;">🛍️ ${AppCommon.t("cart")}</h3>
      ${cart
        .map(
          (i) => `
        <div style="background:#fff;border-radius:14px;padding:10px;border:1px solid var(--border);display:flex;align-items:center;gap:10px;margin-bottom:8px;">
          <img src="${i.image_url || "/uploads/products/tomatoes.png"}" style="width:52px;height:52px;border-radius:10px;object-fit:cover;" />
          <div style="flex:1;">
            <div style="font-weight:700;font-size:0.88rem;">${AppCommon.pick(i, "name")}</div>
            <div style="color:var(--primary-dark);font-weight:700;font-size:0.82rem;">${AppCommon.formatPrice(i.price, s)}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button class="btn btn-sm" onclick="MobileApp.qty(${i.product_id},-1)">-</button>
            <strong>${i.quantity}</strong>
            <button class="btn btn-sm" onclick="MobileApp.qty(${i.product_id},1)">+</button>
          </div>
        </div>`
        )
        .join("")}
      <div style="background:#fff;border-radius:14px;padding:14px;border:1px solid var(--border);margin-top:12px;">
        <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>${AppCommon.t("subtotal")}</span><strong>${AppCommon.formatPrice(sub, s)}</strong></div>
        <div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span>${AppCommon.t("deliveryFee")}</span><strong id="m-quote-fee">${dfee === 0 ? AppCommon.t("freeDelivery") : AppCommon.formatPrice(dfee, s)}</strong></div>
        <div style="display:flex;justify-content:space-between;font-size:1.1rem;border-top:1px solid var(--border);padding-top:8px;"><span>${AppCommon.t("total")}</span><strong id="m-quote-total" style="color:var(--primary-dark);">${AppCommon.formatPrice(tot, s)}</strong></div>
        <div id="m-quote-note" style="font-size:0.75rem;color:var(--muted);margin-top:4px;"></div>
      </div>
      <form onsubmit="MobileApp.placeOrder(event)" style="background:#fff;border-radius:14px;padding:14px;border:1px solid var(--border);margin-top:12px;">
        ${s.enable_mornag_zones ? `<div style="font-size:0.8rem;font-weight:700;color:#065f46;margin-bottom:8px;">🚚 التوصيل في معتمدية مرناق (14 عمادة) — السعر قار</div>` : ""}
        <div class="form-group"><label>${AppCommon.t("customerName")}</label><input id="mo-name" value="${user.name || ""}" required /></div>
        <div class="form-group"><label>${AppCommon.t("phone")}</label><input id="mo-phone" value="${user.phone || ""}" required /></div>
        ${
          s.enable_mornag_zones
            ? `<div class="form-group"><label>العمادة (مرناق)</label><select id="mo-imada" onchange="MobileApp.selectedImadaId=Number(this.value);MobileApp.refreshMobileQuote();">${imadaOptions}</select></div>`
            : ""
        }
        ${
          s.enable_gps_location
            ? `<div class="form-group">
                <label>الموقع الجغرافي GPS (اختياري عند كتابة العنوان)</label>
                <div style="display:flex;gap:8px;align-items:center;">
                  <button type="button" class="btn btn-sm btn-soft" style="flex:1;" onclick="MobileApp.detectGps()">📍 تحديد موقعي عبر GPS</button>
                  ${this.customerLat ? `<button type="button" class="btn btn-sm" onclick="MobileApp.clearGps()">✕ مسح</button>` : ""}
                </div>
                <div id="m-gps-status" style="font-size:0.76rem;color:var(--muted);margin-top:4px;">
                  ${this.customerLat ? `✅ تم تحديد الموقع (${this.customerLat.toFixed(4)}, ${this.customerLng.toFixed(4)}) — العنوان بالأسفل اختياري` : "اختياري — إذا حددت الموقع عبر GPS يصبح العنوان اختيارياً"}
                </div>
              </div>`
            : ""
        }
        <div class="form-group">
          <label>${AppCommon.t("address")} ${s.enable_gps_location ? '<span style="font-weight:500;color:var(--muted);">(اختياري إذا تم تحديد GPS)</span>' : ""}</label>
          <input id="mo-addr" value="${user.address || ""}" placeholder="اختياري مع GPS — أو اكتب العنوان يدوياً" />
        </div>
        ${s.enable_phone_confirmation ? `<div style="font-size:0.78rem;background:#fef3c7;color:#92400e;padding:8px;border-radius:10px;font-weight:700;margin-bottom:10px;">📞 سيتم تأكيد الطلبية عبر الهاتف بعد الإرسال.</div>` : ""}
        <button class="btn btn-primary" style="width:100%;padding:12px;" type="submit">${AppCommon.t("placeOrder")}</button>
      </form>
    `;
  },

  detectGps() {
    if (!navigator.geolocation) return;
    const el = document.getElementById("m-gps-status");
    if (el) el.textContent = "⏳ جاري تحديد الموقع...";
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        this.customerLat = pos.coords.latitude;
        this.customerLng = pos.coords.longitude;
        if (el) el.textContent = `✅ تم تحديد الموقع (${this.customerLat.toFixed(4)}, ${this.customerLng.toFixed(4)}) — العنوان بالأسفل اختياري`;
        await this.refreshMobileQuote();
      },
      () => { if (el) el.textContent = "⚠️ تعذر تحديد الموقع، يمكنك كتابة العنوان يدوياً"; },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  },

  clearGps() {
    this.customerLat = null;
    this.customerLng = null;
    this.render();
  },

  async refreshMobileQuote() {
    const cart = AppCommon.getCart();
    if (!cart.length) return;
    const sub = cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const s = this.settings || {};
    try {
      const q = await AppCommon.api("/api/delivery/quote", {
        method: "POST",
        body: {
          imada_id: s.enable_mornag_zones ? this.selectedImadaId : null,
          subtotal: sub,
          lat: s.enable_gps_location ? this.customerLat : null,
          lng: s.enable_gps_location ? this.customerLng : null,
        },
      });
      this.liveQuote = q;
      const feeEl = document.getElementById("m-quote-fee");
      const totEl = document.getElementById("m-quote-total");
      const noteEl = document.getElementById("m-quote-note");
      if (feeEl) feeEl.textContent = q.delivery_fee === 0 ? AppCommon.t("freeDelivery") : AppCommon.formatPrice(q.delivery_fee, s);
      if (totEl) totEl.textContent = AppCommon.formatPrice(sub + q.delivery_fee, s);
      if (noteEl) {
        noteEl.textContent = q.mode === "distance" && q.distance_km
          ? `المسافة ${q.distance_km} كم × ${Number(s.delivery_per_km_rate || 0.6).toFixed(3)} د.ت/كم`
          : "السعر قار ومعتمد";
      }
    } catch {}
  },

  async placeOrder(e) {
    e.preventDefault();
    const cart = AppCommon.getCart();
    const s = this.settings || {};
    const addr = (document.getElementById("mo-addr").value || "").trim();
    const hasGps = Boolean(s.enable_gps_location && this.customerLat !== null && this.customerLng !== null);
    if (addr.length < 2 && !hasGps) {
      AppCommon.toast("يرجى إدخال عنوان التوصيل أو تحديد موقعك عبر GPS", "error");
      document.getElementById("mo-addr").focus();
      return;
    }
    try {
      const res = await AppCommon.api("/api/orders", {
        method: "POST",
        body: {
          customer_name: document.getElementById("mo-name").value,
          customer_phone: document.getElementById("mo-phone").value,
          customer_address: addr,
          imada_id: s.enable_mornag_zones ? this.selectedImadaId : null,
          customer_lat: hasGps ? this.customerLat : null,
          customer_lng: hasGps ? this.customerLng : null,
          items: cart.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
        },
      });
      AppCommon.saveCart([]);
      localStorage.setItem("fm_last_order", res.order.order_number);
      this.setTab("orders");
      await this.refresh();
      document.getElementById("m-modal-body").innerHTML = AppCommon.renderOrderReceipt(
        res.order,
        this.settings,
        "MobileApp.closeModal()"
      );
      document.getElementById("m-modal").classList.add("open");
    } catch (err) {
      AppCommon.toast(err.message, "error");
    }
  },

  async renderOrders(box) {
    const user = AppCommon.getUser();
    const last = localStorage.getItem("fm_last_order") || "";
    let listHtml = "";
    if (user) {
      try {
        const res = await AppCommon.api("/api/orders/my");
        listHtml = res.orders
          .map(
            (o) => `
          <div style="background:#fff;border-radius:14px;padding:12px;border:1px solid var(--border);margin-bottom:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;"><strong>${o.order_number}</strong><span class="status-pill status-${o.status}">${AppCommon.t("status_" + o.status)}</span></div>
            <div style="font-size:0.82rem;color:var(--muted);margin-top:4px;">${o.created_at} • <strong>${AppCommon.formatPrice(o.total, this.settings)}</strong></div>
            ${AppCommon.renderOrderItemsList(o, this.settings)}
          </div>`
          )
          .join("");
      } catch {}
    }
    box.innerHTML = `
      <h3 style="margin:6px 0 12px;">📦 ${AppCommon.t("orders")}</h3>
      <div style="display:flex;gap:8px;margin-bottom:12px;">
        <input id="m-track-num" value="${last}" placeholder="FM-..." style="flex:1;padding:9px;border-radius:10px;border:1px solid var(--border);" />
        <button class="btn btn-primary btn-sm" onclick="MobileApp.trackOne()">${AppCommon.t("trackOrder")}</button>
      </div>
      <div id="m-track-res"></div>
      ${listHtml}
    `;
  },

  async trackOne() {
    const num = document.getElementById("m-track-num").value.trim();
    if (!num) return;
    try {
      const res = await AppCommon.api(`/api/orders/track/${encodeURIComponent(num)}`);
      const o = res.order;
      document.getElementById("m-track-res").innerHTML = `
        <div style="background:#fff;border-radius:14px;padding:12px;border:1px solid var(--primary);margin-bottom:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;"><strong>${o.order_number}</strong><span class="status-pill status-${o.status}">${AppCommon.t("status_" + o.status)}</span></div>
          <div style="font-size:0.84rem;margin-top:6px;">${o.customer_name} • <strong>${AppCommon.formatPrice(o.total, this.settings)}</strong></div>
          ${AppCommon.renderOrderItemsList(o, this.settings)}
        </div>`;
    } catch (e) {
      AppCommon.toast(e.message, "error");
    }
  },

  renderAccount() {
    const user = AppCommon.getUser();
    const isAr = AppCommon.getLang() === "ar";
    const s = this.settings || {};
    const chev = isAr ? "‹" : "›";
    if (user) {
      const initial = (user.name || "U").trim().charAt(0).toUpperCase();
      return `
        <div style="text-align:center;font-weight:800;font-size:1.1rem;padding:0.25rem 0 0.5rem;color:#0f172a;">
          ${AppCommon.t("account")}
        </div>
        <div class="mobile-account-header">
          <div class="mobile-avatar-circle">${initial}</div>
          <div style="min-width:0;flex:1;">
            <div style="font-size:1.15rem;font-weight:800;color:#0f172a;">${user.name}</div>
            <div style="font-size:0.82rem;color:#64748b;overflow:hidden;text-overflow:ellipsis;">${user.email}</div>
          </div>
        </div>
        <div class="mobile-list-group">
          <button class="mobile-list-row" onclick="MobileApp.openProfileModal()">
            <span class="mobile-list-row-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></span>
            <span>${isAr ? "ملفي الشخصي" : "Mon profil"}</span>
            <span class="mobile-list-row-chevron">${chev}</span>
          </button>
          <button class="mobile-list-row" onclick="MobileApp.openAddressModal()">
            <span class="mobile-list-row-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg></span>
            <span>${isAr ? "إدارة العنوان" : "Gérer l'adresse"}</span>
            <span class="mobile-list-row-chevron">${chev}</span>
          </button>
          <button class="mobile-list-row" onclick="MobileApp.setTab('orders')">
            <span class="mobile-list-row-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></span>
            <span>${AppCommon.t("myOrders")}</span>
            <span class="mobile-list-row-chevron">${chev}</span>
          </button>
          ${
            user.role === "admin"
              ? `<button class="mobile-list-row" onclick="MobileApp.setTab('admin')">
                  <span class="mobile-list-row-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></span>
                  <span>${isAr ? "إدارة المتجر" : "Administration"}</span>
                  <span class="mobile-list-row-chevron">${chev}</span>
                </button>`
              : ""
          }
          <button class="mobile-list-row" onclick="MobileApp.toggleLang()">
            <span class="mobile-list-row-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg></span>
            <span>${isAr ? "التفضيلات واللغة (عربي / FR)" : "Préférence (AR / FR)"}</span>
            <span class="mobile-list-row-chevron">${chev}</span>
          </button>
          ${
            s.phone
              ? `<a class="mobile-list-row" href="tel:${s.phone}">
                  <span class="mobile-list-row-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg></span>
                  <span>${isAr ? "الدعم والمساعدة" : "Support d'aide"} (${s.phone})</span>
                  <span class="mobile-list-row-chevron">${chev}</span>
                </a>`
              : ""
          }
          <button class="mobile-list-row" onclick="AppCommon.setAuth('',null);MobileApp.refresh()">
            <span class="mobile-list-row-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg></span>
            <span>${AppCommon.t("logout")}</span>
            <span class="mobile-list-row-chevron">${chev}</span>
          </button>
        </div>`;
    }
    return `
      <div style="text-align:center;font-weight:800;font-size:1.1rem;padding:0.25rem 0 0.75rem;color:#0f172a;">
        ${AppCommon.t("login")}
      </div>
      <div style="background:#fff;border-radius:1rem;padding:1.1rem;border:1px solid #eef2f7;">
        <div style="display:flex;gap:8px;margin-bottom:14px;">
          <button class="btn btn-sm btn-dark" style="flex:1;" onclick="MobileApp.quickLogin('admin@freshmarket.com','admin123')">🔑 ${AppCommon.t("adminDemo")}</button>
          <button class="btn btn-sm btn-soft" style="flex:1;" onclick="MobileApp.quickLogin('user@freshmarket.com','user123')">🛒 ${AppCommon.t("customerDemo")}</button>
        </div>
        <form onsubmit="MobileApp.loginSubmit(event)">
          <div class="form-group"><label>${AppCommon.t("email")}</label><input id="ml-email" type="email" required /></div>
          <div class="form-group"><label>${AppCommon.t("password")}</label><input id="ml-pass" type="password" required /></div>
          <button class="btn btn-primary" style="width:100%;padding:0.75rem;" type="submit">${AppCommon.t("login")}</button>
        </form>
        <hr style="margin:1rem 0;border:none;border-top:1px solid #f1f5f9;" />
        <form onsubmit="MobileApp.registerSubmit(event)">
          <h4 style="margin:0 0 0.6rem;">${AppCommon.t("register")}</h4>
          <div class="form-group"><label>${AppCommon.t("customerName")}</label><input id="mr-name" required /></div>
          <div class="form-group"><label>${AppCommon.t("phone")}</label><input id="mr-phone" /></div>
          <div class="form-group"><label>${AppCommon.t("email")}</label><input id="mr-email" type="email" required /></div>
          <div class="form-group"><label>${AppCommon.t("password")}</label><input id="mr-pass" type="password" minlength="4" required /></div>
          <button class="btn btn-soft" style="width:100%;padding:0.75rem;" type="submit">${AppCommon.t("register")}</button>
        </form>
      </div>`;
  },

  openProfileModal() {
    const user = AppCommon.getUser();
    if (!user) return;
    document.getElementById("m-modal-body").innerHTML = `
      <h3 style="margin-top:0;">${AppCommon.getLang() === "ar" ? "ملفي الشخصي" : "Mon profil"}</h3>
      <form onsubmit="MobileApp.saveProfile(event)">
        <div class="form-group"><label>${AppCommon.t("customerName")}</label><input id="mp-u-name" value="${user.name || ""}" required /></div>
        <div class="form-group"><label>${AppCommon.t("phone")}</label><input id="mp-u-phone" value="${user.phone || ""}" /></div>
        <div style="display:flex;gap:8px;margin-top:10px;">
          <button class="btn btn-primary" style="flex:1;" type="submit">${AppCommon.t("save")}</button>
          <button class="btn" type="button" onclick="MobileApp.closeModal()">${AppCommon.t("cancel")}</button>
        </div>
      </form>`;
    document.getElementById("m-modal").classList.add("open");
  },

  openAddressModal() {
    const user = AppCommon.getUser();
    if (!user) return;
    document.getElementById("m-modal-body").innerHTML = `
      <h3 style="margin-top:0;">${AppCommon.getLang() === "ar" ? "إدارة العنوان" : "Gérer l'adresse"}</h3>
      <form onsubmit="MobileApp.saveAddress(event)">
        <div class="form-group"><label>${AppCommon.t("address")}</label><textarea id="mp-u-addr" rows="3">${user.address || ""}</textarea></div>
        <div style="display:flex;gap:8px;margin-top:10px;">
          <button class="btn btn-primary" style="flex:1;" type="submit">${AppCommon.t("save")}</button>
          <button class="btn" type="button" onclick="MobileApp.closeModal()">${AppCommon.t("cancel")}</button>
        </div>
      </form>`;
    document.getElementById("m-modal").classList.add("open");
  },

  async saveProfile(e) {
    e.preventDefault();
    try {
      const res = await AppCommon.api("/api/auth/me", {
        method: "PUT",
        body: {
          name: document.getElementById("mp-u-name").value,
          phone: document.getElementById("mp-u-phone").value,
        },
      });
      AppCommon.setAuth(AppCommon.getToken(), res.user);
      this.closeModal();
      AppCommon.toast(AppCommon.t("save"));
      this.render();
    } catch (err) {
      AppCommon.toast(err.message, "error");
    }
  },

  async saveAddress(e) {
    e.preventDefault();
    try {
      const res = await AppCommon.api("/api/auth/me", {
        method: "PUT",
        body: { address: document.getElementById("mp-u-addr").value },
      });
      AppCommon.setAuth(AppCommon.getToken(), res.user);
      this.closeModal();
      AppCommon.toast(AppCommon.t("save"));
      this.render();
    } catch (err) {
      AppCommon.toast(err.message, "error");
    }
  },

  async registerSubmit(e) {
    e.preventDefault();
    try {
      const res = await AppCommon.api("/api/auth/register", {
        method: "POST",
        body: {
          name: document.getElementById("mr-name").value,
          phone: document.getElementById("mr-phone").value,
          email: document.getElementById("mr-email").value,
          password: document.getElementById("mr-pass").value,
        },
      });
      AppCommon.setAuth(res.token, res.user);
      AppCommon.toast(`مرحباً ${res.user.name}`);
      await this.refresh();
    } catch (err) {
      AppCommon.toast(err.message, "error");
    }
  },

  async quickLogin(email, password) {
    try {
      const res = await AppCommon.api("/api/auth/login", { method: "POST", body: { email, password } });
      AppCommon.setAuth(res.token, res.user);
      AppCommon.toast(`مرحباً ${res.user.name}`);
      await this.refresh();
    } catch (e) {
      AppCommon.toast(e.message, "error");
    }
  },

  async loginSubmit(e) {
    e.preventDefault();
    await this.quickLogin(document.getElementById("ml-email").value, document.getElementById("ml-pass").value);
  },

  // Mobile Admin Sub-View
  renderAdmin() {
    const k = this.adminAnalytics ? this.adminAnalytics.kpis : { today_revenue: 0, pending_orders: 0, low_stock_count: 0 };
    return `
      <h3 style="margin:6px 0 10px;">⚙️ إدارة المتجر من الهاتف</h3>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:12px;">
        <div class="kpi-card" style="padding:10px;"><div class="kpi-label" style="font-size:0.7rem;">مبيعات اليوم</div><div style="font-weight:800;color:var(--primary-dark);">${AppCommon.formatPrice(k.today_revenue, this.settings)}</div></div>
        <div class="kpi-card" style="padding:10px;"><div class="kpi-label" style="font-size:0.75rem;">قيد التنفيذ</div><div style="font-size:1.75rem;font-weight:900;line-height:1.15;color:var(--warning);">${k.pending_orders}</div></div>
        <div class="kpi-card" style="padding:10px;"><div class="kpi-label" style="font-size:0.7rem;">نقص مخزون</div><div style="font-weight:800;color:var(--danger);">${k.low_stock_count}</div></div>
      </div>

      <div style="display:flex;gap:6px;margin-bottom:12px;">
        <button class="btn btn-sm ${this.adminSubTab === "orders" ? "btn-primary" : ""}" onclick="MobileApp.adminSubTab='orders';MobileApp.render()">📦 الطلبات</button>
        <button class="btn btn-sm ${this.adminSubTab === "products" ? "btn-primary" : ""}" onclick="MobileApp.adminSubTab='products';MobileApp.render()">🥦 المنتجات</button>
        <button class="btn btn-sm ${this.adminSubTab === "store" ? "btn-primary" : ""}" onclick="MobileApp.adminSubTab='store';MobileApp.render()">🏪 المتجر</button>
      </div>

      ${this.adminSubTab === "orders" ? this.renderMobileAdminOrders() : ""}
      ${this.adminSubTab === "products" ? this.renderMobileAdminProducts() : ""}
      ${this.adminSubTab === "store" ? this.renderMobileAdminStore() : ""}
    `;
  },

  renderMobileAdminOrders() {
    return this.adminOrders
      .map(
        (o) => `
      <div style="background:#fff;border-radius:14px;padding:12px;border:1px solid var(--border);margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:1.1rem;font-weight:900;color:var(--primary-dark);">${o.order_number}</strong>
          <strong>${AppCommon.formatPrice(o.total, this.settings)}</strong>
        </div>
        <div style="font-size:0.8rem;color:var(--muted);margin:4px 0;">
          ${o.customer_name} • <a href="tel:${o.customer_phone}" style="color:var(--primary-dark);font-weight:700;">📞 ${o.customer_phone}</a>
          ${o.imada_name_ar ? ` • 📍 ${o.imada_name_ar}` : ""}
        </div>
        <div style="display:flex;gap:6px;margin:6px 0;">
          <button class="btn btn-sm ${o.phone_confirmed ? "btn-soft" : ""}" onclick="MobileApp.togglePhoneConfirm(${o.id})">${o.phone_confirmed ? "✅ مؤكد هاتفياً" : "📞 تأكيد هاتفي"}</button>
          ${o.customer_lat && o.customer_lng ? `<a class="btn btn-sm" target="_blank" href="https://maps.google.com/?q=${o.customer_lat},${o.customer_lng}">🗺️ GPS</a>` : ""}
        </div>
        <select onchange="MobileApp.updateOrderStatus(${o.id}, this.value)" style="width:100%;padding:7px;border-radius:10px;border:1px solid var(--border);font-weight:700;margin-top:4px;">
          ${["new", "preparing", "delivering", "completed", "cancelled"]
            .map((st) => `<option value="${st}" ${o.status === st ? "selected" : ""}>${AppCommon.t("status_" + st)}</option>`)
            .join("")}
        </select>
      </div>`
      )
      .join("");
  },

  async updateOrderStatus(id, status) {
    await AppCommon.api(`/api/admin/orders/${id}/status`, { method: "PATCH", body: { status } });
    AppCommon.toast("تم تحديث الحالة");
    await this.loadAdminData();
    this.render();
  },

  async togglePhoneConfirm(id) {
    await AppCommon.api(`/api/admin/orders/${id}/phone-confirm`, { method: "PATCH" });
    AppCommon.toast("تم تحديث التأكيد الهاتفي");
    await this.loadAdminData();
    this.render();
  },

  renderMobileAdminProducts() {
    return `
      <button class="btn btn-primary" style="width:100%;margin-bottom:10px;" onclick="MobileApp.openQuickProductModal()">+ إضافة منتج جديد</button>
      ${this.products
        .map(
          (p) => `
        <div style="background:#fff;border-radius:14px;padding:10px;border:1px solid var(--border);display:flex;align-items:center;gap:10px;margin-bottom:8px;">
          <input type="checkbox" ${p.is_active ? "checked" : ""} title="ظهور بالرئيسية" onchange="MobileApp.toggleMobileProductActive(${p.id}, this.checked)" />
          <img src="${p.image_url}" style="width:48px;height:48px;border-radius:10px;object-fit:cover;" />
          <div style="flex:1;min-width:0;">
            <div style="font-weight:700;font-size:0.88rem;">${AppCommon.pick(p, "name")}</div>
            <div style="font-size:0.78rem;color:var(--muted);">${AppCommon.formatPrice(p.discount_price ?? p.price, this.settings)} • مخزون: ${p.stock} • ${p.is_active ? "✅ ظاهر" : "⛔ مخفي"}</div>
          </div>
          <button class="btn btn-sm" onclick="MobileApp.openQuickProductModal(${p.id})">✏️</button>
        </div>`
        )
        .join("")}
    `;
  },

  async toggleMobileProductActive(id, isActive) {
    try {
      const res = await AppCommon.api(`/api/admin/products/${id}`, {
        method: "PATCH",
        body: { is_active: isActive ? 1 : 0 },
      });
      const prod = this.products.find((x) => x.id === id);
      if (prod) prod.is_active = res.product.is_active;
      AppCommon.toast(isActive ? "سيظهر المنتج في الصفحة الرئيسية" : "تم إخفاء المنتج من الصفحة الرئيسية");
      this.render();
    } catch (e) {
      AppCommon.toast(e.message, "error");
    }
  },

  openQuickProductModal(pid = null) {
    const p = pid ? this.products.find((x) => x.id === pid) : null;
    const catOpts = this.categories.map((c) => `<option value="${c.id}" ${p && p.category_id === c.id ? "selected" : ""}>${c.icon} ${c.name_ar}</option>`).join("");
    document.getElementById("m-modal-body").innerHTML = `
      <h3 style="margin-top:0;">${p ? AppCommon.t("editProduct") : AppCommon.t("addProduct")}</h3>
      <form onsubmit="MobileApp.saveMobileProduct(event, ${p ? p.id : "null"})">
        <div class="form-group"><label>القسم</label><select id="mp-cat">${catOpts}</select></div>
        <div class="form-group"><label>الاسم (عربي)</label><input id="mp-nar" value="${p ? p.name_ar : ""}" required /></div>
        <div class="form-group"><label>Nom (FR)</label><input id="mp-nfr" value="${p ? p.name_fr : ""}" required /></div>
        <div class="form-grid">
          <div class="form-group"><label>السعر (0.000)</label><input id="mp-price" type="number" step="0.001" value="${p ? Number(p.price).toFixed(3) : ""}" required /></div>
          <div class="form-group"><label>العرض (0.000)</label><input id="mp-disc" type="number" step="0.001" value="${p && p.discount_price !== null ? Number(p.discount_price).toFixed(3) : ""}" /></div>
          <div class="form-group"><label>المخزون</label><input id="mp-stock" type="number" value="${p ? p.stock : 20}" required /></div>
        </div>
        <div class="form-group"><label>الرمز الشريطي / QR CODE</label><input id="mp-barcode" style="font-family:monospace;" value="${p ? (p.barcode || "") : ""}" placeholder="619..." /></div>
        <div class="form-group"><label>صورة</label><input id="mp-img" value="${p ? p.image_url : "/uploads/products/tomatoes.png"}" /></div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary" type="submit">${AppCommon.t("save")}</button>
          <button class="btn" type="button" onclick="MobileApp.closeModal()">${AppCommon.t("cancel")}</button>
        </div>
      </form>`;
    document.getElementById("m-modal").classList.add("open");
  },

  async saveMobileProduct(e, pid) {
    e.preventDefault();
    const d = document.getElementById("mp-disc").value.trim();
    const body = {
      category_id: Number(document.getElementById("mp-cat").value),
      name_ar: document.getElementById("mp-nar").value,
      name_fr: document.getElementById("mp-nfr").value,
      price: Number(document.getElementById("mp-price").value),
      discount_price: d ? Number(d) : null,
      stock: Number(document.getElementById("mp-stock").value),
      barcode: document.getElementById("mp-barcode").value.trim(),
      image_url: document.getElementById("mp-img").value,
      unit_ar: "1 كغ",
      unit_fr: "1 kg",
      is_active: 1,
    };
    if (pid) await AppCommon.api(`/api/admin/products/${pid}`, { method: "PUT", body });
    else await AppCommon.api("/api/admin/products", { method: "POST", body });
    this.closeModal();
    AppCommon.toast("تم الحفظ");
    await this.refresh();
  },

  renderMobileAdminStore() {
    const s = this.settings;
    const fonts = ["Cairo", "Tajawal", "Almarai", "Readex Pro", "Changa", "Segoe UI"];
    const fontOpts = fonts
      .map((f) => `<option value="${f}" ${s.font_family === f ? "selected" : ""}>${f}</option>`)
      .join("");
    const bgImagesText = AppCommon.parseBgImages(s.bg_images).join("\n");
    const navCfg = AppCommon.getMobileNavConfig(s);
    const navLabelsAr = { orders: "الطلبات", categories: "الأقسام", home: "الرئيسية", cart: "السلة", account: "حسابي" };
    const navEditorsHtml = AppCommon.MOBILE_NAV_KEYS.map((k) => {
      const item = navCfg[k];
      return `
        <div style="border:1px solid var(--border);border-radius:10px;padding:10px;margin-bottom:8px;background:#f8fafc;">
          <div style="font-weight:800;font-size:0.84rem;margin-bottom:6px;display:flex;align-items:center;gap:6px;">
            <span>${AppCommon.renderMobileNavIcon(item.icon, k, 20)}</span>
            <span>أيقونة ${navLabelsAr[k]}</span>
          </div>
          <div class="form-grid" style="gap:8px;">
            <div class="form-group" style="margin:0;"><label>الاسم (عربي)</label><input id="ms-nav-${k}-ar" value="${item.label_ar}" /></div>
            <div class="form-group" style="margin:0;"><label>Nom (FR)</label><input id="ms-nav-${k}-fr" value="${item.label_fr}" /></div>
            <div class="form-group" style="margin:0;"><label>الأيقونة (مفتاح أو Emoji أو رابط)</label><input id="ms-nav-${k}-ico" value="${item.icon}" placeholder="orders / 📦 / https://..." /></div>
          </div>
        </div>`;
    }).join("");
    return `
      <form onsubmit="MobileApp.saveMobileStore(event)" style="background:#fff;border-radius:14px;padding:14px;border:1px solid var(--border);">
        <div class="form-grid">
          <div class="form-group"><label>نوع الثيم الخلفي</label>
            <select id="ms-bgmode">
              <option value="color" ${(s.bg_mode || "color") === "color" ? "selected" : ""}>لون</option>
              <option value="image" ${s.bg_mode === "image" ? "selected" : ""}>صورة</option>
              <option value="slideshow" ${s.bg_mode === "slideshow" ? "selected" : ""}>صور متغيرة</option>
            </select>
          </div>
          <div class="form-group"><label>لون الخلفية</label><input id="ms-bgcol" value="${s.bg_color || "#f8fafc"}" /></div>
          <div class="form-group"><label>شفافية التناسق (0-0.95)</label><input id="ms-bgop" type="number" step="0.05" min="0" max="0.95" value="${s.bg_overlay_opacity ?? 0.78}" /></div>
        </div>
        <div class="form-group"><label>صورة الخلفية الثابتة (رابط)</label><input id="ms-bgimg" value="${s.bg_image_url || ""}" placeholder="/uploads/branding/..." /></div>
        <div class="form-group"><label>مجموعة صور متغيرة (رابط في كل سطر)</label><textarea id="ms-bgimgs" rows="2">${bgImagesText}</textarea></div>
        <div class="form-grid">
          <div class="form-group"><label>أيقونة الشعار</label><input id="ms-lemoji" value="${s.logo_emoji || "🛒"}" /></div>
          <div class="form-group"><label>نوع الخط (الكتابة)</label><select id="ms-font">${fontOpts}</select></div>
        </div>
        <div class="form-group"><label>صورة الشعار (رابط)</label><input id="ms-lurl" value="${s.logo_url || ""}" placeholder="اختياري" /></div>
        <div class="form-group"><label>اسم المتجر (عربي)</label><input id="ms-nar" value="${s.store_name_ar}" required /></div>
        <div class="form-group"><label>Nom (FR)</label><input id="ms-nfr" value="${s.store_name_fr}" required /></div>
        <div class="form-group"><label>الشعار اللفظي (عربي)</label><input id="ms-tar" value="${s.tagline_ar || ""}" /></div>
        <div class="form-group"><label>Slogan (FR)</label><input id="ms-tfr" value="${s.tagline_fr || ""}" /></div>
        <div class="form-group"><label>شريط الإعلان (عربي)</label><input id="ms-aar" value="${s.announcement_ar}" /></div>
        <div class="form-group"><label>Bandeau (FR)</label><input id="ms-afr" value="${s.announcement_fr || ""}" /></div>
        <div class="form-group"><label>عنوان الترحيب (عربي)</label><input id="ms-htar" value="${s.hero_title_ar || ""}" /></div>
        <div class="form-group"><label>نص زر السلة (عربي)</label><input id="ms-atcar" value="${s.add_to_cart_label_ar || "أضف للسلة"}" /></div>
        <div class="form-grid">
          <div class="form-group"><label>العملة (عربي)</label><input id="ms-car" value="${s.currency_ar || "د.ت"}" /></div>
          <div class="form-group"><label>رسوم التوصيل القارة</label><input id="ms-dfee" type="number" step="0.001" value="${Number(s.delivery_fee).toFixed(3)}" required /></div>
          <div class="form-group"><label>سعر الكم (د.ت/كم)</label><input id="ms-kmrate" type="number" step="0.001" value="${Number(s.delivery_per_km_rate ?? 0.6).toFixed(3)}" required /></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px;font-size:0.8rem;">
          <label><input id="ms-dzones" type="checkbox" ${s.enable_mornag_zones ? "checked" : ""} /> عمادات مرناق (14)</label>
          <label><input id="ms-dgps" type="checkbox" ${s.enable_gps_location ? "checked" : ""} /> تفعيل GPS</label>
          <label><input id="ms-ddist" type="checkbox" ${s.enable_distance_pricing ? "checked" : ""} /> تسعير المسافة</label>
          <label><input id="ms-dphone" type="checkbox" ${s.enable_phone_confirmation ? "checked" : ""} /> تأكيد هاتفي</label>
          <label><input id="ms-bgmusic" type="checkbox" ${Number(s.bg_music_enabled ?? 1) === 1 ? "checked" : ""} /> 🎵 موسيقى الخلفية</label>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>اللون الرئيسي</label><input id="ms-color" type="color" value="${s.primary_color || "#16a34a"}" /></div>
          <div class="form-group"><label>حالة المتجر</label>
            <select id="ms-open"><option value="1" ${s.is_open ? "selected" : ""}>مفتوح</option><option value="0" ${!s.is_open ? "selected" : ""}>مغلق</option></select>
          </div>
        </div>
        <h4 style="margin:12px 0 8px;color:var(--primary-dark);">📱 أيقونات وأسماء الشريط السفلي</h4>
        ${navEditorsHtml}
        <button class="btn btn-primary" style="width:100%;" type="submit">${AppCommon.t("save")}</button>
      </form>`;
  },

  async saveMobileStore(e) {
    e.preventDefault();
    await AppCommon.api("/api/admin/store/settings", {
      method: "PUT",
      body: {
        bg_mode: document.getElementById("ms-bgmode").value,
        bg_color: document.getElementById("ms-bgcol").value.trim(),
        bg_overlay_opacity: Number(document.getElementById("ms-bgop").value || 0.78),
        bg_image_url: document.getElementById("ms-bgimg").value.trim(),
        bg_images: JSON.stringify(AppCommon.parseBgImages(document.getElementById("ms-bgimgs").value)),
        logo_emoji: document.getElementById("ms-lemoji").value,
        logo_url: document.getElementById("ms-lurl").value.trim(),
        font_family: document.getElementById("ms-font").value,
        store_name_ar: document.getElementById("ms-nar").value,
        store_name_fr: document.getElementById("ms-nfr").value,
        tagline_ar: document.getElementById("ms-tar").value,
        tagline_fr: document.getElementById("ms-tfr").value,
        announcement_ar: document.getElementById("ms-aar").value,
        announcement_fr: document.getElementById("ms-afr").value,
        hero_title_ar: document.getElementById("ms-htar").value,
        add_to_cart_label_ar: document.getElementById("ms-atcar").value,
        currency_ar: document.getElementById("ms-car").value,
        delivery_fee: Number(document.getElementById("ms-dfee").value),
        delivery_per_km_rate: Number(document.getElementById("ms-kmrate").value),
        enable_mornag_zones: document.getElementById("ms-dzones").checked ? 1 : 0,
        enable_gps_location: document.getElementById("ms-dgps").checked ? 1 : 0,
        enable_distance_pricing: document.getElementById("ms-ddist").checked ? 1 : 0,
        enable_phone_confirmation: document.getElementById("ms-dphone").checked ? 1 : 0,
        bg_music_enabled: document.getElementById("ms-bgmusic").checked ? 1 : 0,
        primary_color: document.getElementById("ms-color").value,
        is_open: Number(document.getElementById("ms-open").value),
        mobile_nav_config: JSON.stringify(
          Object.fromEntries(
            AppCommon.MOBILE_NAV_KEYS.map((k) => [
              k,
              {
                label_ar: document.getElementById(`ms-nav-${k}-ar`).value.trim(),
                label_fr: document.getElementById(`ms-nav-${k}-fr`).value.trim(),
                icon: document.getElementById(`ms-nav-${k}-ico`).value.trim(),
              },
            ])
          )
        ),
      },
    });
    AppCommon.toast("تم التحديث");
    await this.refresh();
  },

  closeModal() {
    AppCommon.applyModalCardMode(document.getElementById("m-modal-body"), {});
    document.getElementById("m-modal").classList.remove("open");
  },
};

MobileApp.init();