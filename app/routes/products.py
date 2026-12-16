from flask import Blueprint, g, jsonify, request
from app.routes.security import admin_required, login_required
from app.services import inventory_service

products_bp = Blueprint("products", __name__, url_prefix="/api/products")


@products_bp.get("")
@login_required
def list_products():
    result = inventory_service.list_products(
        search=request.args.get("search", ""),
        category_id=request.args.get("category_id", type=int),
        supplier_id=request.args.get("supplier_id", type=int),
        status=request.args.get("status", ""),
        sort_by=request.args.get("sort_by", "created_at"),
        sort_dir=request.args.get("sort_dir", "desc"),
        page=request.args.get("page", 1, type=int),
        per_page=request.args.get("per_page", 12, type=int),
    )
    return jsonify(result), 200


@products_bp.post("")
@login_required
def create_product():
    data = request.get_json(silent=True) or {}
    product = inventory_service.create_product(data, user_id=g.current_user.id)
    return jsonify({"product": product, "message": "Product created successfully."}), 201


@products_bp.get("/<int:product_id>")
@login_required
def get_product(product_id: int):
    return jsonify(inventory_service.get_product_detail(product_id)), 200


@products_bp.put("/<int:product_id>")
@login_required
def update_product(product_id: int):
    data = request.get_json(silent=True) or {}
    product = inventory_service.update_product(product_id, data)
    return jsonify({"product": product, "message": "Product updated successfully."}), 200


@products_bp.delete("/<int:product_id>")
@admin_required
def delete_product(product_id: int):
    inventory_service.delete_product(product_id)
    return jsonify({"message": "Product deleted successfully."}), 200
