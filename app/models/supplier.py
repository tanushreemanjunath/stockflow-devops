from app.extensions import db
from app.models.user import utcnow_naive


class Supplier(db.Model):
    __tablename__ = "suppliers"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(150), unique=True, nullable=False, index=True)
    contact_name = db.Column(db.String(120), nullable=False, default="")
    email = db.Column(db.String(180), nullable=False, default="")
    phone = db.Column(db.String(50), nullable=False, default="")
    address = db.Column(db.String(350), nullable=False, default="")
    notes = db.Column(db.String(500), nullable=False, default="")
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow_naive)

    products = db.relationship("Product", back_populates="supplier", lazy="dynamic")

    def to_dict(self, include_stats: bool = False) -> dict:
        data = {
            "id": self.id,
            "name": self.name,
            "contact_name": self.contact_name,
            "email": self.email,
            "phone": self.phone,
            "address": self.address,
            "notes": self.notes,
            "created_at": self.created_at.isoformat() + "Z" if self.created_at else None,
        }
        if include_stats:
            items = self.products.all()
            data["product_count"] = len(items)
            data["total_units"] = sum(p.quantity for p in items)
            data["total_value"] = round(sum(float(p.unit_price) * p.quantity for p in items), 2)
        return data
