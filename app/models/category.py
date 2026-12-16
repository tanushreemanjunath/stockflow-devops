from app.extensions import db
from app.models.user import utcnow_naive


class Category(db.Model):
    __tablename__ = "categories"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), unique=True, nullable=False, index=True)
    description = db.Column(db.String(500), nullable=False, default="")
    icon = db.Column(db.String(50), nullable=False, default="package")
    color = db.Column(db.String(20), nullable=False, default="#8B5CF6")
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow_naive)

    products = db.relationship("Product", back_populates="category", lazy="dynamic")

    def to_dict(self, include_stats: bool = False) -> dict:
        data = {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "icon": self.icon,
            "color": self.color,
            "created_at": self.created_at.isoformat() + "Z" if self.created_at else None,
        }
        if include_stats:
            items = self.products.all()
            data["product_count"] = len(items)
            data["total_units"] = sum(p.quantity for p in items)
            data["total_value"] = round(sum(float(p.unit_price) * p.quantity for p in items), 2)
        return data
