from flask import Blueprint, jsonify, request
from app.routes.security import admin_required, login_required
from app.services import inventory_service

suppliers_bp = Blueprint("suppliers", __name__, url_prefix="/api/suppliers")


@suppliers_bp.get("")
@login_required
def list_suppliers():
    return jsonify({"items": inventory_service.list_suppliers(search=request.args.get("search", ""))}), 200


@suppliers_bp.post("")
@login_required
def create_supplier():
    data = request.get_json(silent=True) or {}
    supplier = inventory_service.create_supplier(data)
    return jsonify({"supplier": supplier, "message": "Supplier created successfully."}), 201


@suppliers_bp.get("/<int:supplier_id>")
@login_required
def get_supplier(supplier_id: int):
    return jsonify(inventory_service.get_supplier_detail(supplier_id)), 200


@suppliers_bp.put("/<int:supplier_id>")
@login_required
def update_supplier(supplier_id: int):
    data = request.get_json(silent=True) or {}
    supplier = inventory_service.update_supplier(supplier_id, data)
    return jsonify({"supplier": supplier, "message": "Supplier updated successfully."}), 200


@suppliers_bp.delete("/<int:supplier_id>")
@admin_required
def delete_supplier(supplier_id: int):
    inventory_service.delete_supplier(supplier_id)
    return jsonify({"message": "Supplier deleted successfully."}), 200
