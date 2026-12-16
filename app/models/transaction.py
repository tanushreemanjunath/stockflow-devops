from app.extensions import db
from app.models.user import utcnow_naive


class StockTransaction(db.Model):
    __tablename__ = "stock_transactions"

    id = db.Column(db.Integer, primary_key=True)
    product_id = db.Column(
        db.Integer,
        db.ForeignKey("products.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    movement_type = db.Column(db.String(10), nullable=False, index=True)
    quantity = db.Column(db.Integer, nullable=False)
    balance_after = db.Column(db.Integer, nullable=False, default=0)
    reference_number = db.Column(db.String(80), nullable=False, index=True)
    notes = db.Column(db.String(500), nullable=False, default="")
    transaction_date = db.Column(db.DateTime, nullable=False, default=utcnow_naive, index=True)
    created_by = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow_naive)

    product = db.relationship("Product", back_populates="transactions")
    created_by_user = db.relationship("User", back_populates="transactions")

    __table_args__ = (
        db.CheckConstraint("movement_type IN ('in', 'out')", name="ck_transactions_valid_type"),
        db.CheckConstraint("quantity > 0", name="ck_transactions_quantity_positive"),
        db.CheckConstraint("balance_after >= 0", name="ck_transactions_balance_non_negative"),
        db.Index("ix_transactions_product_date", "product_id", "transaction_date"),
    )

    def to_dict(self) -> dict:
        unit_price = float(self.product.unit_price) if self.product else 0.0
        return {
            "id": self.id,
            "product_id": self.product_id,
            "product_name": self.product.name if self.product else None,
            "product_sku": self.product.sku if self.product else None,
            "category_name": self.product.category.name if (self.product and self.product.category) else None,
            "supplier_name": self.product.supplier.name if (self.product and self.product.supplier) else None,
            "movement_type": self.movement_type,
            "quantity": self.quantity,
            "balance_after": self.balance_after,
            "value": round(unit_price * self.quantity, 2),
            "reference_number": self.reference_number,
            "notes": self.notes,
            "transaction_date": self.transaction_date.isoformat() + "Z" if self.transaction_date else None,
            "created_by": self.created_by,
            "created_by_name": self.created_by_user.full_name if self.created_by_user else "System",
            "created_at": self.created_at.isoformat() + "Z" if self.created_at else None,
        }
