import csv
import io
from collections import defaultdict
from datetime import datetime, timedelta

from app.models.category import Category
from app.models.product import Product, compute_stock_status
from app.models.transaction import StockTransaction
from app.models.user import utcnow_naive
from app.services.inventory_service import _parse_date


def _pct_change(current: float, previous: float) -> float:
    if previous == 0:
        return 100.0 if current > 0 else 0.0
    return round(((current - previous) / abs(previous)) * 100.0, 1)


def _month_start(dt: datetime, offset_months: int = 0) -> datetime:
    total_months = dt.year * 12 + (dt.month - 1) + offset_months
    year = total_months // 12
    month = (total_months % 12) + 1
    return datetime(year, month, 1)


def _reconstruct_state_at(products: list[Product], all_txs: list[StockTransaction], cutoff: datetime) -> dict:
    post_delta = defaultdict(int)
    for tx in all_txs:
        if tx.transaction_date > cutoff:
            if tx.movement_type == "in":
                post_delta[tx.product_id] += tx.quantity
            else:
                post_delta[tx.product_id] -= tx.quantity

    total_products = 0
    total_units = 0
    low_stock_items = 0
    total_value = 0.0

    for p in products:
        if p.created_at <= cutoff:
            total_products += 1
            hist_qty = max(0, p.quantity - post_delta[p.id])
            total_units += hist_qty
            total_value += hist_qty * float(p.unit_price or 0)
            st = compute_stock_status(hist_qty, p.min_threshold)
            if st in ("low", "critical", "out_of_stock"):
                low_stock_items += 1

    return {
        "total_products": total_products,
        "total_units": total_units,
        "low_stock_items": low_stock_items,
        "inventory_value": round(total_value, 2),
    }


def get_overview_data(period: str = "monthly") -> dict:
    now = utcnow_naive()
    cutoff_30d = now - timedelta(days=30)

    products = Product.query.all()
    all_txs = StockTransaction.query.order_by(StockTransaction.transaction_date.asc()).all()

    cur_products = len(products)
    cur_units = sum(p.quantity for p in products)
    cur_low = sum(1 for p in products if p.status in ("low", "critical", "out_of_stock"))
    cur_value = round(sum(p.total_value for p in products), 2)

    prev = _reconstruct_state_at(products, all_txs, cutoff_30d)

    spark_products, spark_units, spark_low, spark_value = [], [], [], []
    for step in range(9, -1, -1):
        pt = now - timedelta(days=step * 3)
        snap = _reconstruct_state_at(products, all_txs, pt)
        spark_products.append(snap["total_products"])
        spark_units.append(snap["total_units"])
        spark_low.append(snap["low_stock_items"])
        spark_value.append(snap["inventory_value"])

    kpis = {
        "total_products": {
            "value": cur_products,
            "previous": prev["total_products"],
            "change_pct": _pct_change(cur_products, prev["total_products"]),
            "sparkline": spark_products,
        },
        "total_units": {
            "value": cur_units,
            "previous": prev["total_units"],
            "change_pct": _pct_change(cur_units, prev["total_units"]),
            "sparkline": spark_units,
        },
        "low_stock_items": {
            "value": cur_low,
            "previous": prev["low_stock_items"],
            "change_pct": _pct_change(cur_low, prev["low_stock_items"]),
            "sparkline": spark_low,
        },
        "inventory_value": {
            "value": cur_value,
            "previous": prev["inventory_value"],
            "change_pct": _pct_change(cur_value, prev["inventory_value"]),
            "sparkline": spark_value,
        },
    }

    chart_labels, stock_in_series, stock_out_series = [], [], []
    if period == "weekly":
        week_buckets_in = defaultdict(int)
        week_buckets_out = defaultdict(int)
        current_monday = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        week_starts = [current_monday - timedelta(weeks=i) for i in range(11, -1, -1)]
        earliest = week_starts[0]

        for tx in all_txs:
            if tx.transaction_date >= earliest:
                tx_monday = (tx.transaction_date - timedelta(days=tx.transaction_date.weekday())).replace(
                    hour=0, minute=0, second=0, microsecond=0
                )
                key = tx_monday.strftime("%Y-%m-%d")
                if tx.movement_type == "in":
                    week_buckets_in[key] += tx.quantity
                else:
                    week_buckets_out[key] += tx.quantity

        for ws in week_starts:
            key = ws.strftime("%Y-%m-%d")
            chart_labels.append(ws.strftime("%b %d"))
            stock_in_series.append(week_buckets_in[key])
            stock_out_series.append(week_buckets_out[key])
    else:
        month_buckets_in = defaultdict(int)
        month_buckets_out = defaultdict(int)
        month_starts = [_month_start(now, -i) for i in range(11, -1, -1)]
        earliest = month_starts[0]

        for tx in all_txs:
            if tx.transaction_date >= earliest:
                key = tx.transaction_date.strftime("%Y-%m")
                if tx.movement_type == "in":
                    month_buckets_in[key] += tx.quantity
                else:
                    month_buckets_out[key] += tx.quantity

        for ms in month_starts:
            key = ms.strftime("%Y-%m")
            chart_labels.append(ms.strftime("%b %Y"))
            stock_in_series.append(month_buckets_in[key])
            stock_out_series.append(month_buckets_out[key])

    categories = Category.query.order_by(Category.name.asc()).all()
    category_distribution = []
    for c in categories:
        c_products = [p for p in products if p.category_id == c.id]
        category_distribution.append(
            {
                "id": c.id,
                "name": c.name,
                "color": c.color,
                "product_count": len(c_products),
                "total_units": sum(p.quantity for p in c_products),
                "total_value": round(sum(p.total_value for p in c_products), 2),
            }
        )

    recent_txs = (
        StockTransaction.query.order_by(StockTransaction.transaction_date.desc(), StockTransaction.id.desc())
        .limit(8)
        .all()
    )

    severity_rank = {"out_of_stock": 0, "critical": 1, "low": 2}
    alert_products = sorted(
        [p for p in products if p.status in severity_rank],
        key=lambda p: (severity_rank[p.status], p.quantity),
    )[:8]

    moved_30d = defaultdict(int)
    for tx in all_txs:
        if tx.transaction_date >= cutoff_30d:
            moved_30d[tx.product_id] += tx.quantity

    top_products = sorted(products, key=lambda p: (p.total_value, moved_30d[p.id]), reverse=True)[:6]
    top_products_data = []
    for p in top_products:
        d = p.to_dict()
        d["moved_30d"] = moved_30d[p.id]
        top_products_data.append(d)

    return {
        "kpis": kpis,
        "movement_chart": {
            "period": "weekly" if period == "weekly" else "monthly",
            "labels": chart_labels,
            "stock_in": stock_in_series,
            "stock_out": stock_out_series,
        },
        "category_distribution": category_distribution,
        "recent_transactions": [t.to_dict() for t in recent_txs],
        "low_stock_alerts": [p.to_dict() for p in alert_products],
        "top_products": top_products_data,
    }


def get_reports_data(start_date: str | None = None, end_date: str | None = None) -> dict:
    now = utcnow_naive()
    start_dt = _parse_date(start_date) if start_date else (now - timedelta(days=365))
    if end_date:
        end_dt = _parse_date(end_date)
        if len(str(end_date).strip()) == 10:
            end_dt = end_dt.replace(hour=23, minute=59, second=59)
    else:
        end_dt = now

    products = Product.query.all()
    categories = Category.query.order_by(Category.name.asc()).all()
    txs = (
        StockTransaction.query.filter(
            StockTransaction.transaction_date >= start_dt,
            StockTransaction.transaction_date <= end_dt,
        )
        .order_by(StockTransaction.transaction_date.asc())
        .all()
    )

    total_value = round(sum(p.total_value for p in products), 2)
    total_units = sum(p.quantity for p in products)
    total_in = sum(t.quantity for t in txs if t.movement_type == "in")
    total_out = sum(t.quantity for t in txs if t.movement_type == "out")
    in_value = round(sum(t.quantity * float(t.product.unit_price) for t in txs if t.movement_type == "in" and t.product), 2)
    out_value = round(sum(t.quantity * float(t.product.unit_price) for t in txs if t.movement_type == "out" and t.product), 2)

    month_starts = [_month_start(end_dt, -i) for i in range(11, -1, -1)]
    m_in, m_out, m_count = defaultdict(int), defaultdict(int), defaultdict(int)
    for t in txs:
        key = t.transaction_date.strftime("%Y-%m")
        m_count[key] += 1
        if t.movement_type == "in":
            m_in[key] += t.quantity
        else:
            m_out[key] += t.quantity

    monthly_activity = [
        {
            "month": ms.strftime("%Y-%m"),
            "label": ms.strftime("%b %Y"),
            "stock_in": m_in[ms.strftime("%Y-%m")],
            "stock_out": m_out[ms.strftime("%Y-%m")],
            "net_change": m_in[ms.strftime("%Y-%m")] - m_out[ms.strftime("%Y-%m")],
            "transaction_count": m_count[ms.strftime("%Y-%m")],
        }
        for ms in month_starts
    ]

    category_breakdown = []
    for c in categories:
        c_items = [p for p in products if p.category_id == c.id]
        val = round(sum(p.total_value for p in c_items), 2)
        units = sum(p.quantity for p in c_items)
        share_pct = round((val / total_value) * 100.0, 1) if total_value > 0 else 0.0
        category_breakdown.append(
            {
                "id": c.id,
                "name": c.name,
                "color": c.color,
                "product_count": len(c_items),
                "total_units": units,
                "total_value": val,
                "value_share_pct": share_pct,
            }
        )
    category_breakdown.sort(key=lambda x: x["total_value"], reverse=True)

    status_counts = {"healthy": 0, "low": 0, "critical": 0, "out_of_stock": 0}
    low_stock_rows = []
    for p in products:
        status_counts[p.status] += 1
        if p.status in ("out_of_stock", "critical", "low"):
            target_level = max(p.min_threshold * 2, 10)
            recommended_order = max(0, target_level - p.quantity)
            low_stock_rows.append(
                {
                    "id": p.id,
                    "name": p.name,
                    "sku": p.sku,
                    "category_name": p.category.name if p.category else "",
                    "supplier_name": p.supplier.name if p.supplier else "",
                    "quantity": p.quantity,
                    "min_threshold": p.min_threshold,
                    "status": p.status,
                    "deficit": max(0, p.min_threshold - p.quantity),
                    "recommended_order": recommended_order,
                    "estimated_restock_cost": round(recommended_order * float(p.unit_price or 0), 2),
                }
            )
    rank = {"out_of_stock": 0, "critical": 1, "low": 2}
    low_stock_rows.sort(key=lambda r: (rank[r["status"]], r["quantity"]))

    moved_stats = {}
    for t in txs:
        if t.product_id not in moved_stats:
            moved_stats[t.product_id] = {
                "product_id": t.product_id,
                "name": t.product.name if t.product else "Unknown",
                "sku": t.product.sku if t.product else "",
                "category_name": t.product.category.name if (t.product and t.product.category) else "",
                "stock_in": 0,
                "stock_out": 0,
                "total_moved": 0,
                "transaction_count": 0,
                "current_stock": t.product.quantity if t.product else 0,
                "status": t.product.status if t.product else "out_of_stock",
            }
        entry = moved_stats[t.product_id]
        entry["transaction_count"] += 1
        entry["total_moved"] += t.quantity
        if t.movement_type == "in":
            entry["stock_in"] += t.quantity
        else:
            entry["stock_out"] += t.quantity

    most_moved = sorted(moved_stats.values(), key=lambda x: x["total_moved"], reverse=True)[:10]

    return {
        "filters": {
            "start_date": start_dt.strftime("%Y-%m-%d"),
            "end_date": end_dt.strftime("%Y-%m-%d"),
        },
        "summary": {
            "total_products": len(products),
            "total_units": total_units,
            "inventory_value": total_value,
            "period_stock_in": total_in,
            "period_stock_out": total_out,
            "period_net_units": total_in - total_out,
            "period_in_value": in_value,
            "period_out_value": out_value,
            "period_transactions": len(txs),
            "status_counts": status_counts,
        },
        "monthly_activity": monthly_activity,
        "category_distribution": category_breakdown,
        "low_stock_analysis": low_stock_rows,
        "most_moved_products": most_moved,
    }


def export_report_csv(report_type: str, start_date: str | None = None, end_date: str | None = None) -> tuple[str, str]:
    buf = io.StringIO()
    writer = csv.writer(buf)

    if report_type == "movements":
        now = utcnow_naive()
        start_dt = _parse_date(start_date) if start_date else (now - timedelta(days=365))
        end_dt = _parse_date(end_date) if end_date else now
        if end_date and len(str(end_date).strip()) == 10:
            end_dt = end_dt.replace(hour=23, minute=59, second=59)

        txs = (
            StockTransaction.query.filter(
                StockTransaction.transaction_date >= start_dt,
                StockTransaction.transaction_date <= end_dt,
            )
            .order_by(StockTransaction.transaction_date.desc())
            .all()
        )
        writer.writerow(["ID", "Date", "Type", "Product", "SKU", "Quantity", "Balance After", "Reference", "Recorded By", "Notes"])
        for t in txs:
            writer.writerow([
                t.id,
                t.transaction_date.strftime("%Y-%m-%d %H:%M"),
                t.movement_type.upper(),
                t.product.name if t.product else "",
                t.product.sku if t.product else "",
                t.quantity,
                t.balance_after,
                t.reference_number,
                t.created_by_user.full_name if t.created_by_user else "System",
                t.notes,
            ])
        return "stockflow-movements.csv", buf.getvalue()

    if report_type == "low_stock":
        data = get_reports_data(start_date, end_date)
        writer.writerow(["Product ID", "Name", "SKU", "Category", "Supplier", "Current Qty", "Min Threshold", "Status", "Recommended Order", "Estimated Cost ($)"])
        for r in data["low_stock_analysis"]:
            writer.writerow([
                r["id"], r["name"], r["sku"], r["category_name"], r["supplier_name"],
                r["quantity"], r["min_threshold"], r["status"], r["recommended_order"], f"{r['estimated_restock_cost']:.2f}",
            ])
        return "stockflow-low-stock.csv", buf.getvalue()

    products = Product.query.order_by(Product.name.asc()).all()
    writer.writerow(["ID", "Name", "SKU", "Category", "Supplier", "Unit Price ($)", "Quantity", "Min Threshold", "Status", "Total Value ($)", "Date Added"])
    for p in products:
        writer.writerow([
            p.id,
            p.name,
            p.sku,
            p.category.name if p.category else "",
            p.supplier.name if p.supplier else "",
            f"{float(p.unit_price):.2f}",
            p.quantity,
            p.min_threshold,
            p.status,
            f"{p.total_value:.2f}",
            p.created_at.strftime("%Y-%m-%d") if p.created_at else "",
        ])
    return "stockflow-inventory-valuation.csv", buf.getvalue()
