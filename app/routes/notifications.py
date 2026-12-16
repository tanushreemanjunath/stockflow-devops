from flask import Blueprint, jsonify, request
from app.routes.security import login_required
from app.services import notification_service

notifications_bp = Blueprint("notifications", __name__, url_prefix="/api/notifications")


@notifications_bp.get("")
@login_required
def list_notifications():
    return jsonify(
        notification_service.list_notifications(
            filter_type=request.args.get("type"),
            unread_only=request.args.get("unread_only", "false").lower() == "true",
            limit=request.args.get("limit", 30, type=int),
        )
    ), 200


@notifications_bp.patch("/<int:notification_id>/read")
@login_required
def mark_read(notification_id: int):
    data = request.get_json(silent=True) or {}
    return jsonify(notification_service.mark_notification_read(notification_id, is_read=data.get("is_read", True))), 200


@notifications_bp.post("/read-all")
@login_required
def mark_all_read():
    return jsonify(notification_service.mark_all_notifications_read()), 200
