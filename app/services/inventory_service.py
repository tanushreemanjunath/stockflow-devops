from datetime import datetime
from decimal import Decimal, InvalidOperation
import re
from sqlalchemy import asc, desc, or_

from app.extensions import db
from app.models.category import Category
from app.models.product import Product
from app.models.supplier import Supplier
from app.models.transaction import StockTransaction
from app.models.user import utcnow_naive
from app.services.exceptions import ServiceError
from app.services.notification_service import create_movement_and_stock_notifications

COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
ALLOWED_ICONS = {
    "package", "cpu", "server", "hard-drive", "cable", "wrench", "box", "layers",
    "shield", "zap", "truck", "barcode", "circuit-board", "database", "monitor", "smartphone",
}


def _parse_int(value, field_name: str, minimum: int = 0) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        raise ServiceError(f"{field_name} must be a valid integer.", 400, "invalid_integer")
    if parsed < minimum:
        raise ServiceError(f"{field_name} must be at least {minimum}.", 400, "out_of_range")
    return parsed


def _parse_decimal(value, field_name: str, minimum: Decimal = Decimal("0.00")) -> Decimal:
    try:
        parsed = Decimal(str(value)).quantize(Decimal("0.01"))
    except (TypeError, ValueError, InvalidOperation):
        raise ServiceError(f"{field_name} must be a valid decimal number.", 400, "invalid_decimal")
    if parsed < minimum:
        raise ServiceError(f"{field_name} cannot be less than {minimum}.", 400, "out_of_range")
    return parsed


def _parse_date(value: str | None) -> datetime:
    if not value:
        return utcnow_naive()
    cleaned = str(value).strip()
    for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(cleaned.replace("Z", "")[:19], fmt)
        except ValueError:
            continue
    raise ServiceError("Invalid date format. Use YYYY-MM-DD or ISO-8601 format.", 400, "invalid_date")


def list_categories() -> list[dict]:
    cats = Category.query.order_by(Category.name.asc()).all()
    return [c.to_dict(include_stats=True) for c in cats]


def create_category(data: dict) -> dict:
    name = (data.get("name") or "").strip()
    if len(name) < 2 or len(name) > 100:
        raise ServiceError("Category name must be between 2 and 100 characters.", 400, "invalid_name")
    if Category.query.filter(db.func.lower(Category.name) == name.lower()).first():
        raise ServiceError(f"Category '{name}' already exists.", 409, "duplicate_category")

    icon = (data.get("icon") or "package").strip().lower()
    if icon not in ALLOWED_ICONS:
        icon = "package"

    color = (data.get("color") or "#8B5CF6").strip()
    if not COLOR_RE.match(color):
        color = "#8B5CF6"

    description = (data.get("description") or "").strip()[:500]
    cat = Category(name=name, description=description, icon=icon, color=color)
    db.session.add(cat)
    db.session.commit()
    return cat.to_dict(include_stats=True)


def update_category(category_id: int, data: dict) -> dict:
    cat = db.session.get(Category, category_id)
    if not cat:
        raise ServiceError("Category not found.", 404, "not_found")

    if "name" in data:
        name = (data.get("name") or "").strip()
        if len(name) < 2 or len(name) > 100:
            raise ServiceError("Category name must be between 2 and 100 characters.", 400, "invalid_name")
        dup = Category.query.filter(db.func.lower(Category.name) == name.lower(), Category.id != cat.id).first()
        if dup:
            raise ServiceError(f"Category '{name}' already exists.", 409, "duplicate_category")
        cat.name = name

    if "description" in data:
        cat.description = (data.get("description") or "").strip()[:500]

    if "icon" in data and data.get("icon"):
        icon = str(data["icon"]).strip().lower()
        cat.icon = icon if icon in ALLOWED_ICONS else cat.icon

    if "color" in data and data.get("color"):
        color = str(data["color"]).strip()
        if COLOR_RE.match(color):
            cat.color = color

    db.session.commit()
    return cat.to_dict(include_stats=True)


def delete_category(category_id: int) -> None:
    cat = db.session.get(Category, category_id)
    if not cat:
        raise ServiceError("Category not found.", 404, "not_found")
    linked_count = Product.query.filter_by(category_id=cat.id).count()
    if linked_count > 0:
        raise ServiceError(
            f"Cannot delete category '{cat.name}' because {linked_count} product(s) are currently assigned to it. "
            "Reassign those products to another category first.",
            409,
            "category_in_use",
            {"linked_products": linked_count},
        )
    db.session.delete(cat)
    db.session.commit()


def get_category_products(category_id: int) -> dict:
    cat = db.session.get(Category, category_id)
    if not cat:
        raise ServiceError("Category not found.", 404, "not_found")
    products = Product.query.filter_by(category_id=cat.id).order_by(Product.name.asc()).all()
    return {
        "category": cat.to_dict(include_stats=True),
        "products": [p.to_dict() for p in products],
    }


def list_suppliers(search: str = "") -> list[dict]:
    query = Supplier.query
    if search:
        like = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Supplier.name.ilike(like),
                Supplier.contact_name.ilike(like),
                Supplier.email.ilike(like),
                Supplier.phone.ilike(like),
            )
        )
    suppliers = query.order_by(Supplier.name.asc()).all()
    return [s.to_dict(include_stats=True) for s in suppliers]


def get_supplier_detail(supplier_id: int) -> dict:
    supplier = db.session.get(Supplier, supplier_id)
    if not supplier:
        raise ServiceError("Supplier not found.", 404, "not_found")
    products = Product.query.filter_by(supplier_id=supplier.id).order_by(Product.name.asc()).all()
    product_ids = [p.id for p in products]
    transactions = []
    if product_ids:
        txs = (
            StockTransaction.query.filter(StockTransaction.product_id.in_(product_ids))
            .order_by(StockTransaction.transaction_date.desc(), StockTransaction.id.desc())
            .limit(50)
            .all()
        )
        transactions = [t.to_dict() for t in txs]
    return {
        "supplier": supplier.to_dict(include_stats=True),
        "products": [p.to_dict() for p in products],
        "transactions": transactions,
    }


def create_supplier(data: dict) -> dict:
    name = (data.get("name") or "").strip()
    if len(name) < 2 or len(name) > 150:
        raise ServiceError("Supplier name must be between 2 and 150 characters.", 400, "invalid_name")
    if Supplier.query.filter(db.func.lower(Supplier.name) == name.lower()).first():
        raise ServiceError(f"Supplier '{name}' already exists.", 409, "duplicate_supplier")

    supplier = Supplier(
        name=name,
        contact_name=(data.get("contact_name") or "").strip()[:120],
        email=(data.get("email") or "").strip()[:180],
        phone=(data.get("phone") or "").strip()[:50],
        address=(data.get("address") or "").strip()[:350],
        notes=(data.get("notes") or "").strip()[:500],
    )
    db.session.add(supplier)
    db.session.commit()
    return supplier.to_dict(include_stats=True)


def update_supplier(supplier_id: int, data: dict) -> dict:
    supplier = db.session.get(Supplier, supplier_id)
    if not supplier:
        raise ServiceError("Supplier not found.", 404, "not_found")

    if "name" in data:
        name = (data.get("name") or "").strip()
        if len(name) < 2 or len(name) > 150:
            raise ServiceError("Supplier name must be between 2 and 150 characters.", 400, "invalid_name")
        dup = Supplier.query.filter(db.func.lower(Supplier.name) == name.lower(), Supplier.id != supplier.id).first()
        if dup:
            raise ServiceError(f"Supplier '{name}' already exists.", 409, "duplicate_supplier")
        supplier.name = name

    for field, max_len in (("contact_name", 120), ("email", 180), ("phone", 50), ("address", 350), ("notes", 500)):
        if field in data:
            setattr(supplier, field, (data.get(field) or "").strip()[:max_len])

    db.session.commit()
    return supplier.to_dict(include_stats=True)


def delete_supplier(supplier_id: int) -> None:
    supplier = db.session.get(Supplier, supplier_id)
    if not supplier:
        raise ServiceError("Supplier not found.", 404, "not_found")
    linked_count = Product.query.filter_by(supplier_id=supplier.id).count()
    if linked_count > 0:
        raise ServiceError(
            f"Cannot delete supplier '{supplier.name}' because {linked_count} product(s) are currently linked to it. "
            "Reassign those products to another supplier first.",
            409,
            "supplier_in_use",
            {"linked_products": linked_count},
        )
    db.session.delete(supplier)
    db.session.commit()


def list_products(
    search: str = "",
    category_id: int | None = None,
    supplier_id: int | None = None,
    status: str = "",
    sort_by: str = "created_at",
    sort_dir: str = "desc",
    page: int = 1,
    per_page: int = 12,
) -> dict:
    query = Product.query.join(Category).join(Supplier)

    if search:
        like = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Product.name.ilike(like),
                Product.sku.ilike(like),
                Product.description.ilike(like),
                Category.name.ilike(like),
                Supplier.name.ilike(like),
            )
        )

    if category_id:
        query = query.filter(Product.category_id == category_id)
    if supplier_id:
        query = query.filter(Product.supplier_id == supplier_id)

    sort_map = {
        "id": Product.id,
        "name": Product.name,
        "sku": Product.sku,
        "unit_price": Product.unit_price,
        "quantity": Product.quantity,
        "min_threshold": Product.min_threshold,
        "category": Category.name,
        "supplier": Supplier.name,
        "created_at": Product.created_at,
    }
    sort_col = sort_map.get(sort_by, Product.created_at)
    order_fn = asc if str(sort_dir).lower() == "asc" else desc

    all_matching = query.order_by(order_fn(sort_col), Product.id.desc()).all()

    if status and status in ("healthy", "low", "critical", "out_of_stock"):
        all_matching = [p for p in all_matching if p.status == status]

    total = len(all_matching)
    page = max(1, int(page))
    per_page = max(1, min(int(per_page), 100))
    total_pages = max(1, (total + per_page - 1) // per_page)
    page = min(page, total_pages)

    start = (page - 1) * per_page
    end = start + per_page
    items = [p.to_dict() for p in all_matching[start:end]]

    return {
        "items": items,
        "pagination": {
            "page": page,
            "per_page": per_page,
            "total": total,
            "total_pages": total_pages,
        },
    }


def get_product_detail(product_id: int) -> dict:
    product = db.session.get(Product, product_id)
    if not product:
        raise ServiceError("Product not found.", 404, "not_found")
    txs = (
        StockTransaction.query.filter_by(product_id=product.id)
        .order_by(StockTransaction.transaction_date.desc(), StockTransaction.id.desc())
        .limit(50)
        .all()
    )
    return {
        "product": product.to_dict(),
        "transactions": [t.to_dict() for t in txs],
        "transaction_count": StockTransaction.query.filter_by(product_id=product.id).count(),
    }


def create_product(data: dict, user_id: int | None) -> dict:
    name = (data.get("name") or "").strip()
    if len(name) < 2 or len(name) > 160:
        raise ServiceError("Product name must be between 2 and 160 characters.", 400, "invalid_name")

    sku = (data.get("sku") or "").strip().upper()
    if len(sku) < 2 or len(sku) > 64:
        raise ServiceError("SKU must be between 2 and 64 characters.", 400, "invalid_sku")
    if Product.query.filter(db.func.upper(Product.sku) == sku).first():
        raise ServiceError(f"A product with SKU '{sku}' already exists.", 409, "duplicate_sku")

    category_id = _parse_int(data.get("category_id"), "Category", 1)
    if not db.session.get(Category, category_id):
        raise ServiceError("Selected category does not exist.", 404, "invalid_category")

    supplier_id = _parse_int(data.get("supplier_id"), "Supplier", 1)
    if not db.session.get(Supplier, supplier_id):
        raise ServiceError("Selected supplier does not exist.", 404, "invalid_supplier")

    unit_price = _parse_decimal(data.get("unit_price", 0), "Unit price", Decimal("0.00"))
    opening_qty = _parse_int(data.get("quantity", 0), "Opening quantity", 0)
    min_threshold = _parse_int(data.get("min_threshold", 10), "Minimum threshold", 0)
    description = (data.get("description") or "").strip()

    try:
        product = Product(
            name=name,
            sku=sku,
            category_id=category_id,
            supplier_id=supplier_id,
            description=description,
            unit_price=unit_price,
            quantity=opening_qty,
            min_threshold=min_threshold,
        )
        db.session.add(product)
        db.session.flush()

        if opening_qty > 0:
            opening_tx = StockTransaction(
                product_id=product.id,
                movement_type="in",
                quantity=opening_qty,
                balance_after=opening_qty,
                reference_number=f"OPENING-{sku}"[:80],
                notes="Initial opening stock recorded on product creation",
                transaction_date=utcnow_naive(),
                created_by=user_id,
            )
            db.session.add(opening_tx)
            db.session.flush()
            create_movement_and_stock_notifications(product, opening_tx)

        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    return product.to_dict()


def update_product(product_id: int, data: dict) -> dict:
    product = db.session.get(Product, product_id)
    if not product:
        raise ServiceError("Product not found.", 404, "not_found")

    if "quantity" in data and data["quantity"] is not None:
        attempted_qty = _parse_int(data["quantity"], "Quantity", 0)
        if attempted_qty != product.quantity:
            raise ServiceError(
                "Stock quantity cannot be edited directly. Record an incoming or outgoing stock movement instead.",
                400,
                "direct_quantity_edit_forbidden",
            )

    if "name" in data:
        name = (data.get("name") or "").strip()
        if len(name) < 2 or len(name) > 160:
            raise ServiceError("Product name must be between 2 and 160 characters.", 400, "invalid_name")
        product.name = name

    if "sku" in data:
        sku = (data.get("sku") or "").strip().upper()
        if len(sku) < 2 or len(sku) > 64:
            raise ServiceError("SKU must be between 2 and 64 characters.", 400, "invalid_sku")
        dup = Product.query.filter(db.func.upper(Product.sku) == sku, Product.id != product.id).first()
        if dup:
            raise ServiceError(f"Another product already uses SKU '{sku}'.", 409, "duplicate_sku")
        product.sku = sku

    if "category_id" in data:
        category_id = _parse_int(data.get("category_id"), "Category", 1)
        if not db.session.get(Category, category_id):
            raise ServiceError("Selected category does not exist.", 404, "invalid_category")
        product.category_id = category_id

    if "supplier_id" in data:
        supplier_id = _parse_int(data.get("supplier_id"), "Supplier", 1)
        if not db.session.get(Supplier, supplier_id):
            raise ServiceError("Selected supplier does not exist.", 404, "invalid_supplier")
        product.supplier_id = supplier_id

    if "unit_price" in data:
        product.unit_price = _parse_decimal(data.get("unit_price"), "Unit price", Decimal("0.00"))

    if "min_threshold" in data:
        product.min_threshold = _parse_int(data.get("min_threshold"), "Minimum threshold", 0)

    if "description" in data:
        product.description = (data.get("description") or "").strip()

    db.session.commit()
    return product.to_dict()


def delete_product(product_id: int) -> None:
    product = db.session.get(Product, product_id)
    if not product:
        raise ServiceError("Product not found.", 404, "not_found")

    tx_count = StockTransaction.query.filter_by(product_id=product.id).count()
    if tx_count > 0:
        raise ServiceError(
            f"Cannot delete product '{product.name}' ({product.sku}) because it is referenced by "
            f"{tx_count} immutable stock transaction(s). Historical movements must be preserved for auditability.",
            409,
            "product_has_transactions",
            {"transaction_count": tx_count},
        )
    db.session.delete(product)
    db.session.commit()


def record_stock_movement(data: dict, user_id: int | None) -> dict:
    """
    Atomically update product stock and insert a StockTransaction with row-level locking.
    Stock is guaranteed never to become negative.
    """
    product_id = _parse_int(data.get("product_id"), "Product", 1)
    movement_type = (data.get("movement_type") or "").strip().lower()
    if movement_type not in ("in", "out"):
        raise ServiceError("Movement type must be 'in' or 'out'.", 400, "invalid_movement_type")

    quantity = _parse_int(data.get("quantity"), "Quantity", 1)
    reference_number = (data.get("reference_number") or "").strip()
    if len(reference_number) < 2 or len(reference_number) > 80:
        raise ServiceError("Reference number must be between 2 and 80 characters.", 400, "invalid_reference")

    notes = (data.get("notes") or "").strip()[:500]
    tx_date = _parse_date(data.get("transaction_date"))

    try:
        product = db.session.query(Product).filter(Product.id == product_id).with_for_update().first()
        if not product:
            db.session.rollback()
            raise ServiceError("Selected product does not exist.", 404, "not_found")

        if movement_type == "out":
            if product.quantity < quantity:
                db.session.rollback()
                raise ServiceError(
                    f"Insufficient stock for '{product.name}' ({product.sku}). "
                    f"Available: {product.quantity} unit(s), requested: {quantity} unit(s).",
                    400,
                    "insufficient_stock",
                    {"available": product.quantity, "requested": quantity},
                )
            new_balance = product.quantity - quantity
        else:
            new_balance = product.quantity + quantity

        product.quantity = new_balance

        tx = StockTransaction(
            product_id=product.id,
            movement_type=movement_type,
            quantity=quantity,
            balance_after=new_balance,
            reference_number=reference_number,
            notes=notes,
            transaction_date=tx_date,
            created_by=user_id,
        )
        db.session.add(tx)
        db.session.flush()

        create_movement_and_stock_notifications(product, tx)
        db.session.commit()
    except ServiceError:
        raise
    except Exception:
        db.session.rollback()
        raise

    return {
        "transaction": tx.to_dict(),
        "product": product.to_dict(),
    }


def list_transactions(
    search: str = "",
    movement_type: str = "",
    product_id: int | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    page: int = 1,
    per_page: int = 15,
) -> dict:
    query = StockTransaction.query.join(Product)

    if search:
        like = f"%{search.strip()}%"
        query = query.filter(
            or_(
                StockTransaction.reference_number.ilike(like),
                StockTransaction.notes.ilike(like),
                Product.name.ilike(like),
                Product.sku.ilike(like),
            )
        )

    if movement_type in ("in", "out"):
        query = query.filter(StockTransaction.movement_type == movement_type)

    if product_id:
        query = query.filter(StockTransaction.product_id == product_id)

    if start_date:
        start_dt = _parse_date(start_date)
        query = query.filter(StockTransaction.transaction_date >= start_dt)

    if end_date:
        end_dt = _parse_date(end_date)
        if len(str(end_date).strip()) == 10:
            end_dt = end_dt.replace(hour=23, minute=59, second=59)
        query = query.filter(StockTransaction.transaction_date <= end_dt)

    total = query.count()
    page = max(1, int(page))
    per_page = max(1, min(int(per_page), 100))
    total_pages = max(1, (total + per_page - 1) // per_page)
    page = min(page, total_pages)

    txs = (
        query.order_by(StockTransaction.transaction_date.desc(), StockTransaction.id.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )

    return {
        "items": [t.to_dict() for t in txs],
        "pagination": {
            "page": page,
            "per_page": per_page,
            "total": total,
            "total_pages": total_pages,
        },
    }


def global_search(q: str) -> dict:
    term = (q or "").strip()
    if len(term) < 2:
        return {"products": [], "categories": [], "suppliers": [], "transactions": []}

    like = f"%{term}%"
    products = (
        Product.query.filter(or_(Product.name.ilike(like), Product.sku.ilike(like)))
        .order_by(Product.name.asc())
        .limit(6)
        .all()
    )
    categories = (
        Category.query.filter(or_(Category.name.ilike(like), Category.description.ilike(like)))
        .order_by(Category.name.asc())
        .limit(4)
        .all()
    )
    suppliers = (
        Supplier.query.filter(or_(Supplier.name.ilike(like), Supplier.contact_name.ilike(like)))
        .order_by(Supplier.name.asc())
        .limit(4)
        .all()
    )
    transactions = (
        StockTransaction.query.join(Product)
        .filter(
            or_(
                StockTransaction.reference_number.ilike(like),
                Product.sku.ilike(like),
                Product.name.ilike(like),
            )
        )
        .order_by(StockTransaction.transaction_date.desc())
        .limit(5)
        .all()
    )

    return {
        "products": [p.to_dict() for p in products],
        "categories": [c.to_dict(include_stats=True) for c in categories],
        "suppliers": [s.to_dict(include_stats=True) for s in suppliers],
        "transactions": [t.to_dict() for t in transactions],
    }
