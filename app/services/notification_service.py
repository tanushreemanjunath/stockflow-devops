from app.extensions import db
from app.models.notification import Notification
from app.models.product import Product
from app.models.transaction import StockTransaction
from app.services.exceptions import ServiceError


def create_movement_and_stock_notifications(product: Product, tx: StockTransaction) -> None:
    """Create movement and threshold alert notifications within the current DB transaction."""
    action_label = "Stock In" if tx.movement_type == "in" else "Stock Out"
    verb = "received into" if tx.movement_type == "in" else "dispatched from"
    db.session.add(
        Notification(
            notification_type="movement",
            severity="info",
            title=f"{action_label}: {product.name}",
            message=(
                f"{tx.quantity} unit(s) {verb} warehouse (Ref: {tx.reference_number}). "
                f"New balance: {product.quantity} unit(s)."
            ),
            product_id=product.id,
            transaction_id=tx.id,
            is_read=False,
        )
    )

    status = product.status
    if status == "out_of_stock":
        db.session.add(
            Notification(
                notification_type="out_of_stock",
                severity="danger",
                title=f"Out of Stock: {product.name}",
                message=(
                    f"{product.name} ({product.sku}) has reached 0 units. "
                    f"Minimum threshold is {product.min_threshold} units. Immediate reorder required."
                ),
                product_id=product.id,
                transaction_id=tx.id,
                is_read=False,
            )
        )
    elif status == "critical":
        db.session.add(
            Notification(
                notification_type="critical",
                severity="danger",
                title=f"Critical Stock: {product.name}",
                message=(
                    f"{product.name} ({product.sku}) is critically low at {product.quantity} unit(s) "
                    f"(<= 50% of threshold {product.min_threshold})."
                ),
                product_id=product.id,
                transaction_id=tx.id,
                is_read=False,
            )
        )
    elif status == "low":
        db.session.add(
            Notification(
                notification_type="low",
                severity="warning",
                title=f"Low Stock Warning: {product.name}",
                message=(
                    f"{product.name} ({product.sku}) dropped to {product.quantity} unit(s), "
                    f"at or below minimum threshold ({product.min_threshold})."
                ),
                product_id=product.id,
                transaction_id=tx.id,
                is_read=False,
            )
        )


def list_notifications(filter_type: str | None = None, unread_only: bool = False, limit: int = 30) -> dict:
    query = Notification.query
    if filter_type and filter_type in ("out_of_stock", "critical", "low", "movement"):
        query = query.filter(Notification.notification_type == filter_type)
    elif filter_type == "alerts":
        query = query.filter(Notification.notification_type.in_(["out_of_stock", "critical", "low"]))
    if unread_only:
        query = query.filter(Notification.is_read.is_(False))

    limit = max(1, min(int(limit), 100))
    items = query.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(limit).all()
    unread_count = Notification.query.filter(Notification.is_read.is_(False)).count()
    return {
        "items": [n.to_dict() for n in items],
        "unread_count": unread_count,
    }


def mark_notification_read(notification_id: int, is_read: bool = True) -> dict:
    notif = db.session.get(Notification, notification_id)
    if not notif:
        raise ServiceError("Notification not found.", 404, "not_found")
    notif.is_read = bool(is_read)
    db.session.commit()
    unread_count = Notification.query.filter(Notification.is_read.is_(False)).count()
    return {"notification": notif.to_dict(), "unread_count": unread_count}


def mark_all_notifications_read() -> dict:
    Notification.query.filter(Notification.is_read.is_(False)).update({"is_read": True}, synchronize_session=False)
    db.session.commit()
    return {"unread_count": 0}
