from flask import Blueprint, jsonify, request
from app.routes.security import login_required
from app.services import analytics_service, inventory_service

overview_bp = Blueprint("overview", __name__, url_prefix="/api")


@overview_bp.get("/overview")
@login_required
def get_overview():
    period = request.args.get("period", "monthly").lower()
    if period not in ("weekly", "monthly"):
        period = "monthly"
    return jsonify(analytics_service.get_overview_data(period=period)), 200


@overview_bp.get("/search")
@login_required
def search():
    q = request.args.get("q", "")
    return jsonify(inventory_service.global_search(q)), 200
