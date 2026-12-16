from app.extensions import db
from app.models.user import utcnow_naive


class Notification(db.Model):
    __tablename__ = "notifications"

    id = db.Column(db.Integer, primary_key=True)
    notification_type = db.Column(db.String(30), nullable=False, index=True)
    severity = db.Column(db.String(20), nullable=False, default="info")
    title = db.Column(db.String(160), nullable=False)
    message = db.Column(db.String(500), nullable=False)
    product_id = db.Column(
        db.Integer,
        db.ForeignKey("products.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    transaction_id = db.Column(
        db.Integer,
        db.ForeignKey("stock_transactions.id", ondelete="SET NULL"),
        nullable=True,
    )
    is_read = db.Column(db.Boolean, nullable=False, default=False, index=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow_naive, index=True)

    product = db.relationship("Product", lazy="joined")

    __table_args__ = (
        db.CheckConstraint(
            "notification_type IN ('out_of_stock', 'critical', 'low', 'movement')",
            name="ck_notifications_valid_type",
        ),
        db.CheckConstraint(
            "severity IN ('info', 'warning', 'danger')",
            name="ck_notifications_valid_severity",
        ),
    )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "type": self.notification_type,
            "severity": self.severity,
            "title": self.title,
            "message": self.message,
            "product_id": self.product_id,
            "product_sku": self.product.sku if self.product else None,
            "transaction_id": self.transaction_id,
            "is_read": self.is_read,
            "created_at": self.created_at.isoformat() + "Z" if self.created_at else None,
        }
