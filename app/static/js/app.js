(function () {
  const API = window.StockFlowAPI;
  const UI = window.StockFlowUI;
  const Charts = window.StockFlowCharts;

  const VIEW_TITLES = {
    overview: "Overview",
    inventory: "Inventory",
    categories: "Categories",
    movements: "Stock Movements",
    suppliers: "Suppliers",
    reports: "Reports & Analytics",
    settings: "Settings",
  };

  const CATEGORY_ICONS = [
    "package", "cpu", "server", "hard-drive", "cable", "wrench", "box", "layers",
    "shield", "zap", "truck", "barcode", "circuit-board", "database", "monitor", "smartphone",
  ];

  const CATEGORY_COLORS = [
    "#8B5CF6", "#22D3EE", "#10B981", "#F59E0B", "#F43F5E", "#6366F1", "#EC4899", "#14B8A6",
  ];

  const state = {
    user: JSON.parse(document.getElementById("initial-user-data")?.textContent || "{}"),
    currentView: document.getElementById("sf-shell")?.getAttribute("data-initial-view") || "overview",
    overviewPeriod: "monthly",
    categories: [],
    suppliers: [],
    allProductsCache: [],
    inventory: { search: "", category_id: "", status: "", sort_by: "created_at", sort_dir: "desc", page: 1 },
    movements: { search: "", movement_type: "", product_id: "", start_date: "", end_date: "", page: 1, formType: "in" },
    suppliersSearch: "",
    reports: { start_date: "", end_date: "", preset: "365" },
    notifFilter: "all",
  };

  const isAdmin = () => state.user && state.user.role === "admin";
  const viewRoot = document.getElementById("view-root");
  const shellEl = document.getElementById("sf-shell");

  function syncUserUI() {
    const u = state.user;
    if (!u || !u.full_name) return;
    const initial = (u.full_name.trim()[0] || "U").toUpperCase();
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    set("sidebar-avatar", initial);
    set("topbar-avatar", initial);
    set("sidebar-user-name", u.full_name);
    set("sidebar-user-role", (u.role || "staff").toUpperCase());
    set("dropdown-user-name", u.full_name);
    set("dropdown-user-email", u.email);
    set("dropdown-user-role", (u.role || "staff").toUpperCase());
  }

  function initDateDisplay() {
    const el = document.querySelector("#topbar-date span");
    if (!el) return;
    el.textContent = new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }

  function initSidebar() {
    const saved = localStorage.getItem("sf_sidebar_collapsed");
    if (saved === "true") shellEl.classList.add("sidebar-collapsed");

    const collapseBtn = document.getElementById("sidebar-collapse-btn");
    collapseBtn?.addEventListener("click", () => {
      const collapsed = shellEl.classList.toggle("sidebar-collapsed");
      localStorage.setItem("sf_sidebar_collapsed", String(collapsed));
      collapseBtn.innerHTML = `<i data-lucide="${collapsed ? "panel-left-open" : "panel-left-close"}"></i>`;
      UI.refreshIcons();
    });

    document.getElementById("mobile-menu-btn")?.addEventListener("click", () => shellEl.classList.toggle("mobile-open"));
    document.getElementById("sidebar-backdrop")?.addEventListener("click", () => shellEl.classList.remove("mobile-open"));

    document.querySelectorAll("[data-nav]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        const target = el.getAttribute("data-nav");
        if (target) navigateTo(target);
      });
    });

    window.addEventListener("popstate", () => {
      const seg = window.location.pathname.replace(/^\//, "") || "overview";
      navigateTo(VIEW_TITLES[seg] ? seg : "overview", false);
    });
  }

  function navigateTo(view, pushHistory = true) {
    if (!VIEW_TITLES[view]) view = "overview";
    state.currentView = view;
    shellEl.classList.remove("mobile-open");

    document.querySelectorAll(".sf-nav-item").forEach((item) => {
      item.classList.toggle("active", item.getAttribute("data-nav") === view);
    });
    const titleEl = document.getElementById("topbar-title");
    if (titleEl) titleEl.textContent = VIEW_TITLES[view];

    if (pushHistory && window.location.pathname !== `/${view}`) {
      window.history.pushState({}, "", `/${view}`);
    }

    Charts.destroyAll();
    renderCurrentView();
  }

  function renderCurrentView() {
    switch (state.currentView) {
      case "overview": return renderOverview();
      case "inventory": return renderInventory();
      case "categories": return renderCategories();
      case "movements": return renderMovements();
      case "suppliers": return renderSuppliers();
      case "reports": return renderReports();
      case "settings": return renderSettings();
      default: return renderOverview();
    }
  }

  async function loadReferenceLists(force = false) {
    if (!force && state.categories.length && state.suppliers.length) return;
    const [cats, sups] = await Promise.all([API.get("/api/categories"), API.get("/api/suppliers")]);
    state.categories = cats.items || [];
    state.suppliers = sups.items || [];
  }

  async function loadAllProductsForSelect() {
    const res = await API.get("/api/products?per_page=100&sort_by=name&sort_dir=asc");
    state.allProductsCache = res.items || [];
    return state.allProductsCache;
  }

  function initGlobalSearch() {
    const input = document.getElementById("global-search-input");
    const popover = document.getElementById("global-search-results");
    if (!input || !popover) return;

    let timer = null;
    input.addEventListener("input", () => {
      const q = input.value.trim();
      clearTimeout(timer);
      if (q.length < 2) { popover.classList.add("d-none"); return; }
      timer = setTimeout(async () => {
        try {
          const data = await API.get(`/api/search?q=${encodeURIComponent(q)}`);
          renderSearchResults(data, popover);
        } catch (_err) {
          popover.classList.add("d-none");
        }
      }, 220);
    });

    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.focus();
        input.select();
      }
    });

    document.addEventListener("click", (e) => {
      if (!document.getElementById("global-search-wrap")?.contains(e.target)) {
        popover.classList.add("d-none");
      }
    });
  }

  function renderSearchResults(data, popover) {
    const { products = [], categories = [], suppliers = [], transactions = [] } = data;
    if (!(products.length + categories.length + suppliers.length + transactions.length)) {
      popover.innerHTML = `<div class="p-3 text-center sf-muted-sm">No matching SKUs, categories, suppliers, or references.</div>`;
      popover.classList.remove("d-none");
      return;
    }

    let html = "";
    if (products.length) {
      html += `<div class="sf-search-group-label">Products</div>` + products.map((p) => `
        <button type="button" class="sf-search-row" data-sr-product="${p.id}">
          <div><div style="font-weight:500;">${UI.esc(p.name)}</div><div class="sf-muted-sm mono">${UI.esc(p.sku)} · ${UI.fmtNumber(p.quantity)} units</div></div>
          ${UI.statusBadge(p.status)}
        </button>`).join("");
    }
    if (categories.length) {
      html += `<div class="sf-search-group-label">Categories</div>` + categories.map((c) => `
        <button type="button" class="sf-search-row" data-sr-category="${c.id}">
          <span>${UI.esc(c.name)}</span><span class="sf-muted-sm">${c.product_count} products</span>
        </button>`).join("");
    }
    if (suppliers.length) {
      html += `<div class="sf-search-group-label">Suppliers</div>` + suppliers.map((s) => `
        <button type="button" class="sf-search-row" data-sr-supplier="${s.id}">
          <span>${UI.esc(s.name)}</span><span class="sf-muted-sm">${UI.esc(s.contact_name || s.email)}</span>
        </button>`).join("");
    }
    if (transactions.length) {
      html += `<div class="sf-search-group-label">Transactions</div>` + transactions.map((t) => `
        <button type="button" class="sf-search-row" data-sr-tx="${UI.esc(t.reference_number)}">
          <div><div class="mono" style="font-size:12.5px;">${UI.esc(t.reference_number)}</div><div class="sf-muted-sm">${UI.esc(t.product_name)} · ${t.movement_type === "in" ? "+" : "-"}${t.quantity}</div></div>
          ${UI.movementBadge(t.movement_type)}
        </button>`).join("");
    }

    popover.innerHTML = html;
    popover.classList.remove("d-none");

    popover.querySelectorAll("[data-sr-product]").forEach((b) => b.addEventListener("click", () => { popover.classList.add("d-none"); openProductDetailDrawer(Number(b.getAttribute("data-sr-product"))); }));
    popover.querySelectorAll("[data-sr-category]").forEach((b) => b.addEventListener("click", () => { popover.classList.add("d-none"); openCategoryProductsDrawer(Number(b.getAttribute("data-sr-category"))); }));
    popover.querySelectorAll("[data-sr-supplier]").forEach((b) => b.addEventListener("click", () => { popover.classList.add("d-none"); openSupplierDetailDrawer(Number(b.getAttribute("data-sr-supplier"))); }));
    popover.querySelectorAll("[data-sr-tx]").forEach((b) => b.addEventListener("click", () => { popover.classList.add("d-none"); state.movements.search = b.getAttribute("data-sr-tx") || ""; state.movements.page = 1; navigateTo("movements"); }));
  }

  function initPopovers() {
    const notifBtn = document.getElementById("notif-toggle-btn");
    const notifPop = document.getElementById("notif-popover");
    const profBtn = document.getElementById("profile-menu-btn");
    const profPop = document.getElementById("profile-popover");

    notifBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      profPop?.classList.add("d-none");
      const open = notifPop.classList.toggle("d-none") === false;
      if (open) loadNotifications();
    });

    profBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      notifPop?.classList.add("d-none");
      profPop.classList.toggle("d-none");
    });

    document.addEventListener("click", (e) => {
      if (!notifPop?.contains(e.target) && e.target !== notifBtn) notifPop?.classList.add("d-none");
      if (!profPop?.contains(e.target) && e.target !== profBtn) profPop?.classList.add("d-none");
    });

    document.querySelectorAll("[data-notif-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.notifFilter = btn.getAttribute("data-notif-filter");
        document.querySelectorAll("[data-notif-filter]").forEach((b) => b.classList.toggle("active", b === btn));
        loadNotifications();
      });
    });

    document.getElementById("notif-mark-all-btn")?.addEventListener("click", async () => {
      try {
        await API.post("/api/notifications/read-all", {});
        updateUnreadBadge(0);
        loadNotifications();
        UI.toast("All notifications marked as read.", "success");
      } catch (err) { UI.toast(err.message, "error"); }
    });

    document.querySelectorAll("[data-profile-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        profPop.classList.add("d-none");
        navigateTo("settings");
        if (btn.getAttribute("data-profile-action") === "password") {
          setTimeout(() => document.getElementById("pw-current")?.focus(), 200);
        }
      });
    });

    document.getElementById("logout-btn")?.addEventListener("click", async () => {
      try { await API.post("/api/auth/logout", {}); } finally { window.location.href = "/login"; }
    });
  }

  function updateUnreadBadge(count) {
    const badge = document.getElementById("notif-unread-badge");
    if (!badge) return;
    if (count > 0) {
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.classList.remove("d-none");
    } else {
      badge.classList.add("d-none");
    }
  }

  async function loadNotifications() {
    const listEl = document.getElementById("notif-list");
    try {
      const qs = state.notifFilter !== "all" ? `?type=${encodeURIComponent(state.notifFilter)}` : "";
      const data = await API.get(`/api/notifications${qs}`);
      updateUnreadBadge(data.unread_count || 0);
      if (!listEl) return;

      const items = data.items || [];
      if (!items.length) {
        listEl.innerHTML = `<div class="p-4 text-center sf-muted-sm">No notifications in this view.</div>`;
        return;
      }

      listEl.innerHTML = items.map((n) => `
        <div class="sf-notif-item ${n.is_read ? "" : "unread"}" data-notif-id="${n.id}" data-notif-read="${n.is_read}" data-notif-product="${n.product_id || ""}">
          <span class="sf-notif-dot ${UI.esc(n.severity)}"></span>
          <div style="flex:1;min-width:0;">
            <div class="sf-notif-title">${UI.esc(n.title)}</div>
            <div class="sf-notif-msg">${UI.esc(n.message)}</div>
            <div class="sf-notif-time">${UI.timeAgo(n.created_at)} · ${n.is_read ? "Read" : "Unread"}</div>
          </div>
        </div>
      `).join("");

      listEl.querySelectorAll(".sf-notif-item").forEach((el) => {
        el.addEventListener("click", async () => {
          const id = Number(el.getAttribute("data-notif-id"));
          const currentlyRead = el.getAttribute("data-notif-read") === "true";
          const pid = Number(el.getAttribute("data-notif-product"));
          try {
            const res = await API.patch(`/api/notifications/${id}/read`, { is_read: !currentlyRead });
            updateUnreadBadge(res.unread_count || 0);
            loadNotifications();
            if (pid && !currentlyRead) {
              document.getElementById("notif-popover")?.classList.add("d-none");
              openProductDetailDrawer(pid);
            }
          } catch (err) { UI.toast(err.message, "error"); }
        });
      });
    } catch (_err) {
      if (listEl) listEl.innerHTML = `<div class="p-3 text-center sf-muted-sm">Failed to load notifications.</div>`;
    }
  }

  // ==================== VIEW 1: OVERVIEW ====================
  async function renderOverview() {
    viewRoot.innerHTML = UI.renderLoadingState(4);
    try {
      const data = await API.get(`/api/overview?period=${state.overviewPeriod}`);
      const k = data.kpis;
      const mc = data.movement_chart;
      const cats = data.category_distribution || [];

      const deltaHtml = (pct, invertGood = false) => {
        if (pct === 0) return `<span class="sf-delta-pill flat">0.0%</span>`;
        const isPositive = pct > 0;
        const good = invertGood ? !isPositive : isPositive;
        return `<span class="sf-delta-pill ${good ? "up" : "down"}">${isPositive ? "↑" : "↓"} ${Math.abs(pct).toFixed(1)}%</span>`;
      };

      const totalCatUnits = cats.reduce((acc, c) => acc + c.total_units, 0);

      viewRoot.innerHTML = `
        <div class="sf-section-head">
          <div>
            <h1>Operations Overview</h1>
            <p>Live warehouse stock telemetry compared against the previous 30 days.</p>
          </div>
          <div class="sf-actions-row">
            <button type="button" class="sf-btn sf-btn-secondary" id="ov-record-move-btn"><i data-lucide="arrow-left-right"></i> Record Movement</button>
            <button type="button" class="sf-btn sf-btn-primary" id="ov-add-product-btn"><i data-lucide="plus"></i> Add Product</button>
          </div>
        </div>

        <section class="sf-kpi-grid">
          <div class="sf-card sf-kpi-card">
            <div class="sf-kpi-top"><span class="sf-kpi-label">Total Products</span><span class="sf-kpi-icon violet"><i data-lucide="boxes"></i></span></div>
            <div class="sf-kpi-main">
              <div><div class="sf-kpi-value">${UI.fmtNumber(k.total_products.value)}</div><div class="sf-kpi-delta">${deltaHtml(k.total_products.change_pct)} <span class="sf-muted-sm">vs 30d ago</span></div></div>
              <div class="sf-sparkline-box"><canvas id="spark-products"></canvas></div>
            </div>
          </div>
          <div class="sf-card sf-kpi-card">
            <div class="sf-kpi-top"><span class="sf-kpi-label">Total Stock Units</span><span class="sf-kpi-icon cyan"><i data-lucide="layers"></i></span></div>
            <div class="sf-kpi-main">
              <div><div class="sf-kpi-value">${UI.fmtNumber(k.total_units.value)}</div><div class="sf-kpi-delta">${deltaHtml(k.total_units.change_pct)} <span class="sf-muted-sm">vs 30d ago</span></div></div>
              <div class="sf-sparkline-box"><canvas id="spark-units"></canvas></div>
            </div>
          </div>
          <div class="sf-card sf-kpi-card">
            <div class="sf-kpi-top"><span class="sf-kpi-label">Low Stock Items</span><span class="sf-kpi-icon warning"><i data-lucide="alert-triangle"></i></span></div>
            <div class="sf-kpi-main">
              <div><div class="sf-kpi-value">${UI.fmtNumber(k.low_stock_items.value)}</div><div class="sf-kpi-delta">${deltaHtml(k.low_stock_items.change_pct, true)} <span class="sf-muted-sm">vs 30d ago</span></div></div>
              <div class="sf-sparkline-box"><canvas id="spark-low"></canvas></div>
            </div>
          </div>
          <div class="sf-card sf-kpi-card">
            <div class="sf-kpi-top"><span class="sf-kpi-label">Inventory Value</span><span class="sf-kpi-icon success"><i data-lucide="dollar-sign"></i></span></div>
            <div class="sf-kpi-main">
              <div><div class="sf-kpi-value">${UI.fmtCurrency(k.inventory_value.value)}</div><div class="sf-kpi-delta">${deltaHtml(k.inventory_value.change_pct)} <span class="sf-muted-sm">vs 30d ago</span></div></div>
              <div class="sf-sparkline-box"><canvas id="spark-value"></canvas></div>
            </div>
          </div>
        </section>

        <section class="sf-grid-charts">
          <div class="sf-card">
            <div class="sf-card-header">
              <div><h2 class="sf-card-title">Stock In vs. Stock Out</h2><p class="sf-card-subtitle">Warehouse unit flow across ${mc.period === "weekly" ? "the past 12 weeks" : "the past 12 months"}</p></div>
              <div class="sf-segmented">
                <button type="button" class="sf-seg-btn ${mc.period === "weekly" ? "active" : ""}" data-ov-period="weekly">Weekly</button>
                <button type="button" class="sf-seg-btn ${mc.period === "monthly" ? "active" : ""}" data-ov-period="monthly">Monthly</button>
              </div>
            </div>
            <div class="sf-chart-wrap"><canvas id="ov-movement-chart"></canvas></div>
          </div>
          <div class="sf-card">
            <div class="sf-card-header">
              <div><h2 class="sf-card-title">Category Distribution</h2><p class="sf-card-subtitle">${UI.fmtNumber(totalCatUnits)} total units across ${cats.length} categories</p></div>
            </div>
            ${cats.length ? `
              <div class="sf-chart-wrap-sm"><canvas id="ov-category-doughnut"></canvas></div>
              <div class="mt-3 d-flex flex-column gap-2">
                ${cats.slice(0, 6).map((c) => `
                  <div class="d-flex align-items-center justify-content-between" style="font-size:12.5px;">
                    <span class="d-flex align-items-center gap-2"><span style="width:9px;height:9px;border-radius:99px;background:${UI.esc(c.color)};display:inline-block;"></span><span>${UI.esc(c.name)}</span></span>
                    <span class="tabular sf-muted-sm">${UI.fmtNumber(c.total_units)} units · ${UI.fmtCurrency(c.total_value)}</span>
                  </div>
                `).join("")}
              </div>
            ` : UI.renderEmptyState({ icon: "folder-kanban", title: "No categories yet", message: "Create categories to visualize stock distribution." })}
          </div>
        </section>

        <section class="sf-grid-bottom">
          <div class="sf-card">
            <div class="sf-card-header"><div><h2 class="sf-card-title">Recent Transactions</h2><p class="sf-card-subtitle">Latest immutable ledger entries</p></div><button type="button" class="sf-link-btn" id="ov-view-all-tx">View all</button></div>
            ${data.recent_transactions.length ? `<div class="sf-feed-list">${data.recent_transactions.map((tx) => `
              <div class="sf-feed-row">
                <div style="min-width:0;"><div style="font-weight:500;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${UI.esc(tx.product_name)}</div><div class="sf-muted-sm mono" style="font-size:11.5px;">${UI.esc(tx.reference_number)} · ${UI.fmtDate(tx.transaction_date)}</div></div>
                <div class="text-end flex-shrink-0">${UI.movementBadge(tx.movement_type)}<div class="tabular mt-1" style="font-size:12px;font-weight:600;color:${tx.movement_type === "in" ? "#34D399" : "#C4B5FD"};">${tx.movement_type === "in" ? "+" : "-"}${UI.fmtNumber(tx.quantity)} units</div></div>
              </div>`).join("")}</div>` : UI.renderEmptyState({ icon: "arrow-left-right", title: "No movements recorded", message: "Record incoming or outgoing movements to populate activity." })}
          </div>

          <div class="sf-card">
            <div class="sf-card-header"><div><h2 class="sf-card-title">Low-Stock Alerts</h2><p class="sf-card-subtitle">Items at or below minimum threshold</p></div><button type="button" class="sf-link-btn" id="ov-view-low-stock">Filter inventory</button></div>
            ${data.low_stock_alerts.length ? `<div class="sf-feed-list">${data.low_stock_alerts.map((p) => `
              <div class="sf-feed-row">
                <div style="min-width:0;"><div style="font-weight:500;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${UI.esc(p.name)}</div><div class="sf-muted-sm tabular">${UI.fmtNumber(p.quantity)} / min ${UI.fmtNumber(p.min_threshold)} · <span class="mono">${UI.esc(p.sku)}</span></div></div>
                <div class="d-flex align-items-center gap-2 flex-shrink-0">${UI.statusBadge(p.status)}<button type="button" class="sf-btn sf-btn-secondary sf-btn-sm" data-quick-restock="${p.id}">Restock</button></div>
              </div>`).join("")}</div>` : UI.renderEmptyState({ icon: "check-circle-2", title: "All stock levels healthy", message: "No SKUs are currently below their minimum reorder thresholds." })}
          </div>

          <div class="sf-card">
            <div class="sf-card-header"><div><h2 class="sf-card-title">Top Products</h2><p class="sf-card-subtitle">Highest valuation &amp; 30-day velocity</p></div><button type="button" class="sf-link-btn" id="ov-view-inventory">Inventory</button></div>
            ${data.top_products.length ? `<div class="sf-feed-list">${data.top_products.map((p) => `
              <div class="sf-feed-row" style="cursor:pointer;" data-open-product="${p.id}">
                <div style="min-width:0;"><div style="font-weight:500;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${UI.esc(p.name)}</div><div class="sf-muted-sm">${UI.esc(p.category_name)} · ${UI.fmtNumber(p.moved_30d)} moved (30d)</div></div>
                <div class="text-end flex-shrink-0"><div class="tabular" style="font-weight:600;font-size:13px;">${UI.fmtCurrency(p.total_value)}</div><div class="sf-muted-sm tabular">${UI.fmtNumber(p.quantity)} units</div></div>
              </div>`).join("")}</div>` : UI.renderEmptyState({ icon: "boxes", title: "No products yet", message: "Add your first product to track valuation." })}
          </div>
        </section>
      `;

      UI.refreshIcons();
      Charts.renderSparkline("spark-products", k.total_products.sparkline, "#8B5CF6");
      Charts.renderSparkline("spark-units", k.total_units.sparkline, "#22D3EE");
      Charts.renderSparkline("spark-low", k.low_stock_items.sparkline, "#F59E0B");
      Charts.renderSparkline("spark-value", k.inventory_value.sparkline, "#10B981");
      Charts.renderMovementLineChart("ov-movement-chart", mc.labels, mc.stock_in, mc.stock_out);
      if (cats.length) Charts.renderCategoryDoughnut("ov-category-doughnut", cats);

      document.querySelectorAll("[data-ov-period]").forEach((btn) => btn.addEventListener("click", () => { state.overviewPeriod = btn.getAttribute("data-ov-period"); renderOverview(); }));
      document.getElementById("ov-add-product-btn")?.addEventListener("click", () => openProductModal(null));
      document.getElementById("ov-record-move-btn")?.addEventListener("click", () => openQuickMovementModal());
      document.getElementById("ov-view-all-tx")?.addEventListener("click", () => navigateTo("movements"));
      document.getElementById("ov-view-inventory")?.addEventListener("click", () => navigateTo("inventory"));
      document.getElementById("ov-view-low-stock")?.addEventListener("click", () => { state.inventory.status = "low"; state.inventory.page = 1; navigateTo("inventory"); });
      document.querySelectorAll("[data-quick-restock]").forEach((btn) => btn.addEventListener("click", () => openQuickMovementModal(Number(btn.getAttribute("data-quick-restock")), "in")));
      document.querySelectorAll("[data-open-product]").forEach((row) => row.addEventListener("click", () => openProductDetailDrawer(Number(row.getAttribute("data-open-product")))));
    } catch (err) {
      viewRoot.innerHTML = UI.renderErrorState(err.message);
      UI.refreshIcons();
      document.getElementById("retry-view-btn")?.addEventListener("click", renderOverview);
    }
  }

  // ==================== VIEW 2: INVENTORY ====================
  async function renderInventory() {
    viewRoot.innerHTML = UI.renderLoadingState(2);
    try {
      await loadReferenceLists();
      const qs = new URLSearchParams({
        search: state.inventory.search,
        category_id: state.inventory.category_id,
        status: state.inventory.status,
        sort_by: state.inventory.sort_by,
        sort_dir: state.inventory.sort_dir,
        page: String(state.inventory.page),
        per_page: "12",
      });
      const data = await API.get(`/api/products?${qs.toString()}`);
      const items = data.items || [];
      const pag = data.pagination;
      const sortIcon = (col) => (state.inventory.sort_by !== col ? "⇅" : state.inventory.sort_dir === "asc" ? "↑" : "↓");

      viewRoot.innerHTML = `
        <div class="sf-section-head">
          <div><h1>Inventory Catalog</h1><p>Manage SKUs, pricing, reorder thresholds, and inspect stock ledgers.</p></div>
          <div class="sf-actions-row">
            <button type="button" class="sf-btn sf-btn-secondary" id="inv-move-btn"><i data-lucide="arrow-left-right"></i> Stock Movement</button>
            <button type="button" class="sf-btn sf-btn-primary" id="inv-add-btn"><i data-lucide="plus"></i> Add Product</button>
          </div>
        </div>

        <div class="sf-card">
          <div class="sf-toolbar">
            <input type="text" id="inv-search" class="sf-input sf-toolbar-search" placeholder="Search by product name, SKU, supplier..." value="${UI.esc(state.inventory.search)}" />
            <select id="inv-cat-filter" class="sf-select">
              <option value="">All Categories</option>
              ${state.categories.map((c) => `<option value="${c.id}" ${String(state.inventory.category_id) === String(c.id) ? "selected" : ""}>${UI.esc(c.name)}</option>`).join("")}
            </select>
            <select id="inv-status-filter" class="sf-select">
              <option value="">All Statuses</option>
              <option value="healthy" ${state.inventory.status === "healthy" ? "selected" : ""}>Healthy</option>
              <option value="low" ${state.inventory.status === "low" ? "selected" : ""}>Low Stock</option>
              <option value="critical" ${state.inventory.status === "critical" ? "selected" : ""}>Critical</option>
              <option value="out_of_stock" ${state.inventory.status === "out_of_stock" ? "selected" : ""}>Out of Stock</option>
            </select>
            ${(state.inventory.search || state.inventory.category_id || state.inventory.status) ? `<button type="button" class="sf-btn sf-btn-secondary sf-btn-sm" id="inv-reset-filters">Clear</button>` : ""}
          </div>

          ${items.length ? `
            <div class="sf-table-wrap">
              <table class="sf-table">
                <thead>
                  <tr>
                    <th class="sortable" data-sort="id">ID ${sortIcon("id")}</th>
                    <th class="sortable" data-sort="name">Product ${sortIcon("name")}</th>
                    <th class="sortable" data-sort="sku">SKU ${sortIcon("sku")}</th>
                    <th class="sortable" data-sort="category">Category ${sortIcon("category")}</th>
                    <th class="sortable" data-sort="unit_price">Unit Price ${sortIcon("unit_price")}</th>
                    <th class="sortable" data-sort="quantity">Stock / Min ${sortIcon("quantity")}</th>
                    <th>Status</th>
                    <th>Supplier</th>
                    <th class="sortable" data-sort="created_at">Added ${sortIcon("created_at")}</th>
                    <th class="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${items.map((p) => `
                    <tr>
                      <td class="mono sf-muted-sm">#${p.id}</td>
                      <td><button type="button" class="sf-link-btn text-start" style="color:var(--text-primary);font-weight:600;font-size:13.5px;" data-inv-view="${p.id}">${UI.esc(p.name)}</button></td>
                      <td class="mono" style="font-size:12.5px;color:var(--accent-cyan);">${UI.esc(p.sku)}</td>
                      <td>${UI.esc(p.category_name)}</td>
                      <td class="tabular">${UI.fmtCurrencyExact(p.unit_price)}</td>
                      <td class="tabular"><strong>${UI.fmtNumber(p.quantity)}</strong> <span class="sf-muted-sm">/ ${UI.fmtNumber(p.min_threshold)}</span></td>
                      <td>${UI.statusBadge(p.status)}</td>
                      <td class="sf-muted-sm">${UI.esc(p.supplier_name)}</td>
                      <td class="sf-muted-sm">${UI.fmtDate(p.created_at)}</td>
                      <td class="text-end">
                        <div class="d-inline-flex gap-1">
                          <button type="button" class="sf-icon-btn sf-icon-btn-sm" title="Inspect details" data-inv-view="${p.id}"><i data-lucide="eye"></i></button>
                          <button type="button" class="sf-icon-btn sf-icon-btn-sm" title="Record movement" data-inv-move="${p.id}"><i data-lucide="arrow-left-right"></i></button>
                          <button type="button" class="sf-icon-btn sf-icon-btn-sm" title="Edit product" data-inv-edit="${p.id}"><i data-lucide="pencil"></i></button>
                          ${isAdmin() ? `<button type="button" class="sf-icon-btn sf-icon-btn-sm sf-icon-btn-danger" title="Delete product" data-inv-del="${p.id}" data-inv-name="${UI.esc(p.name)}"><i data-lucide="trash-2"></i></button>` : ""}
                        </div>
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
            ${UI.renderPagination(pag, "data-inv-page")}
          ` : UI.renderEmptyState({ icon: "boxes", title: "No products match your filters", message: "Try adjusting your search or filter criteria, or add a new SKU to the warehouse.", ctaLabel: "Add Product", ctaId: "inv-empty-add" })}
        </div>
      `;

      UI.refreshIcons();
      let searchTimer;
      document.getElementById("inv-search")?.addEventListener("input", (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.inventory.search = e.target.value.trim(); state.inventory.page = 1; renderInventory(); }, 280); });
      document.getElementById("inv-cat-filter")?.addEventListener("change", (e) => { state.inventory.category_id = e.target.value; state.inventory.page = 1; renderInventory(); });
      document.getElementById("inv-status-filter")?.addEventListener("change", (e) => { state.inventory.status = e.target.value; state.inventory.page = 1; renderInventory(); });
      document.getElementById("inv-reset-filters")?.addEventListener("click", () => { state.inventory = { ...state.inventory, search: "", category_id: "", status: "", page: 1 }; renderInventory(); });
      document.querySelectorAll("[data-sort]").forEach((th) => th.addEventListener("click", () => {
        const col = th.getAttribute("data-sort");
        if (state.inventory.sort_by === col) state.inventory.sort_dir = state.inventory.sort_dir === "asc" ? "desc" : "asc";
        else { state.inventory.sort_by = col; state.inventory.sort_dir = "asc"; }
        renderInventory();
      }));
      document.querySelectorAll("[data-inv-page]").forEach((btn) => btn.addEventListener("click", () => { state.inventory.page = Number(btn.getAttribute("data-inv-page")); renderInventory(); }));
      document.getElementById("inv-add-btn")?.addEventListener("click", () => openProductModal(null));
      document.getElementById("inv-empty-add")?.addEventListener("click", () => openProductModal(null));
      document.getElementById("inv-move-btn")?.addEventListener("click", () => openQuickMovementModal());
      document.querySelectorAll("[data-inv-view]").forEach((btn) => btn.addEventListener("click", () => openProductDetailDrawer(Number(btn.getAttribute("data-inv-view")))));
      document.querySelectorAll("[data-inv-move]").forEach((btn) => btn.addEventListener("click", () => openQuickMovementModal(Number(btn.getAttribute("data-inv-move")), "in")));
      document.querySelectorAll("[data-inv-edit]").forEach((btn) => btn.addEventListener("click", () => { const prod = items.find((x) => x.id === Number(btn.getAttribute("data-inv-edit"))); if (prod) openProductModal(prod); }));
      document.querySelectorAll("[data-inv-del]").forEach((btn) => btn.addEventListener("click", () => {
        const id = Number(btn.getAttribute("data-inv-del"));
        const name = btn.getAttribute("data-inv-name");
        confirmDeleteModal({
          title: "Delete Product",
          message: `Are you sure you want to delete "${name}"? Products with recorded stock transactions cannot be deleted to preserve ledger integrity.`,
          onConfirm: async () => { await API.del(`/api/products/${id}`); UI.toast("Product deleted.", "success"); renderInventory(); },
        });
      }));
    } catch (err) {
      viewRoot.innerHTML = UI.renderErrorState(err.message);
      UI.refreshIcons();
      document.getElementById("retry-view-btn")?.addEventListener("click", renderInventory);
    }
  }

  async function openProductModal(product) {
    await loadReferenceLists(true);
    if (!state.categories.length || !state.suppliers.length) {
      UI.toast("Create at least one category and one supplier before adding products.", "warning");
      return;
    }
    const isEdit = Boolean(product);
    const body = UI.openModal({
      title: isEdit ? `Edit Product — ${product.sku}` : "Add New Product",
      subtitle: isEdit ? "Stock quantity is ledger-controlled and updated exclusively via stock movements." : "Opening quantity above zero is automatically logged as an incoming stock transaction.",
      html: `
        <form id="product-form" class="sf-form">
          <div id="product-form-error" class="sf-inline-alert error d-none"></div>
          <div class="sf-form-row">
            <div class="sf-field"><label for="pf-name">Product Name *</label><input id="pf-name" class="sf-input" required value="${UI.esc(product?.name || "")}" placeholder="e.g., 24-Port PoE Switch" /></div>
            <div class="sf-field"><label for="pf-sku">Unique SKU *</label><input id="pf-sku" class="sf-input mono" required value="${UI.esc(product?.sku || "")}" placeholder="e.g., NET-SW24-01" /></div>
          </div>
          <div class="sf-form-row">
            <div class="sf-field"><label for="pf-category">Category *</label><select id="pf-category" class="sf-select" required>${state.categories.map((c) => `<option value="${c.id}" ${product?.category_id === c.id ? "selected" : ""}>${UI.esc(c.name)}</option>`).join("")}</select></div>
            <div class="sf-field"><label for="pf-supplier">Supplier *</label><select id="pf-supplier" class="sf-select" required>${state.suppliers.map((s) => `<option value="${s.id}" ${product?.supplier_id === s.id ? "selected" : ""}>${UI.esc(s.name)}</option>`).join("")}</select></div>
          </div>
          <div class="sf-form-row">
            <div class="sf-field"><label for="pf-price">Unit Price (USD) *</label><input id="pf-price" type="number" step="0.01" min="0" class="sf-input tabular" required value="${product ? product.unit_price : "0.00"}" /></div>
            <div class="sf-field"><label for="pf-threshold">Minimum Threshold *</label><input id="pf-threshold" type="number" min="0" class="sf-input tabular" required value="${product ? product.min_threshold : 10}" /></div>
          </div>
          <div class="sf-field"><label for="pf-qty">${isEdit ? "Current Quantity (Locked — Use Stock Movements)" : "Opening Quantity *"}</label><input id="pf-qty" type="number" min="0" class="sf-input tabular" value="${product ? product.quantity : 0}" ${isEdit ? "disabled" : "required"} /></div>
          <div class="sf-field"><label for="pf-desc">Description</label><textarea id="pf-desc" class="sf-textarea" placeholder="Specifications, bin location, or handling notes...">${UI.esc(product?.description || "")}</textarea></div>
          <div class="sf-modal-footer"><button type="button" class="sf-btn sf-btn-secondary" id="pf-cancel">Cancel</button><button type="submit" class="sf-btn sf-btn-primary" id="pf-submit">${isEdit ? "Save Changes" : "Create Product"}</button></div>
        </form>
      `,
    });

    body.querySelector("#pf-cancel").addEventListener("click", UI.closeModal);
    body.querySelector("#product-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = body.querySelector("#product-form-error");
      errBox.classList.add("d-none");
      const payload = {
        name: body.querySelector("#pf-name").value.trim(),
        sku: body.querySelector("#pf-sku").value.trim().toUpperCase(),
        category_id: Number(body.querySelector("#pf-category").value),
        supplier_id: Number(body.querySelector("#pf-supplier").value),
        unit_price: body.querySelector("#pf-price").value,
        min_threshold: Number(body.querySelector("#pf-threshold").value),
        description: body.querySelector("#pf-desc").value.trim(),
      };
      if (!isEdit) payload.quantity = Number(body.querySelector("#pf-qty").value);
      const submitBtn = body.querySelector("#pf-submit");
      submitBtn.disabled = true;
      try {
        if (isEdit) { await API.put(`/api/products/${product.id}`, payload); UI.toast("Product updated successfully.", "success"); }
        else { await API.post("/api/products", payload); UI.toast("Product created and logged to inventory.", "success"); loadNotifications(); }
        UI.closeModal();
        renderCurrentView();
      } catch (err) { errBox.textContent = err.message; errBox.classList.remove("d-none"); submitBtn.disabled = false; }
    });
  }

  async function openProductDetailDrawer(productId) {
    UI.openDrawer({ title: "Loading product...", subtitle: "", html: `<div class="sf-skeleton" style="height:180px;"></div>` });
    try {
      const data = await API.get(`/api/products/${productId}`);
      const p = data.product;
      const txs = data.transactions || [];
      const pct = p.min_threshold > 0 ? Math.min(100, Math.round((p.quantity / (p.min_threshold * 2)) * 100)) : 100;
      const barColors = { healthy: "#10B981", low: "#F59E0B", critical: "#F43F5E", out_of_stock: "#64748B" };

      const body = UI.openDrawer({
        title: p.name,
        subtitle: `${p.sku} · ${p.category_name}`,
        html: `
          <div class="d-flex align-items-center justify-content-between mb-3">
            ${UI.statusBadge(p.status)}
            <div class="d-flex gap-2">
              <button type="button" class="sf-btn sf-btn-success sf-btn-sm" id="dr-stock-in"><i data-lucide="arrow-down-left"></i> Stock In</button>
              <button type="button" class="sf-btn sf-btn-secondary sf-btn-sm" id="dr-stock-out"><i data-lucide="arrow-up-right"></i> Stock Out</button>
            </div>
          </div>
          <div class="sf-card mb-3" style="padding:16px;">
            <div class="d-flex justify-content-between align-items-baseline">
              <div><div class="sf-muted-sm">On-Hand Stock</div><div class="tabular" style="font-size:28px;font-weight:700;">${UI.fmtNumber(p.quantity)} <span class="sf-muted-sm" style="font-size:13px;">units</span></div></div>
              <div class="text-end"><div class="sf-muted-sm">Total Value</div><div class="tabular" style="font-size:18px;font-weight:600;color:var(--accent-cyan);">${UI.fmtCurrencyExact(p.total_value)}</div></div>
            </div>
            <div class="sf-stock-bar"><div class="sf-stock-bar-fill" style="width:${pct}%;background:${barColors[p.status] || "#8B5CF6"};"></div></div>
            <div class="d-flex justify-content-between sf-muted-sm mt-2"><span>Min Threshold: ${UI.fmtNumber(p.min_threshold)}</span><span>Unit Price: ${UI.fmtCurrencyExact(p.unit_price)}</span></div>
          </div>
          <div class="sf-card mb-3" style="padding:16px;">
            <div class="sf-muted-sm mb-2">Product Metadata</div>
            <div class="d-flex flex-column gap-2" style="font-size:13px;">
              <div class="d-flex justify-content-between"><span class="sf-muted-sm">SKU</span><span class="mono">${UI.esc(p.sku)}</span></div>
              <div class="d-flex justify-content-between"><span class="sf-muted-sm">Category</span><span>${UI.esc(p.category_name)}</span></div>
              <div class="d-flex justify-content-between"><span class="sf-muted-sm">Supplier</span><span>${UI.esc(p.supplier_name)}</span></div>
              <div class="d-flex justify-content-between"><span class="sf-muted-sm">Date Added</span><span>${UI.fmtDate(p.created_at)}</span></div>
              ${p.description ? `<div class="pt-2 mt-1" style="border-top:1px solid var(--border-subtle);color:var(--text-secondary);">${UI.esc(p.description)}</div>` : ""}
            </div>
          </div>
          <div class="d-flex align-items-center justify-content-between mb-2"><strong style="font-size:13.5px;">Stock Ledger (${data.transaction_count})</strong><span class="sf-muted-sm">Immutable history</span></div>
          ${txs.length ? `<div class="sf-feed-list">${txs.map((t) => `
            <div class="sf-feed-row">
              <div><div class="d-flex align-items-center gap-2">${UI.movementBadge(t.movement_type)}<span class="mono" style="font-size:12px;">${UI.esc(t.reference_number)}</span></div><div class="sf-muted-sm mt-1">${UI.fmtDateTime(t.transaction_date)} · ${UI.esc(t.created_by_name)}</div>${t.notes ? `<div class="sf-muted-sm">${UI.esc(t.notes)}</div>` : ""}</div>
              <div class="text-end tabular"><div style="font-weight:600;color:${t.movement_type === "in" ? "#34D399" : "#C4B5FD"};">${t.movement_type === "in" ? "+" : "-"}${t.quantity}</div><div class="sf-muted-sm" style="font-size:11.5px;">Bal: ${t.balance_after}</div></div>
            </div>`).join("")}</div>` : `<div class="sf-muted-sm">No stock movements recorded yet.</div>`}
        `,
      });
      body.querySelector("#dr-stock-in")?.addEventListener("click", () => { UI.closeDrawer(); openQuickMovementModal(p.id, "in"); });
      body.querySelector("#dr-stock-out")?.addEventListener("click", () => { UI.closeDrawer(); openQuickMovementModal(p.id, "out"); });
    } catch (err) { UI.openDrawer({ title: "Error", subtitle: "", html: UI.renderErrorState(err.message) }); }
  }

  // ==================== VIEW 3: CATEGORIES ====================
  async function renderCategories() {
    viewRoot.innerHTML = UI.renderLoadingState(3);
    try {
      const data = await API.get("/api/categories");
      state.categories = data.items || [];
      const items = state.categories;

      viewRoot.innerHTML = `
        <div class="sf-section-head">
          <div><h1>Categories</h1><p>Organize warehouse inventory into structured product groups. ${isAdmin() ? "" : "(Admin role required to create or modify categories.)"}</p></div>
          ${isAdmin() ? `<div class="sf-actions-row"><button type="button" class="sf-btn sf-btn-primary" id="cat-add-btn"><i data-lucide="plus"></i> New Category</button></div>` : ""}
        </div>
        ${items.length ? `<div class="sf-grid-3">${items.map((c) => `
          <div class="sf-card sf-card-interactive sf-cat-card">
            <div class="d-flex align-items-start justify-content-between gap-2">
              <div class="d-flex align-items-center gap-3">
                <div class="sf-cat-icon-box" style="background:${UI.esc(c.color)}22;color:${UI.esc(c.color)};"><i data-lucide="${UI.esc(c.icon || "package")}"></i></div>
                <div><h3 style="font-size:15px;font-weight:600;margin:0;">${UI.esc(c.name)}</h3><span class="sf-muted-sm">Created ${UI.fmtDate(c.created_at)}</span></div>
              </div>
              ${isAdmin() ? `<div class="d-flex gap-1"><button type="button" class="sf-icon-btn sf-icon-btn-sm" data-cat-edit="${c.id}" title="Edit"><i data-lucide="pencil"></i></button><button type="button" class="sf-icon-btn sf-icon-btn-sm sf-icon-btn-danger" data-cat-del="${c.id}" data-cat-name="${UI.esc(c.name)}" title="Delete"><i data-lucide="trash-2"></i></button></div>` : ""}
            </div>
            <p class="sf-muted-sm m-0" style="min-height:36px;">${UI.esc(c.description || "No description provided.")}</p>
            <div class="sf-cat-metrics">
              <div><div class="sf-cat-metric-label">Products</div><div class="sf-cat-metric-val">${UI.fmtNumber(c.product_count)}</div></div>
              <div><div class="sf-cat-metric-label">Total Units</div><div class="sf-cat-metric-val">${UI.fmtNumber(c.total_units)}</div></div>
              <div><div class="sf-cat-metric-label">Value</div><div class="sf-cat-metric-val">${UI.fmtCurrency(c.total_value)}</div></div>
            </div>
            <button type="button" class="sf-btn sf-btn-secondary sf-btn-sm w-100" data-cat-products="${c.id}"><i data-lucide="boxes"></i> View Products (${c.product_count})</button>
          </div>`).join("")}</div>` : UI.renderEmptyState({ icon: "folder-kanban", title: "No categories created yet", message: "Categories group your products for filtering and reporting.", ctaLabel: isAdmin() ? "New Category" : "", ctaId: "cat-empty-add" })}
      `;

      UI.refreshIcons();
      document.getElementById("cat-add-btn")?.addEventListener("click", () => openCategoryModal(null));
      document.getElementById("cat-empty-add")?.addEventListener("click", () => openCategoryModal(null));
      document.querySelectorAll("[data-cat-products]").forEach((btn) => btn.addEventListener("click", () => openCategoryProductsDrawer(Number(btn.getAttribute("data-cat-products")))));
      document.querySelectorAll("[data-cat-edit]").forEach((btn) => btn.addEventListener("click", () => { const cat = items.find((x) => x.id === Number(btn.getAttribute("data-cat-edit"))); if (cat) openCategoryModal(cat); }));
      document.querySelectorAll("[data-cat-del]").forEach((btn) => btn.addEventListener("click", () => {
        const id = Number(btn.getAttribute("data-cat-del"));
        const name = btn.getAttribute("data-cat-name");
        confirmDeleteModal({ title: "Delete Category", message: `Delete category "${name}"? Categories with assigned products cannot be removed.`, onConfirm: async () => { await API.del(`/api/categories/${id}`); UI.toast("Category deleted.", "success"); renderCategories(); } });
      }));
    } catch (err) {
      viewRoot.innerHTML = UI.renderErrorState(err.message);
      UI.refreshIcons();
      document.getElementById("retry-view-btn")?.addEventListener("click", renderCategories);
    }
  }

  function openCategoryModal(category) {
    const isEdit = Boolean(category);
    let selectedIcon = category?.icon || "package";
    let selectedColor = category?.color || "#8B5CF6";
    const body = UI.openModal({
      title: isEdit ? `Edit Category — ${category.name}` : "Create Category",
      html: `
        <form id="cat-form" class="sf-form">
          <div id="cat-form-err" class="sf-inline-alert error d-none"></div>
          <div class="sf-field"><label for="cf-name">Category Name *</label><input id="cf-name" class="sf-input" required value="${UI.esc(category?.name || "")}" placeholder="e.g., Networking Gear" /></div>
          <div class="sf-field"><label for="cf-desc">Description</label><textarea id="cf-desc" class="sf-textarea" placeholder="What belongs in this category?">${UI.esc(category?.description || "")}</textarea></div>
          <div class="sf-field"><label>Icon</label><div class="sf-icon-picker">${CATEGORY_ICONS.map((ic) => `<button type="button" class="sf-icon-option ${ic === selectedIcon ? "active" : ""}" data-pick-icon="${ic}"><i data-lucide="${ic}"></i></button>`).join("")}</div></div>
          <div class="sf-field"><label>Accent Color</label><div class="d-flex gap-2 flex-wrap">${CATEGORY_COLORS.map((col) => `<button type="button" data-pick-color="${col}" style="width:28px;height:28px;border-radius:99px;background:${col};border:2px solid ${col === selectedColor ? "#FFFFFF" : "transparent"};cursor:pointer;"></button>`).join("")}</div></div>
          <div class="sf-modal-footer"><button type="button" class="sf-btn sf-btn-secondary" id="cf-cancel">Cancel</button><button type="submit" class="sf-btn sf-btn-primary" id="cf-submit">${isEdit ? "Save Changes" : "Create Category"}</button></div>
        </form>
      `,
    });
    body.querySelectorAll("[data-pick-icon]").forEach((btn) => btn.addEventListener("click", () => { selectedIcon = btn.getAttribute("data-pick-icon"); body.querySelectorAll("[data-pick-icon]").forEach((b) => b.classList.toggle("active", b === btn)); }));
    body.querySelectorAll("[data-pick-color]").forEach((btn) => btn.addEventListener("click", () => { selectedColor = btn.getAttribute("data-pick-color"); body.querySelectorAll("[data-pick-color]").forEach((b) => (b.style.borderColor = b === btn ? "#FFFFFF" : "transparent")); }));
    body.querySelector("#cf-cancel").addEventListener("click", UI.closeModal);
    body.querySelector("#cat-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = body.querySelector("#cat-form-err");
      errBox.classList.add("d-none");
      const payload = { name: body.querySelector("#cf-name").value.trim(), description: body.querySelector("#cf-desc").value.trim(), icon: selectedIcon, color: selectedColor };
      const btn = body.querySelector("#cf-submit");
      btn.disabled = true;
      try {
        if (isEdit) { await API.put(`/api/categories/${category.id}`, payload); UI.toast("Category updated.", "success"); }
        else { await API.post("/api/categories", payload); UI.toast("Category created.", "success"); }
        UI.closeModal();
        renderCategories();
      } catch (err) { errBox.textContent = err.message; errBox.classList.remove("d-none"); btn.disabled = false; }
    });
  }

  async function openCategoryProductsDrawer(categoryId) {
    UI.openDrawer({ title: "Loading category...", subtitle: "", html: `<div class="sf-skeleton" style="height:160px;"></div>` });
    try {
      const data = await API.get(`/api/categories/${categoryId}/products`);
      const c = data.category;
      const products = data.products || [];
      const body = UI.openDrawer({
        title: c.name,
        subtitle: `${c.product_count} product(s) · ${UI.fmtNumber(c.total_units)} units · ${UI.fmtCurrency(c.total_value)}`,
        html: products.length ? `<div class="sf-feed-list">${products.map((p) => `
          <div class="sf-feed-row" style="cursor:pointer;" data-cp-prod="${p.id}">
            <div><div style="font-weight:600;">${UI.esc(p.name)}</div><div class="sf-muted-sm mono">${UI.esc(p.sku)} · ${UI.fmtCurrencyExact(p.unit_price)}</div></div>
            <div class="text-end">${UI.statusBadge(p.status)}<div class="sf-muted-sm tabular mt-1">${UI.fmtNumber(p.quantity)} units</div></div>
          </div>`).join("")}</div>` : UI.renderEmptyState({ icon: "boxes", title: "No products in this category", message: "Assign products to this category from Inventory." }),
      });
      body.querySelectorAll("[data-cp-prod]").forEach((row) => row.addEventListener("click", () => openProductDetailDrawer(Number(row.getAttribute("data-cp-prod")))));
    } catch (err) { UI.openDrawer({ title: "Error", subtitle: "", html: UI.renderErrorState(err.message) }); }
  }

  // ==================== VIEW 4: STOCK MOVEMENTS ====================
  async function renderMovements() {
    viewRoot.innerHTML = UI.renderLoadingState(2);
    try {
      const products = await loadAllProductsForSelect();
      const qs = new URLSearchParams({
        search: state.movements.search,
        movement_type: state.movements.movement_type,
        product_id: state.movements.product_id,
        start_date: state.movements.start_date,
        end_date: state.movements.end_date,
        page: String(state.movements.page),
        per_page: "15",
      });
      const data = await API.get(`/api/transactions?${qs.toString()}`);
      const items = data.items || [];
      const pag = data.pagination;
      const todayIso = new Date().toISOString().slice(0, 10);

      viewRoot.innerHTML = `
        <div class="sf-section-head"><div><h1>Stock Movements</h1><p>Record incoming receipts and outgoing dispatches. All transactions are atomic, row-locked, and immutable.</p></div></div>
        <div class="sf-card mb-4">
          <div class="sf-card-header">
            <div><h2 class="sf-card-title">Record Stock Movement</h2><p class="sf-card-subtitle">Stock balances update automatically; negative stock is strictly prevented.</p></div>
            <div class="sf-segmented">
              <button type="button" class="sf-seg-btn ${state.movements.formType === "in" ? "active" : ""}" data-mv-mode="in">↓ Incoming (Stock In)</button>
              <button type="button" class="sf-seg-btn ${state.movements.formType === "out" ? "active" : ""}" data-mv-mode="out">↑ Outgoing (Stock Out)</button>
            </div>
          </div>
          <form id="movement-form" class="sf-form">
            <div id="mv-form-err" class="sf-inline-alert error d-none"></div>
            <div class="sf-form-row">
              <div class="sf-field">
                <label for="mv-product">Product *</label>
                <select id="mv-product" class="sf-select" required>
                  <option value="">Select a product...</option>
                  ${products.map((p) => `<option value="${p.id}" data-qty="${p.quantity}">${UI.esc(p.name)} (${UI.esc(p.sku)}) — ${p.quantity} in stock</option>`).join("")}
                </select>
              </div>
              <div class="sf-field"><label for="mv-qty">Quantity *</label><input id="mv-qty" type="number" min="1" class="sf-input tabular" required placeholder="Enter units" /></div>
            </div>
            <div id="mv-preview" class="sf-stock-preview d-none"></div>
            <div class="sf-form-row">
              <div class="sf-field">
                <label for="mv-ref">Reference Number *</label>
                <div class="d-flex gap-2">
                  <input id="mv-ref" class="sf-input mono" required placeholder="${state.movements.formType === "in" ? "e.g., PO-2026-104" : "e.g., SO-2026-412"}" />
                  <button type="button" class="sf-btn sf-btn-secondary" id="mv-gen-ref">Auto</button>
                </div>
              </div>
              <div class="sf-field"><label for="mv-date">Transaction Date *</label><input id="mv-date" type="date" class="sf-input" required value="${todayIso}" /></div>
            </div>
            <div class="sf-field"><label for="mv-notes">Notes</label><input id="mv-notes" class="sf-input" placeholder="Warehouse bay, delivery carrier, work order, or reason..." /></div>
            <div class="d-flex justify-content-end">
              <button type="submit" class="sf-btn ${state.movements.formType === "in" ? "sf-btn-success" : "sf-btn-primary"}" id="mv-submit">
                <i data-lucide="${state.movements.formType === "in" ? "arrow-down-left" : "arrow-up-right"}"></i>
                ${state.movements.formType === "in" ? "Confirm Stock In" : "Confirm Stock Out"}
              </button>
            </div>
          </form>
        </div>

        <div class="sf-card">
          <div class="sf-card-header"><div><h2 class="sf-card-title">Movement Ledger</h2><p class="sf-card-subtitle">Audit-locked history (editing and deleting transactions is disabled by policy)</p></div></div>
          <div class="sf-toolbar">
            <input type="text" id="mv-search" class="sf-input sf-toolbar-search" placeholder="Search reference, SKU, product, notes..." value="${UI.esc(state.movements.search)}" />
            <select id="mv-type-filter" class="sf-select"><option value="">All Types</option><option value="in" ${state.movements.movement_type === "in" ? "selected" : ""}>Stock In</option><option value="out" ${state.movements.movement_type === "out" ? "selected" : ""}>Stock Out</option></select>
            <select id="mv-prod-filter" class="sf-select"><option value="">All Products</option>${products.map((p) => `<option value="${p.id}" ${String(state.movements.product_id) === String(p.id) ? "selected" : ""}>${UI.esc(p.name)}</option>`).join("")}</select>
            <input type="date" id="mv-start" class="sf-input" value="${UI.esc(state.movements.start_date)}" title="Start date" />
            <input type="date" id="mv-end" class="sf-input" value="${UI.esc(state.movements.end_date)}" title="End date" />
            ${(state.movements.search || state.movements.movement_type || state.movements.product_id || state.movements.start_date || state.movements.end_date) ? `<button type="button" class="sf-btn sf-btn-secondary sf-btn-sm" id="mv-reset">Clear</button>` : ""}
          </div>
          ${items.length ? `
            <div class="sf-table-wrap">
              <table class="sf-table">
                <thead><tr><th>Date</th><th>Type</th><th>Reference</th><th>Product</th><th>Quantity</th><th>Balance After</th><th>Recorded By</th><th>Notes</th></tr></thead>
                <tbody>
                  ${items.map((t) => `
                    <tr>
                      <td class="sf-muted-sm tabular">${UI.fmtDateTime(t.transaction_date)}</td>
                      <td>${UI.movementBadge(t.movement_type)}</td>
                      <td class="mono" style="font-size:12.5px;color:var(--accent-cyan);">${UI.esc(t.reference_number)}</td>
                      <td><button type="button" class="sf-link-btn text-start" style="color:var(--text-primary);font-weight:500;" data-mv-open-prod="${t.product_id}">${UI.esc(t.product_name)}</button><div class="sf-muted-sm mono" style="font-size:11px;">${UI.esc(t.product_sku)}</div></td>
                      <td class="tabular" style="font-weight:600;color:${t.movement_type === "in" ? "#34D399" : "#C4B5FD"};">${t.movement_type === "in" ? "+" : "-"}${UI.fmtNumber(t.quantity)}</td>
                      <td class="tabular">${UI.fmtNumber(t.balance_after)}</td>
                      <td class="sf-muted-sm">${UI.esc(t.created_by_name)}</td>
                      <td class="sf-muted-sm" style="max-width:240px;">${UI.esc(t.notes || "—")}</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
            ${UI.renderPagination(pag, "data-mv-page")}
          ` : UI.renderEmptyState({ icon: "arrow-left-right", title: "No transactions match", message: "Record a stock movement above or relax your filters." })}
        </div>
      `;

      UI.refreshIcons();
      document.querySelectorAll("[data-mv-mode]").forEach((btn) => btn.addEventListener("click", () => { state.movements.formType = btn.getAttribute("data-mv-mode"); renderMovements(); }));

      const prodSel = document.getElementById("mv-product");
      const qtyInput = document.getElementById("mv-qty");
      const previewEl = document.getElementById("mv-preview");
      const updatePreview = () => {
        const opt = prodSel.selectedOptions[0];
        const qty = Number(qtyInput.value || 0);
        if (!opt || !opt.value || qty <= 0) { previewEl.classList.add("d-none"); return; }
        const current = Number(opt.getAttribute("data-qty") || 0);
        const projected = state.movements.formType === "in" ? current + qty : current - qty;
        const invalid = projected < 0;
        previewEl.className = `sf-stock-preview ${invalid ? "invalid" : ""}`;
        previewEl.innerHTML = invalid
          ? `<span><strong>Insufficient Stock:</strong> Only ${UI.fmtNumber(current)} unit(s) available. Outgoing quantity cannot make stock negative.</span>`
          : `<span>Current Stock: <strong class="tabular">${UI.fmtNumber(current)}</strong></span><span>Projected Balance: <strong class="tabular" style="color:${state.movements.formType === "in" ? "#34D399" : "#22D3EE"};">${UI.fmtNumber(projected)} units</strong></span>`;
      };
      prodSel.addEventListener("change", updatePreview);
      qtyInput.addEventListener("input", updatePreview);

      document.getElementById("mv-gen-ref")?.addEventListener("click", () => {
        const prefix = state.movements.formType === "in" ? "PO" : "SO";
        const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, "");
        document.getElementById("mv-ref").value = `${prefix}-${stamp}-${Math.floor(100 + Math.random() * 900)}`;
      });

      document.getElementById("movement-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const errBox = document.getElementById("mv-form-err");
        errBox.classList.add("d-none");
        const btn = document.getElementById("mv-submit");
        btn.disabled = true;
        try {
          await API.post("/api/transactions", {
            product_id: Number(prodSel.value),
            movement_type: state.movements.formType,
            quantity: Number(qtyInput.value),
            reference_number: document.getElementById("mv-ref").value.trim(),
            transaction_date: document.getElementById("mv-date").value,
            notes: document.getElementById("mv-notes").value.trim(),
          });
          UI.toast("Stock movement recorded atomically.", "success");
          loadNotifications();
          renderMovements();
        } catch (err) { errBox.textContent = err.message; errBox.classList.remove("d-none"); btn.disabled = false; }
      });

      let tmr;
      document.getElementById("mv-search")?.addEventListener("input", (e) => { clearTimeout(tmr); tmr = setTimeout(() => { state.movements.search = e.target.value.trim(); state.movements.page = 1; renderMovements(); }, 280); });
      document.getElementById("mv-type-filter")?.addEventListener("change", (e) => { state.movements.movement_type = e.target.value; state.movements.page = 1; renderMovements(); });
      document.getElementById("mv-prod-filter")?.addEventListener("change", (e) => { state.movements.product_id = e.target.value; state.movements.page = 1; renderMovements(); });
      document.getElementById("mv-start")?.addEventListener("change", (e) => { state.movements.start_date = e.target.value; state.movements.page = 1; renderMovements(); });
      document.getElementById("mv-end")?.addEventListener("change", (e) => { state.movements.end_date = e.target.value; state.movements.page = 1; renderMovements(); });
      document.getElementById("mv-reset")?.addEventListener("click", () => { state.movements = { ...state.movements, search: "", movement_type: "", product_id: "", start_date: "", end_date: "", page: 1 }; renderMovements(); });
      document.querySelectorAll("[data-mv-page]").forEach((btn) => btn.addEventListener("click", () => { state.movements.page = Number(btn.getAttribute("data-mv-page")); renderMovements(); }));
      document.querySelectorAll("[data-mv-open-prod]").forEach((btn) => btn.addEventListener("click", () => openProductDetailDrawer(Number(btn.getAttribute("data-mv-open-prod")))));
    } catch (err) {
      viewRoot.innerHTML = UI.renderErrorState(err.message);
      UI.refreshIcons();
      document.getElementById("retry-view-btn")?.addEventListener("click", renderMovements);
    }
  }

  async function openQuickMovementModal(preselectProductId = null, defaultType = "in") {
    const products = await loadAllProductsForSelect();
    if (!products.length) { UI.toast("Add a product first before recording stock movements.", "warning"); return; }
    const today = new Date().toISOString().slice(0, 10);
    const refDefault = `${defaultType === "in" ? "PO" : "SO"}-${today.slice(2).replace(/-/g, "")}-${Math.floor(100 + Math.random() * 900)}`;

    const body = UI.openModal({
      title: defaultType === "in" ? "Quick Stock In (Restock)" : "Quick Stock Out (Dispatch)",
      subtitle: "Updates stock balance and appends an immutable audit record in one transaction.",
      html: `
        <form id="qm-form" class="sf-form">
          <div id="qm-err" class="sf-inline-alert error d-none"></div>
          <div class="sf-form-row">
            <div class="sf-field"><label for="qm-type">Movement Type</label><select id="qm-type" class="sf-select"><option value="in" ${defaultType === "in" ? "selected" : ""}>Incoming (Stock In)</option><option value="out" ${defaultType === "out" ? "selected" : ""}>Outgoing (Stock Out)</option></select></div>
            <div class="sf-field"><label for="qm-qty">Quantity *</label><input id="qm-qty" type="number" min="1" class="sf-input tabular" required value="10" /></div>
          </div>
          <div class="sf-field"><label for="qm-product">Product *</label><select id="qm-product" class="sf-select" required>${products.map((p) => `<option value="${p.id}" ${preselectProductId === p.id ? "selected" : ""}>${UI.esc(p.name)} (${UI.esc(p.sku)}) — ${p.quantity} avail</option>`).join("")}</select></div>
          <div class="sf-form-row">
            <div class="sf-field"><label for="qm-ref">Reference Number *</label><input id="qm-ref" class="sf-input mono" required value="${refDefault}" /></div>
            <div class="sf-field"><label for="qm-date">Date *</label><input id="qm-date" type="date" class="sf-input" required value="${today}" /></div>
          </div>
          <div class="sf-field"><label for="qm-notes">Notes</label><input id="qm-notes" class="sf-input" placeholder="Optional order or warehouse note" /></div>
          <div class="sf-modal-footer"><button type="button" class="sf-btn sf-btn-secondary" id="qm-cancel">Cancel</button><button type="submit" class="sf-btn sf-btn-primary" id="qm-submit">Record Movement</button></div>
        </form>
      `,
    });

    body.querySelector("#qm-cancel").addEventListener("click", UI.closeModal);
    body.querySelector("#qm-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = body.querySelector("#qm-err");
      errBox.classList.add("d-none");
      const btn = body.querySelector("#qm-submit");
      btn.disabled = true;
      try {
        await API.post("/api/transactions", {
          product_id: Number(body.querySelector("#qm-product").value),
          movement_type: body.querySelector("#qm-type").value,
          quantity: Number(body.querySelector("#qm-qty").value),
          reference_number: body.querySelector("#qm-ref").value.trim(),
          transaction_date: body.querySelector("#qm-date").value,
          notes: body.querySelector("#qm-notes").value.trim(),
        });
        UI.toast("Stock movement recorded.", "success");
        UI.closeModal();
        loadNotifications();
        renderCurrentView();
      } catch (err) { errBox.textContent = err.message; errBox.classList.remove("d-none"); btn.disabled = false; }
    });
  }

  // ==================== VIEW 5: SUPPLIERS ====================
  async function renderSuppliers() {
    viewRoot.innerHTML = UI.renderLoadingState(3);
    try {
      const data = await API.get(`/api/suppliers?search=${encodeURIComponent(state.suppliersSearch)}`);
      state.suppliers = data.items || [];
      const items = state.suppliers;

      viewRoot.innerHTML = `
        <div class="sf-section-head">
          <div><h1>Suppliers</h1><p>Vendor directory, contact information, linked SKUs, and fulfillment history.</p></div>
          <div class="sf-actions-row"><button type="button" class="sf-btn sf-btn-primary" id="sup-add-btn"><i data-lucide="plus"></i> Add Supplier</button></div>
        </div>
        <div class="sf-toolbar mb-3"><input type="text" id="sup-search" class="sf-input sf-toolbar-search" style="max-width:380px;" placeholder="Search supplier name, contact, email..." value="${UI.esc(state.suppliersSearch)}" /></div>
        ${items.length ? `<div class="sf-grid-3">${items.map((s) => `
          <div class="sf-card sf-card-interactive sf-cat-card">
            <div class="d-flex align-items-start justify-content-between gap-2">
              <div><h3 style="font-size:15px;font-weight:600;margin:0 0 3px;">${UI.esc(s.name)}</h3><span class="sf-muted-sm">${UI.esc(s.contact_name || "Primary Vendor")}</span></div>
              <div class="d-flex gap-1">
                <button type="button" class="sf-icon-btn sf-icon-btn-sm" data-sup-edit="${s.id}" title="Edit"><i data-lucide="pencil"></i></button>
                ${isAdmin() ? `<button type="button" class="sf-icon-btn sf-icon-btn-sm sf-icon-btn-danger" data-sup-del="${s.id}" data-sup-name="${UI.esc(s.name)}" title="Delete"><i data-lucide="trash-2"></i></button>` : ""}
              </div>
            </div>
            <div class="d-flex flex-column gap-1 sf-muted-sm" style="font-size:12.5px;">
              <div><i data-lucide="mail" style="width:13px;height:13px;margin-right:6px;"></i>${UI.esc(s.email || "—")}</div>
              <div><i data-lucide="phone" style="width:13px;height:13px;margin-right:6px;"></i>${UI.esc(s.phone || "—")}</div>
              <div><i data-lucide="map-pin" style="width:13px;height:13px;margin-right:6px;"></i>${UI.esc(s.address || "—")}</div>
            </div>
            <div class="sf-cat-metrics">
              <div><div class="sf-cat-metric-label">SKUs</div><div class="sf-cat-metric-val">${UI.fmtNumber(s.product_count)}</div></div>
              <div><div class="sf-cat-metric-label">Units</div><div class="sf-cat-metric-val">${UI.fmtNumber(s.total_units)}</div></div>
              <div><div class="sf-cat-metric-label">Value</div><div class="sf-cat-metric-val">${UI.fmtCurrency(s.total_value)}</div></div>
            </div>
            <button type="button" class="sf-btn sf-btn-secondary sf-btn-sm w-100" data-sup-detail="${s.id}"><i data-lucide="external-link"></i> Products &amp; History</button>
          </div>`).join("")}</div>` : UI.renderEmptyState({ icon: "truck", title: "No suppliers found", message: "Add your vendors to track sourcing and transaction history.", ctaLabel: "Add Supplier", ctaId: "sup-empty-add" })}
      `;

      UI.refreshIcons();
      let tmr;
      document.getElementById("sup-search")?.addEventListener("input", (e) => { clearTimeout(tmr); tmr = setTimeout(() => { state.suppliersSearch = e.target.value.trim(); renderSuppliers(); }, 280); });
      document.getElementById("sup-add-btn")?.addEventListener("click", () => openSupplierModal(null));
      document.getElementById("sup-empty-add")?.addEventListener("click", () => openSupplierModal(null));
      document.querySelectorAll("[data-sup-detail]").forEach((btn) => btn.addEventListener("click", () => openSupplierDetailDrawer(Number(btn.getAttribute("data-sup-detail")))));
      document.querySelectorAll("[data-sup-edit]").forEach((btn) => btn.addEventListener("click", () => { const sup = items.find((x) => x.id === Number(btn.getAttribute("data-sup-edit"))); if (sup) openSupplierModal(sup); }));
      document.querySelectorAll("[data-sup-del]").forEach((btn) => btn.addEventListener("click", () => {
        const id = Number(btn.getAttribute("data-sup-del"));
        const name = btn.getAttribute("data-sup-name");
        confirmDeleteModal({ title: "Delete Supplier", message: `Delete supplier "${name}"? Suppliers linked to existing products cannot be deleted.`, onConfirm: async () => { await API.del(`/api/suppliers/${id}`); UI.toast("Supplier deleted.", "success"); renderSuppliers(); } });
      }));
    } catch (err) {
      viewRoot.innerHTML = UI.renderErrorState(err.message);
      UI.refreshIcons();
      document.getElementById("retry-view-btn")?.addEventListener("click", renderSuppliers);
    }
  }

  function openSupplierModal(supplier) {
    const isEdit = Boolean(supplier);
    const body = UI.openModal({
      title: isEdit ? `Edit Supplier — ${supplier.name}` : "Add Supplier",
      html: `
        <form id="sup-form" class="sf-form">
          <div id="sup-form-err" class="sf-inline-alert error d-none"></div>
          <div class="sf-form-row">
            <div class="sf-field"><label for="sf-name">Company Name *</label><input id="sf-name" class="sf-input" required value="${UI.esc(supplier?.name || "")}" /></div>
            <div class="sf-field"><label for="sf-contact">Contact Person</label><input id="sf-contact" class="sf-input" value="${UI.esc(supplier?.contact_name || "")}" /></div>
          </div>
          <div class="sf-form-row">
            <div class="sf-field"><label for="sf-email">Email</label><input id="sf-email" type="email" class="sf-input" value="${UI.esc(supplier?.email || "")}" /></div>
            <div class="sf-field"><label for="sf-phone">Phone</label><input id="sf-phone" class="sf-input" value="${UI.esc(supplier?.phone || "")}" /></div>
          </div>
          <div class="sf-field"><label for="sf-address">Address</label><input id="sf-address" class="sf-input" value="${UI.esc(supplier?.address || "")}" /></div>
          <div class="sf-field"><label for="sf-notes">Notes</label><textarea id="sf-notes" class="sf-textarea">${UI.esc(supplier?.notes || "")}</textarea></div>
          <div class="sf-modal-footer"><button type="button" class="sf-btn sf-btn-secondary" id="sf-cancel">Cancel</button><button type="submit" class="sf-btn sf-btn-primary" id="sf-submit">${isEdit ? "Save Changes" : "Create Supplier"}</button></div>
        </form>
      `,
    });
    body.querySelector("#sf-cancel").addEventListener("click", UI.closeModal);
    body.querySelector("#sup-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = body.querySelector("#sup-form-err");
      errBox.classList.add("d-none");
      const payload = {
        name: body.querySelector("#sf-name").value.trim(),
        contact_name: body.querySelector("#sf-contact").value.trim(),
        email: body.querySelector("#sf-email").value.trim(),
        phone: body.querySelector("#sf-phone").value.trim(),
        address: body.querySelector("#sf-address").value.trim(),
        notes: body.querySelector("#sf-notes").value.trim(),
      };
      const btn = body.querySelector("#sf-submit");
      btn.disabled = true;
      try {
        if (isEdit) { await API.put(`/api/suppliers/${supplier.id}`, payload); UI.toast("Supplier updated.", "success"); }
        else { await API.post("/api/suppliers", payload); UI.toast("Supplier added.", "success"); }
        UI.closeModal();
        renderSuppliers();
      } catch (err) { errBox.textContent = err.message; errBox.classList.remove("d-none"); btn.disabled = false; }
    });
  }

  async function openSupplierDetailDrawer(supplierId) {
    UI.openDrawer({ title: "Loading supplier...", subtitle: "", html: `<div class="sf-skeleton" style="height:180px;"></div>` });
    try {
      const data = await API.get(`/api/suppliers/${supplierId}`);
      const s = data.supplier;
      const products = data.products || [];
      const txs = data.transactions || [];
      const body = UI.openDrawer({
        title: s.name,
        subtitle: `${s.product_count} linked SKU(s) · ${UI.fmtCurrency(s.total_value)} in stock`,
        html: `
          <div class="sf-card mb-3" style="padding:16px;">
            <div class="d-flex flex-column gap-2" style="font-size:13px;">
              <div class="d-flex justify-content-between"><span class="sf-muted-sm">Contact</span><span>${UI.esc(s.contact_name || "—")}</span></div>
              <div class="d-flex justify-content-between"><span class="sf-muted-sm">Email</span><span>${UI.esc(s.email || "—")}</span></div>
              <div class="d-flex justify-content-between"><span class="sf-muted-sm">Phone</span><span>${UI.esc(s.phone || "—")}</span></div>
              <div class="d-flex justify-content-between"><span class="sf-muted-sm">Address</span><span class="text-end">${UI.esc(s.address || "—")}</span></div>
              ${s.notes ? `<div class="pt-2 mt-1 sf-muted-sm" style="border-top:1px solid var(--border-subtle);">${UI.esc(s.notes)}</div>` : ""}
            </div>
          </div>
          <strong class="d-block mb-2" style="font-size:13.5px;">Linked Products (${products.length})</strong>
          ${products.length ? `<div class="sf-feed-list mb-4">${products.map((p) => `
            <div class="sf-feed-row" style="cursor:pointer;" data-sd-prod="${p.id}">
              <div><div style="font-weight:500;">${UI.esc(p.name)}</div><div class="sf-muted-sm mono">${UI.esc(p.sku)}</div></div>
              <div class="text-end">${UI.statusBadge(p.status)}<div class="sf-muted-sm tabular mt-1">${UI.fmtNumber(p.quantity)} units</div></div>
            </div>`).join("")}</div>` : `<div class="sf-muted-sm mb-4">No products linked to this supplier yet.</div>`}
          <strong class="d-block mb-2" style="font-size:13.5px;">Transaction History (${txs.length})</strong>
          ${txs.length ? `<div class="sf-feed-list">${txs.map((t) => `
            <div class="sf-feed-row">
              <div><div style="font-weight:500;font-size:12.5px;">${UI.esc(t.product_name)}</div><div class="sf-muted-sm mono" style="font-size:11.5px;">${UI.esc(t.reference_number)} · ${UI.fmtDate(t.transaction_date)}</div></div>
              <div class="text-end">${UI.movementBadge(t.movement_type)}<div class="tabular mt-1" style="font-size:12px;font-weight:600;">${t.movement_type === "in" ? "+" : "-"}${t.quantity}</div></div>
            </div>`).join("")}</div>` : `<div class="sf-muted-sm">No stock movements yet for this supplier's products.</div>`}
        `,
      });
      body.querySelectorAll("[data-sd-prod]").forEach((row) => row.addEventListener("click", () => openProductDetailDrawer(Number(row.getAttribute("data-sd-prod")))));
    } catch (err) { UI.openDrawer({ title: "Error", subtitle: "", html: UI.renderErrorState(err.message) }); }
  }

  // ==================== VIEW 6: REPORTS & ANALYTICS ====================
  async function renderReports() {
    viewRoot.innerHTML = UI.renderLoadingState(4);
    try {
      const qs = new URLSearchParams();
      if (state.reports.start_date) qs.set("start_date", state.reports.start_date);
      if (state.reports.end_date) qs.set("end_date", state.reports.end_date);
      const data = await API.get(`/api/reports?${qs.toString()}`);
      const s = data.summary;
      const exportBase = `/api/reports/export?start_date=${encodeURIComponent(data.filters.start_date)}&end_date=${encodeURIComponent(data.filters.end_date)}`;

      viewRoot.innerHTML = `
        <div class="sf-section-head">
          <div><h1>Reports &amp; Analytics</h1><p>Inventory valuation, movement trends, low-stock replenishment analysis, and CSV exports.</p></div>
          <div class="sf-actions-row">
            <a class="sf-btn sf-btn-secondary sf-btn-sm" href="${exportBase}&type=inventory"><i data-lucide="download"></i> Inventory CSV</a>
            <a class="sf-btn sf-btn-secondary sf-btn-sm" href="${exportBase}&type=movements"><i data-lucide="download"></i> Movements CSV</a>
            <a class="sf-btn sf-btn-primary sf-btn-sm" href="${exportBase}&type=low_stock"><i data-lucide="download"></i> Low-Stock CSV</a>
          </div>
        </div>

        <div class="sf-card mb-3" style="padding:14px 18px;">
          <div class="sf-toolbar m-0">
            <div class="sf-segmented">
              <button type="button" class="sf-seg-btn ${state.reports.preset === "30" ? "active" : ""}" data-rep-preset="30">30D</button>
              <button type="button" class="sf-seg-btn ${state.reports.preset === "90" ? "active" : ""}" data-rep-preset="90">90D</button>
              <button type="button" class="sf-seg-btn ${state.reports.preset === "180" ? "active" : ""}" data-rep-preset="180">6M</button>
              <button type="button" class="sf-seg-btn ${state.reports.preset === "365" ? "active" : ""}" data-rep-preset="365">12M</button>
            </div>
            <div class="d-flex align-items-center gap-2 ms-auto flex-wrap">
              <input type="date" id="rep-start" class="sf-input" value="${UI.esc(data.filters.start_date)}" />
              <span class="sf-muted-sm">to</span>
              <input type="date" id="rep-end" class="sf-input" value="${UI.esc(data.filters.end_date)}" />
              <button type="button" class="sf-btn sf-btn-secondary sf-btn-sm" id="rep-apply">Apply</button>
            </div>
          </div>
        </div>

        <section class="sf-kpi-grid">
          <div class="sf-card sf-kpi-card"><div class="sf-kpi-top"><span class="sf-kpi-label">Total Valuation</span><span class="sf-kpi-icon success"><i data-lucide="dollar-sign"></i></span></div><div class="sf-kpi-value">${UI.fmtCurrency(s.inventory_value)}</div><div class="sf-muted-sm mt-1 tabular">${UI.fmtNumber(s.total_units)} units across ${UI.fmtNumber(s.total_products)} SKUs</div></div>
          <div class="sf-card sf-kpi-card"><div class="sf-kpi-top"><span class="sf-kpi-label">Period Stock In</span><span class="sf-kpi-icon cyan"><i data-lucide="arrow-down-left"></i></span></div><div class="sf-kpi-value">+${UI.fmtNumber(s.period_stock_in)}</div><div class="sf-muted-sm mt-1 tabular">Est. value ${UI.fmtCurrency(s.period_in_value)}</div></div>
          <div class="sf-card sf-kpi-card"><div class="sf-kpi-top"><span class="sf-kpi-label">Period Stock Out</span><span class="sf-kpi-icon violet"><i data-lucide="arrow-up-right"></i></span></div><div class="sf-kpi-value">-${UI.fmtNumber(s.period_stock_out)}</div><div class="sf-muted-sm mt-1 tabular">Est. value ${UI.fmtCurrency(s.period_out_value)}</div></div>
          <div class="sf-card sf-kpi-card"><div class="sf-kpi-top"><span class="sf-kpi-label">At-Risk SKUs</span><span class="sf-kpi-icon warning"><i data-lucide="alert-triangle"></i></span></div><div class="sf-kpi-value">${UI.fmtNumber(s.status_counts.low + s.status_counts.critical + s.status_counts.out_of_stock)}</div><div class="sf-muted-sm mt-1 tabular">${s.status_counts.out_of_stock} out · ${s.status_counts.critical} critical · ${s.status_counts.low} low</div></div>
        </section>

        <section class="sf-grid-charts">
          <div class="sf-card"><div class="sf-card-header"><div><h2 class="sf-card-title">Monthly Activity &amp; Movement Trends</h2><p class="sf-card-subtitle">${UI.fmtNumber(s.period_transactions)} total transactions in selected range</p></div></div><div class="sf-chart-wrap"><canvas id="rep-monthly-bar"></canvas></div></div>
          <div class="sf-card"><div class="sf-card-header"><div><h2 class="sf-card-title">Valuation by Category</h2><p class="sf-card-subtitle">Current stock value distribution</p></div></div><div class="sf-chart-wrap"><canvas id="rep-cat-bar"></canvas></div></div>
        </section>

        <section class="sf-grid-2">
          <div class="sf-card">
            <div class="sf-card-header"><div><h2 class="sf-card-title">Low-Stock Replenishment Analysis</h2><p class="sf-card-subtitle">Recommended orders to restore 2× safety buffer</p></div></div>
            ${data.low_stock_analysis.length ? `<div class="sf-table-wrap"><table class="sf-table"><thead><tr><th>Product</th><th>Stock / Min</th><th>Status</th><th>Reorder Qty</th><th>Est. Cost</th></tr></thead><tbody>${data.low_stock_analysis.map((r) => `
              <tr><td><div style="font-weight:500;">${UI.esc(r.name)}</div><div class="sf-muted-sm mono" style="font-size:11px;">${UI.esc(r.sku)}</div></td><td class="tabular"><strong>${r.quantity}</strong> / ${r.min_threshold}</td><td>${UI.statusBadge(r.status)}</td><td class="tabular" style="color:var(--accent-cyan);font-weight:600;">+${UI.fmtNumber(r.recommended_order)}</td><td class="tabular">${UI.fmtCurrencyExact(r.estimated_restock_cost)}</td></tr>`).join("")}</tbody></table></div>` : UI.renderEmptyState({ icon: "check-circle-2", title: "Zero replenishment deficits", message: "Every SKU is currently above its minimum threshold." })}
          </div>
          <div class="sf-card">
            <div class="sf-card-header"><div><h2 class="sf-card-title">Most Moved Products</h2><p class="sf-card-subtitle">Highest total unit turnover in period</p></div></div>
            ${data.most_moved_products.length ? `<div class="sf-table-wrap"><table class="sf-table"><thead><tr><th>Product</th><th>In</th><th>Out</th><th>Total Moved</th><th>Status</th></tr></thead><tbody>${data.most_moved_products.map((m) => `
              <tr><td><div style="font-weight:500;">${UI.esc(m.name)}</div><div class="sf-muted-sm mono" style="font-size:11px;">${UI.esc(m.sku)} · ${m.transaction_count} tx</div></td><td class="tabular" style="color:#34D399;">+${UI.fmtNumber(m.stock_in)}</td><td class="tabular" style="color:#C4B5FD;">-${UI.fmtNumber(m.stock_out)}</td><td class="tabular"><strong>${UI.fmtNumber(m.total_moved)}</strong></td><td>${UI.statusBadge(m.status)}</td></tr>`).join("")}</tbody></table></div>` : UI.renderEmptyState({ icon: "bar-chart-3", title: "No movement data", message: "No transactions occurred in the selected date window." })}
          </div>
        </section>
      `;

      UI.refreshIcons();
      Charts.renderMonthlyBarChart("rep-monthly-bar", data.monthly_activity);
      if (data.category_distribution.length) Charts.renderCategoryValueBarChart("rep-cat-bar", data.category_distribution);

      document.querySelectorAll("[data-rep-preset]").forEach((btn) => btn.addEventListener("click", () => {
        const days = Number(btn.getAttribute("data-rep-preset"));
        state.reports.preset = String(days);
        state.reports.start_date = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
        state.reports.end_date = new Date().toISOString().slice(0, 10);
        renderReports();
      }));
      document.getElementById("rep-apply")?.addEventListener("click", () => {
        state.reports.preset = "custom";
        state.reports.start_date = document.getElementById("rep-start").value;
        state.reports.end_date = document.getElementById("rep-end").value;
        renderReports();
      });
    } catch (err) {
      viewRoot.innerHTML = UI.renderErrorState(err.message);
      UI.refreshIcons();
      document.getElementById("retry-view-btn")?.addEventListener("click", renderReports);
    }
  }

  // ==================== VIEW 7: SETTINGS ====================
  async function renderSettings() {
    viewRoot.innerHTML = UI.renderLoadingState(2);
    try {
      const meResp = await API.get("/api/auth/me");
      state.user = meResp.user;
      syncUserUI();

      let users = [];
      if (isAdmin()) {
        const uResp = await API.get("/api/users");
        users = uResp.items || [];
      }

      viewRoot.innerHTML = `
        <div class="sf-section-head"><div><h1>Account &amp; Workspace Settings</h1><p>Manage your operator profile, security credentials${isAdmin() ? ", and team access roles" : ""}.</p></div></div>
        <div class="sf-grid-2 mb-4">
          <div class="sf-card">
            <div class="sf-card-header"><div><h2 class="sf-card-title">Profile Information</h2><p class="sf-card-subtitle">Signed in as <span class="sf-role-pill">${UI.esc(state.user.role.toUpperCase())}</span></p></div></div>
            <form id="profile-form" class="sf-form">
              <div id="prof-err" class="sf-inline-alert error d-none"></div>
              <div class="sf-field"><label for="prof-name">Full Name</label><input id="prof-name" class="sf-input" required value="${UI.esc(state.user.full_name)}" /></div>
              <div class="sf-field"><label for="prof-email">Email Address</label><input id="prof-email" type="email" class="sf-input" required value="${UI.esc(state.user.email)}" /></div>
              <div class="d-flex justify-content-end"><button type="submit" class="sf-btn sf-btn-primary">Save Profile</button></div>
            </form>
          </div>
          <div class="sf-card">
            <div class="sf-card-header"><div><h2 class="sf-card-title">Security &amp; Password</h2><p class="sf-card-subtitle">Use a strong password of at least 8 characters</p></div></div>
            <form id="password-form" class="sf-form">
              <div id="pw-err" class="sf-inline-alert error d-none"></div>
              <div class="sf-field"><label for="pw-current">Current Password</label><input id="pw-current" type="password" class="sf-input" required /></div>
              <div class="sf-form-row">
                <div class="sf-field"><label for="pw-new">New Password</label><input id="pw-new" type="password" class="sf-input" minlength="8" required /></div>
                <div class="sf-field"><label for="pw-confirm">Confirm New Password</label><input id="pw-confirm" type="password" class="sf-input" minlength="8" required /></div>
              </div>
              <div class="d-flex justify-content-end"><button type="submit" class="sf-btn sf-btn-secondary">Update Password</button></div>
            </form>
          </div>
        </div>
        ${isAdmin() ? `
          <div class="sf-card">
            <div class="sf-card-header"><div><h2 class="sf-card-title">User Management</h2><p class="sf-card-subtitle">Admin-only access control for warehouse team members</p></div><button type="button" class="sf-btn sf-btn-primary sf-btn-sm" id="usr-add-btn"><i data-lucide="user-plus"></i> Add User</button></div>
            <div class="sf-table-wrap">
              <table class="sf-table">
                <thead><tr><th>User</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th><th class="text-end">Actions</th></tr></thead>
                <tbody>
                  ${users.map((u) => `
                    <tr>
                      <td style="font-weight:500;">${UI.esc(u.full_name)} ${u.id === state.user.id ? '<span class="sf-muted-sm">(You)</span>' : ""}</td>
                      <td class="sf-muted-sm">${UI.esc(u.email)}</td>
                      <td><span class="sf-role-pill">${UI.esc(u.role.toUpperCase())}</span></td>
                      <td>${u.is_active ? '<span class="sf-badge sf-badge-healthy">Active</span>' : '<span class="sf-badge sf-badge-out_of_stock">Inactive</span>'}</td>
                      <td class="sf-muted-sm">${UI.fmtDate(u.created_at)}</td>
                      <td class="text-end"><div class="d-inline-flex gap-1"><button type="button" class="sf-icon-btn sf-icon-btn-sm" data-usr-edit="${u.id}" title="Edit user"><i data-lucide="pencil"></i></button>${u.id !== state.user.id ? `<button type="button" class="sf-icon-btn sf-icon-btn-sm sf-icon-btn-danger" data-usr-del="${u.id}" data-usr-name="${UI.esc(u.full_name)}" title="Delete user"><i data-lucide="trash-2"></i></button>` : ""}</div></td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          </div>
        ` : ""}
      `;

      UI.refreshIcons();
      document.getElementById("profile-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const errBox = document.getElementById("prof-err");
        errBox.classList.add("d-none");
        try {
          const res = await API.put("/api/auth/profile", { full_name: document.getElementById("prof-name").value.trim(), email: document.getElementById("prof-email").value.trim() });
          state.user = res.user;
          syncUserUI();
          UI.toast("Profile updated successfully.", "success");
        } catch (err) { errBox.textContent = err.message; errBox.classList.remove("d-none"); }
      });

      document.getElementById("password-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const errBox = document.getElementById("pw-err");
        errBox.classList.add("d-none");
        const cur = document.getElementById("pw-current").value;
        const next = document.getElementById("pw-new").value;
        const conf = document.getElementById("pw-confirm").value;
        if (next !== conf) { errBox.textContent = "New password and confirmation do not match."; errBox.classList.remove("d-none"); return; }
        try {
          await API.put("/api/auth/password", { current_password: cur, new_password: next });
          e.target.reset();
          UI.toast("Password updated successfully.", "success");
        } catch (err) { errBox.textContent = err.message; errBox.classList.remove("d-none"); }
      });

      document.getElementById("usr-add-btn")?.addEventListener("click", () => openUserModal(null));
      document.querySelectorAll("[data-usr-edit]").forEach((btn) => btn.addEventListener("click", () => { const u = users.find((x) => x.id === Number(btn.getAttribute("data-usr-edit"))); if (u) openUserModal(u); }));
      document.querySelectorAll("[data-usr-del]").forEach((btn) => btn.addEventListener("click", () => {
        const id = Number(btn.getAttribute("data-usr-del"));
        const name = btn.getAttribute("data-usr-name");
        confirmDeleteModal({ title: "Delete User", message: `Permanently delete user "${name}"? Historical stock transactions recorded by them will remain intact.`, onConfirm: async () => { await API.del(`/api/users/${id}`); UI.toast("User deleted.", "success"); renderSettings(); } });
      }));
    } catch (err) {
      viewRoot.innerHTML = UI.renderErrorState(err.message);
      UI.refreshIcons();
      document.getElementById("retry-view-btn")?.addEventListener("click", renderSettings);
    }
  }

  function openUserModal(user) {
    const isEdit = Boolean(user);
    const body = UI.openModal({
      title: isEdit ? `Edit User — ${user.full_name}` : "Create Team Member",
      html: `
        <form id="usr-form" class="sf-form">
          <div id="usr-err" class="sf-inline-alert error d-none"></div>
          <div class="sf-field"><label for="uf-name">Full Name *</label><input id="uf-name" class="sf-input" required value="${UI.esc(user?.full_name || "")}" /></div>
          <div class="sf-field"><label for="uf-email">Email Address *</label><input id="uf-email" type="email" class="sf-input" required value="${UI.esc(user?.email || "")}" /></div>
          <div class="sf-form-row">
            <div class="sf-field"><label for="uf-role">Role</label><select id="uf-role" class="sf-select"><option value="staff" ${user?.role === "staff" ? "selected" : ""}>Staff</option><option value="admin" ${user?.role === "admin" ? "selected" : ""}>Admin</option></select></div>
            ${isEdit ? `<div class="sf-field"><label for="uf-active">Account Status</label><select id="uf-active" class="sf-select"><option value="true" ${user.is_active ? "selected" : ""}>Active</option><option value="false" ${!user.is_active ? "selected" : ""}>Inactive</option></select></div>` : `<div class="sf-field"><label for="uf-pass">Password *</label><input id="uf-pass" type="password" minlength="8" class="sf-input" required placeholder="Min 8 chars" /></div>`}
          </div>
          ${isEdit ? `<div class="sf-field"><label for="uf-pass">Reset Password (optional)</label><input id="uf-pass" type="password" minlength="8" class="sf-input" placeholder="Leave blank to keep current password" /></div>` : ""}
          <div class="sf-modal-footer"><button type="button" class="sf-btn sf-btn-secondary" id="uf-cancel">Cancel</button><button type="submit" class="sf-btn sf-btn-primary">${isEdit ? "Save User" : "Create User"}</button></div>
        </form>
      `,
    });
    body.querySelector("#uf-cancel").addEventListener("click", UI.closeModal);
    body.querySelector("#usr-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = body.querySelector("#usr-err");
      errBox.classList.add("d-none");
      const payload = { full_name: body.querySelector("#uf-name").value.trim(), email: body.querySelector("#uf-email").value.trim(), role: body.querySelector("#uf-role").value };
      const pw = body.querySelector("#uf-pass").value;
      if (pw) payload.password = pw;
      if (isEdit) payload.is_active = body.querySelector("#uf-active").value === "true";
      try {
        if (isEdit) { await API.put(`/api/users/${user.id}`, payload); UI.toast("User updated.", "success"); }
        else { await API.post("/api/users", payload); UI.toast("User created.", "success"); }
        UI.closeModal();
        renderSettings();
      } catch (err) { errBox.textContent = err.message; errBox.classList.remove("d-none"); }
    });
  }

  function confirmDeleteModal({ title, message, onConfirm }) {
    const body = UI.openModal({
      title,
      html: `
        <div id="del-err" class="sf-inline-alert error d-none"></div>
        <p style="color:var(--text-secondary);margin:0;">${UI.esc(message)}</p>
        <div class="sf-modal-footer"><button type="button" class="sf-btn sf-btn-secondary" id="del-cancel">Cancel</button><button type="button" class="sf-btn sf-btn-danger" id="del-confirm">Delete</button></div>
      `,
    });
    body.querySelector("#del-cancel").addEventListener("click", UI.closeModal);
    body.querySelector("#del-confirm").addEventListener("click", async () => {
      const errBox = body.querySelector("#del-err");
      errBox.classList.add("d-none");
      const btn = body.querySelector("#del-confirm");
      btn.disabled = true;
      try { await onConfirm(); UI.closeModal(); }
      catch (err) { errBox.textContent = err.message; errBox.classList.remove("d-none"); btn.disabled = false; }
    });
  }

  syncUserUI();
  initDateDisplay();
  initSidebar();
  initGlobalSearch();
  initPopovers();
  loadNotifications();
  navigateTo(state.currentView, false);
})();
