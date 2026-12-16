from decimal import Decimal
from app.extensions import db
from app.models.user import utcnow_naive


def compute_stock_status(quantity: int, min_threshold: int) -> str:
    """
    Business rule for stock status:
    - out_of_stock (grey): quantity == 0
    - critical (red): quantity > 0 and quantity <= 50% of min_threshold
    - low (yellow): quantity > 0 and quantity <= min_threshold
    - healthy (green): otherwise
    """
    if quantity <= 0:
        return "out_of_stock"
    if min_threshold > 0 and quantity <= (min_threshold * 0.5):
        return "critical"
    if min_threshold > 0 and quantity <= min_threshold:
        return "low"
    return "healthy"


class Product(db.Model):
    __tablename__ = "products"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(160), nullable=False, index=True)
    sku = db.Column(db.String(64), unique=True, nullable=False, index=True)
    category_id = db.Column(
        db.Integer,
        db.ForeignKey("categories.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    supplier_id = db.Column(
        db.Integer,
        db.ForeignKey("suppliers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    description = db.Column(db.Text, nullable=False, default="")
    unit_price = db.Column(db.Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    quantity = db.Column(db.Integer, nullable=False, default=0)
    min_threshold = db.Column(db.Integer, nullable=False, default=10)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow_naive, index=True)
    updated_at = db.Column(db.DateTime, nullable=False, default=utcnow_naive, onupdate=utcnow_naive)

    category = db.relationship("Category", back_populates="products")
    supplier = db.relationship("Supplier", back_populates="products")
    transactions = db.relationship(
        "StockTransaction",
        back_populates="product",
        order_by="desc(StockTransaction.transaction_date)",
        lazy="dynamic",
    )

    __table_args__ = (
        db.CheckConstraint("quantity >= 0", name="ck_products_quantity_non_negative"),
        db.CheckConstraint("min_threshold >= 0", name="ck_products_threshold_non_negative"),
        db.CheckConstraint("unit_price >= 0", name="ck_products_price_non_negative"),
    )

    @property
    def status(self) -> str:
        return compute_stock_status(self.quantity, self.min_threshold)

    @property
    def total_value(self) -> float:
        return round(float(self.unit_price or 0) * int(self.quantity or 0), 2)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "sku": self.sku,
            "category_id": self.category_id,
            "category_name": self.category.name if self.category else None,
            "category_color": self.category.color if self.category else "#8B5CF6",
            "supplier_id": self.supplier_id,
            "supplier_name": self.supplier.name if self.supplier else None,
            "description": self.description,
            "unit_price": round(float(self.unit_price or 0), 2),
            "quantity": self.quantity,
            "min_threshold": self.min_threshold,
            "status": self.status,
            "total_value": self.total_value,
            "created_at": self.created_at.isoformat() + "Z" if self.created_at else None,
            "updated_at": self.updated_at.isoformat() + "Z" if self.updated_at else None,
        }
