from flask import Blueprint, g, jsonify, request
from app.extensions import db
from app.models.transaction import StockTransaction
from app.routes.security import login_required
from app.services import inventory_service
from app.services.exceptions import ServiceError

transactions_bp = Blueprint("transactions", __name__, url_prefix="/api/transactions")


@transactions_bp.get("")
@login_required
def list_transactions():
    result = inventory_service.list_transactions(
        search=request.args.get("search", ""),
        movement_type=request.args.get("movement_type", ""),
        product_id=request.args.get("product_id", type=int),
        start_date=request.args.get("start_date"),
        end_date=request.args.get("end_date"),
        page=request.args.get("page", 1, type=int),
        per_page=request.args.get("per_page", 15, type=int),
    )
    return jsonify(result), 200


@transactions_bp.post("")
@login_required
def create_transaction():
    data = request.get_json(silent=True) or {}
    result = inventory_service.record_stock_movement(data, user_id=g.current_user.id)
    return jsonify({**result, "message": "Stock movement recorded successfully."}), 201


@transactions_bp.get("/<int:tx_id>")
@login_required
def get_transaction(tx_id: int):
    tx = db.session.get(StockTransaction, tx_id)
    if not tx:
        raise ServiceError("Stock transaction not found.", 404, "not_found")
    return jsonify({"transaction": tx.to_dict()}), 200


@transactions_bp.route("/<int:tx_id>", methods=["PUT", "PATCH", "DELETE"])
@login_required
def immutable_transaction(tx_id: int):
    return jsonify(
        {
            "error": {
                "code": "transaction_immutable",
                "message": "Stock transactions are immutable audit records and cannot be edited or deleted.",
            }
        }
    ), 405
