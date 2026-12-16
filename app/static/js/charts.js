(function (global) {
  const registry = new Map();

  function destroyChart(id) {
    if (registry.has(id)) {
      registry.get(id).destroy();
      registry.delete(id);
    }
  }

  function destroyAll() {
    for (const chart of registry.values()) chart.destroy();
    registry.clear();
  }

  const baseTooltip = {
    backgroundColor: "rgba(16, 20, 29, 0.96)",
    titleColor: "#F8FAFC",
    bodyColor: "#CBD5E1",
    borderColor: "rgba(148, 163, 184, 0.22)",
    borderWidth: 1,
    padding: 10,
    cornerRadius: 8,
    displayColors: true,
  };

  function renderSparkline(canvasId, dataPoints, color) {
    destroyChart(canvasId);
    const canvas = document.getElementById(canvasId);
    if (!canvas || !window.Chart) return;
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 42);
    gradient.addColorStop(0, `${color}44`);
    gradient.addColorStop(1, `${color}00`);

    const chart = new window.Chart(ctx, {
      type: "line",
      data: {
        labels: dataPoints.map((_, i) => i + 1),
        datasets: [{ data: dataPoints, borderColor: color, backgroundColor: gradient, borderWidth: 2, fill: true, tension: 0.38, pointRadius: 0, pointHoverRadius: 0 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: { x: { display: false }, y: { display: false } },
        animation: { duration: 450 },
      },
    });
    registry.set(canvasId, chart);
  }

  function renderMovementLineChart(canvasId, labels, stockIn, stockOut) {
    destroyChart(canvasId);
    const canvas = document.getElementById(canvasId);
    if (!canvas || !window.Chart) return;
    const ctx = canvas.getContext("2d");

    const gradIn = ctx.createLinearGradient(0, 0, 0, 270);
    gradIn.addColorStop(0, "rgba(34, 211, 238, 0.24)");
    gradIn.addColorStop(1, "rgba(34, 211, 238, 0.0)");

    const gradOut = ctx.createLinearGradient(0, 0, 0, 270);
    gradOut.addColorStop(0, "rgba(139, 92, 246, 0.26)");
    gradOut.addColorStop(1, "rgba(139, 92, 246, 0.0)");

    const chart = new window.Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets: [
          { label: "Stock In", data: stockIn, borderColor: "#22D3EE", backgroundColor: gradIn, borderWidth: 2.2, fill: true, tension: 0.35, pointRadius: 2.5, pointHoverRadius: 5, pointBackgroundColor: "#22D3EE" },
          { label: "Stock Out", data: stockOut, borderColor: "#8B5CF6", backgroundColor: gradOut, borderWidth: 2.2, fill: true, tension: 0.35, pointRadius: 2.5, pointHoverRadius: 5, pointBackgroundColor: "#8B5CF6" },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "top", align: "end", labels: { color: "#94A3B8", usePointStyle: true, boxWidth: 8, padding: 16, font: { size: 12 } } },
          tooltip: baseTooltip,
        },
        scales: {
          x: { grid: { color: "rgba(148, 163, 184, 0.06)", drawBorder: false }, ticks: { color: "#94A3B8", font: { size: 11 } } },
          y: { beginAtZero: true, grid: { color: "rgba(148, 163, 184, 0.08)", drawBorder: false }, ticks: { color: "#94A3B8", font: { size: 11 } } },
        },
      },
    });
    registry.set(canvasId, chart);
  }

  function renderCategoryDoughnut(canvasId, categories) {
    destroyChart(canvasId);
    const canvas = document.getElementById(canvasId);
    if (!canvas || !window.Chart) return;
    const ctx = canvas.getContext("2d");

    const chart = new window.Chart(ctx, {
      type: "doughnut",
      data: {
        labels: categories.map((c) => c.name),
        datasets: [{ data: categories.map((c) => c.total_units), backgroundColor: categories.map((c) => c.color || "#8B5CF6"), borderColor: "#151A25", borderWidth: 3, hoverOffset: 6 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "68%",
        plugins: {
          legend: { display: false },
          tooltip: { ...baseTooltip, callbacks: { label: (item) => ` ${item.label}: ${Number(item.raw).toLocaleString()} units` } },
        },
      },
    });
    registry.set(canvasId, chart);
  }

  function renderMonthlyBarChart(canvasId, monthlyActivity) {
    destroyChart(canvasId);
    const canvas = document.getElementById(canvasId);
    if (!canvas || !window.Chart) return;
    const ctx = canvas.getContext("2d");

    const chart = new window.Chart(ctx, {
      type: "bar",
      data: {
        labels: monthlyActivity.map((m) => m.label),
        datasets: [
          { label: "Incoming Units", data: monthlyActivity.map((m) => m.stock_in), backgroundColor: "rgba(34, 211, 238, 0.78)", borderRadius: 6, maxBarThickness: 18 },
          { label: "Outgoing Units", data: monthlyActivity.map((m) => m.stock_out), backgroundColor: "rgba(139, 92, 246, 0.82)", borderRadius: 6, maxBarThickness: 18 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "top", align: "end", labels: { color: "#94A3B8", usePointStyle: true, boxWidth: 8, font: { size: 12 } } },
          tooltip: baseTooltip,
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#94A3B8", font: { size: 11 } } },
          y: { beginAtZero: true, grid: { color: "rgba(148, 163, 184, 0.08)" }, ticks: { color: "#94A3B8", font: { size: 11 } } },
        },
      },
    });
    registry.set(canvasId, chart);
  }

  function renderCategoryValueBarChart(canvasId, categories) {
    destroyChart(canvasId);
    const canvas = document.getElementById(canvasId);
    if (!canvas || !window.Chart) return;
    const ctx = canvas.getContext("2d");

    const chart = new window.Chart(ctx, {
      type: "bar",
      data: {
        labels: categories.map((c) => c.name),
        datasets: [{ label: "Inventory Value ($)", data: categories.map((c) => c.total_value), backgroundColor: categories.map((c) => c.color || "#8B5CF6"), borderRadius: 6, maxBarThickness: 26 }],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { ...baseTooltip, callbacks: { label: (item) => ` $${Number(item.raw).toLocaleString()}` } },
        },
        scales: {
          x: { beginAtZero: true, grid: { color: "rgba(148, 163, 184, 0.08)" }, ticks: { color: "#94A3B8", font: { size: 11 }, callback: (v) => "$" + Number(v).toLocaleString() } },
          y: { grid: { display: false }, ticks: { color: "#CBD5E1", font: { size: 12 } } },
        },
      },
    });
    registry.set(canvasId, chart);
  }

  global.StockFlowCharts = {
    destroyChart, destroyAll, renderSparkline, renderMovementLineChart,
    renderCategoryDoughnut, renderMonthlyBarChart, renderCategoryValueBarChart,
  };
})(window);
