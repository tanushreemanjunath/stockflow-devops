import secrets
from flask import Blueprint, g, jsonify, request, session

from app.routes.security import admin_required, get_or_create_csrf_token, login_required
from app.services import auth_service

auth_bp = Blueprint("auth", __name__, url_prefix="/api")


@auth_bp.get("/auth/csrf")
def get_csrf_token():
    return jsonify({"csrf_token": get_or_create_csrf_token()}), 200


@auth_bp.post("/auth/register")
def register():
    data = request.get_json(silent=True) or {}
    user = auth_service.register_user(
        full_name=data.get("full_name", ""),
        email=data.get("email", ""),
        password=data.get("password", ""),
    )
    session.clear()
    session.permanent = True
    session["user_id"] = user.id
    session["csrf_token"] = secrets.token_hex(32)
    return jsonify({"user": user.to_dict(), "csrf_token": session["csrf_token"]}), 201


@auth_bp.post("/auth/login")
def login():
    data = request.get_json(silent=True) or {}
    user = auth_service.authenticate_user(
        email=data.get("email", ""),
        password=data.get("password", ""),
    )
    session.clear()
    session.permanent = True
    session["user_id"] = user.id
    session["csrf_token"] = secrets.token_hex(32)
    return jsonify({"user": user.to_dict(), "csrf_token": session["csrf_token"]}), 200


@auth_bp.post("/auth/logout")
@login_required
def logout():
    session.clear()
    new_csrf = get_or_create_csrf_token()
    return jsonify({"message": "Signed out successfully.", "csrf_token": new_csrf}), 200


@auth_bp.get("/auth/me")
@login_required
def me():
    return jsonify({"user": g.current_user.to_dict(), "csrf_token": get_or_create_csrf_token()}), 200


@auth_bp.put("/auth/profile")
@login_required
def update_profile():
    data = request.get_json(silent=True) or {}
    updated = auth_service.update_profile(
        g.current_user,
        full_name=data.get("full_name", ""),
        email=data.get("email", ""),
    )
    return jsonify({"user": updated.to_dict(), "message": "Profile updated successfully."}), 200


@auth_bp.put("/auth/password")
@login_required
def update_password():
    data = request.get_json(silent=True) or {}
    auth_service.change_password(
        g.current_user,
        current_password=data.get("current_password", ""),
        new_password=data.get("new_password", ""),
    )
    return jsonify({"message": "Password updated successfully."}), 200


@auth_bp.get("/users")
@admin_required
def list_users():
    users = auth_service.list_users()
    return jsonify({"items": [u.to_dict() for u in users]}), 200


@auth_bp.post("/users")
@admin_required
def create_user():
    data = request.get_json(silent=True) or {}
    user = auth_service.admin_create_user(
        full_name=data.get("full_name", ""),
        email=data.get("email", ""),
        password=data.get("password", ""),
        role=data.get("role", "staff"),
    )
    return jsonify({"user": user.to_dict(), "message": "User created successfully."}), 201


@auth_bp.put("/users/<int:user_id>")
@admin_required
def update_user(user_id: int):
    data = request.get_json(silent=True) or {}
    user = auth_service.admin_update_user(user_id, g.current_user.id, data)
    return jsonify({"user": user.to_dict(), "message": "User updated successfully."}), 200


@auth_bp.delete("/users/<int:user_id>")
@admin_required
def delete_user(user_id: int):
    auth_service.admin_delete_user(user_id, g.current_user.id)
    return jsonify({"message": "User deleted successfully."}), 200
