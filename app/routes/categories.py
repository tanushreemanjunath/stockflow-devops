from flask import Blueprint, jsonify, request
from app.routes.security import admin_required, login_required
from app.services import inventory_service

categories_bp = Blueprint("categories", __name__, url_prefix="/api/categories")


@categories_bp.get("")
@login_required
def list_categories():
    return jsonify({"items": inventory_service.list_categories()}), 200


@categories_bp.post("")
@admin_required
def create_category():
    data = request.get_json(silent=True) or {}
    cat = inventory_service.create_category(data)
    return jsonify({"category": cat, "message": "Category created successfully."}), 201


@categories_bp.put("/<int:category_id>")
@admin_required
def update_category(category_id: int):
    data = request.get_json(silent=True) or {}
    cat = inventory_service.update_category(category_id, data)
    return jsonify({"category": cat, "message": "Category updated successfully."}), 200


@categories_bp.delete("/<int:category_id>")
@admin_required
def delete_category(category_id: int):
    inventory_service.delete_category(category_id)
    return jsonify({"message": "Category deleted successfully."}), 200


@categories_bp.get("/<int:category_id>/products")
@login_required
def category_products(category_id: int):
    return jsonify(inventory_service.get_category_products(category_id)), 200
