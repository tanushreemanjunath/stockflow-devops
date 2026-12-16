(function (global) {
  function esc(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function refreshIcons() {
    if (window.lucide) window.lucide.createIcons();
  }

  function fmtCurrency(val) {
    const num = Number(val || 0);
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: num >= 10000 ? 0 : 2,
    }).format(num);
  }

  function fmtCurrencyExact(val) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(val || 0));
  }

  function fmtNumber(val) {
    return new Intl.NumberFormat("en-US").format(Number(val || 0));
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return esc(iso);
    return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  }

  function fmtDateTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return esc(iso);
    return d.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function timeAgo(iso) {
    if (!iso) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return "Just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    if (diffSec < 2592000) return `${Math.floor(diffSec / 86400)}d ago`;
    return fmtDate(iso);
  }

  const STATUS_LABELS = {
    healthy: "Healthy",
    low: "Low Stock",
    critical: "Critical",
    out_of_stock: "Out of Stock",
  };

  function statusBadge(status) {
    const safe = STATUS_LABELS[status] ? status : "healthy";
    return `<span class="sf-badge sf-badge-${safe}">${STATUS_LABELS[safe]}</span>`;
  }

  function movementBadge(type) {
    return type === "in"
      ? `<span class="sf-badge sf-badge-in">Stock In</span>`
      : `<span class="sf-badge sf-badge-out">Stock Out</span>`;
  }

  function toast(message, type = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const iconMap = { success: "check-circle-2", error: "alert-circle", warning: "alert-triangle", info: "info" };
    const colorMap = { success: "#10B981", error: "#F43F5E", warning: "#F59E0B", info: "#22D3EE" };
    const el = document.createElement("div");
    el.className = `sf-toast ${type}`;
    el.innerHTML = `
      <i data-lucide="${iconMap[type] || "info"}" style="width:17px;height:17px;color:${colorMap[type] || "#22D3EE"};flex-shrink:0;margin-top:2px;"></i>
      <div class="sf-toast-body">${esc(message)}</div>
      <button type="button" class="sf-toast-close" aria-label="Dismiss"><i data-lucide="x" style="width:14px;height:14px;"></i></button>
    `;
    container.appendChild(el);
    refreshIcons();
    const remove = () => { if (el.parentNode) el.parentNode.removeChild(el); };
    el.querySelector(".sf-toast-close").addEventListener("click", remove);
    setTimeout(remove, 4800);
  }

  const modalBackdrop = document.getElementById("sf-modal-backdrop");
  const modalTitle = document.getElementById("sf-modal-title");
  const modalSubtitle = document.getElementById("sf-modal-subtitle");
  const modalBody = document.getElementById("sf-modal-body");
  const modalCloseBtn = document.getElementById("sf-modal-close");

  function openModal({ title, subtitle = "", html }) {
    modalTitle.textContent = title;
    if (subtitle) {
      modalSubtitle.textContent = subtitle;
      modalSubtitle.classList.remove("d-none");
    } else {
      modalSubtitle.classList.add("d-none");
    }
    modalBody.innerHTML = html;
    modalBackdrop.classList.remove("d-none");
    refreshIcons();
    return modalBody;
  }

  function closeModal() {
    modalBackdrop.classList.add("d-none");
    modalBody.innerHTML = "";
  }

  if (modalCloseBtn) modalCloseBtn.addEventListener("click", closeModal);
  if (modalBackdrop) modalBackdrop.addEventListener("click", (e) => { if (e.target === modalBackdrop) closeModal(); });

  const drawerBackdrop = document.getElementById("sf-drawer-backdrop");
  const drawerTitle = document.getElementById("sf-drawer-title");
  const drawerSubtitle = document.getElementById("sf-drawer-subtitle");
  const drawerBody = document.getElementById("sf-drawer-body");
  const drawerCloseBtn = document.getElementById("sf-drawer-close");

  function openDrawer({ title, subtitle = "", html }) {
    drawerTitle.textContent = title;
    drawerSubtitle.textContent = subtitle;
    drawerBody.innerHTML = html;
    drawerBackdrop.classList.remove("d-none");
    refreshIcons();
    return drawerBody;
  }

  function closeDrawer() {
    drawerBackdrop.classList.add("d-none");
    drawerBody.innerHTML = "";
  }

  if (drawerCloseBtn) drawerCloseBtn.addEventListener("click", closeDrawer);
  if (drawerBackdrop) drawerBackdrop.addEventListener("click", (e) => { if (e.target === drawerBackdrop) closeDrawer(); });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeModal(); closeDrawer(); }
  });

  function renderLoadingState(blocks = 4) {
    let cards = "";
    for (let i = 0; i < blocks; i++) {
      cards += `<div class="sf-card"><div class="sf-skeleton" style="height:14px;width:45%;margin-bottom:14px;"></div><div class="sf-skeleton" style="height:30px;width:65%;margin-bottom:10px;"></div><div class="sf-skeleton" style="height:12px;width:80%;"></div></div>`;
    }
    return `<div class="sf-kpi-grid">${cards}</div><div class="sf-card"><div class="sf-skeleton" style="height:240px;width:100%;"></div></div>`;
  }

  function renderEmptyState({ icon = "inbox", title, message, ctaLabel = "", ctaId = "" }) {
    return `
      <div class="sf-empty-state">
        <div class="sf-state-icon"><i data-lucide="${icon}"></i></div>
        <h3>${esc(title)}</h3>
        <p>${esc(message)}</p>
        ${ctaLabel ? `<button type="button" class="sf-btn sf-btn-primary" id="${esc(ctaId)}"><i data-lucide="plus"></i> ${esc(ctaLabel)}</button>` : ""}
      </div>
    `;
  }

  function renderErrorState(message, retryId = "retry-view-btn") {
    return `
      <div class="sf-error-state">
        <div class="sf-state-icon"><i data-lucide="wifi-off"></i></div>
        <h3>Unable to load data</h3>
        <p>${esc(message || "A network or server error occurred while fetching records.")}</p>
        <button type="button" class="sf-btn sf-btn-secondary" id="${esc(retryId)}"><i data-lucide="refresh-cw"></i> Try Again</button>
      </div>
    `;
  }

  function renderPagination(pagination, onPageChangeAttr = "data-page") {
    const { page, total_pages, total, per_page } = pagination;
    const start = total === 0 ? 0 : (page - 1) * per_page + 1;
    const end = Math.min(total, page * per_page);
    return `
      <div class="sf-pagination">
        <span class="sf-muted-sm tabular">Showing <strong>${start}–${end}</strong> of <strong>${fmtNumber(total)}</strong> records</span>
        <div class="sf-pagination-controls">
          <button type="button" class="sf-btn sf-btn-secondary sf-btn-sm" ${onPageChangeAttr}="${page - 1}" ${page <= 1 ? "disabled" : ""}>
            <i data-lucide="chevron-left"></i> Prev
          </button>
          <span class="sf-muted-sm tabular px-2">Page ${page} / ${total_pages}</span>
          <button type="button" class="sf-btn sf-btn-secondary sf-btn-sm" ${onPageChangeAttr}="${page + 1}" ${page >= total_pages ? "disabled" : ""}>
            Next <i data-lucide="chevron-right"></i>
          </button>
        </div>
      </div>
    `;
  }

  global.StockFlowUI = {
    esc, refreshIcons, fmtCurrency, fmtCurrencyExact, fmtNumber, fmtDate, fmtDateTime,
    timeAgo, statusBadge, movementBadge, toast, openModal, closeModal, openDrawer, closeDrawer,
    renderLoadingState, renderEmptyState, renderErrorState, renderPagination,
  };
})(window);
