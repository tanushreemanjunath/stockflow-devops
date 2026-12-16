from functools import wraps
import hmac
import secrets
from flask import current_app, g, jsonify, redirect, request, session, url_for

from app.extensions import db
from app.models.user import User


def get_or_create_csrf_token() -> str:
    token = session.get("csrf_token")
    if not token:
        token = secrets.token_hex(32)
        session["csrf_token"] = token
    return token


def validate_csrf():
    """Enforce session-bound CSRF token validation on all state-changing API requests."""
    if not current_app.config.get("CSRF_ENABLED", True):
        return None
    if request.method not in ("POST", "PUT", "PATCH", "DELETE"):
        return None
    if not request.path.startswith("/api/"):
        return None

    expected = session.get("csrf_token")
    provided = request.headers.get("X-CSRF-Token") or ""
    if not expected or not provided or not hmac.compare_digest(expected, provided):
        return jsonify(
            {
                "error": {
                    "code": "csrf_invalid",
                    "message": "Invalid or missing CSRF token. Refresh the page and try again.",
                }
            }
        ), 403
    return None


def load_current_user() -> User | None:
    user_id = session.get("user_id")
    if not user_id:
        g.current_user = None
        return None
    user = db.session.get(User, user_id)
    if not user or not user.is_active:
        session.pop("user_id", None)
        g.current_user = None
        return None
    g.current_user = user
    return user


def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = getattr(g, "current_user", None) or load_current_user()
        if not user:
            if request.path.startswith("/api/"):
                return jsonify(
                    {
                        "error": {
                            "code": "unauthorized",
                            "message": "Authentication is required to access this resource.",
                        }
                    }
                ), 401
            return redirect(url_for("views.login_page"))
        return fn(*args, **kwargs)

    return wrapper


def admin_required(fn):
    @wraps(fn)
    @login_required
    def wrapper(*args, **kwargs):
        user = getattr(g, "current_user", None)
        if not user or user.role != "admin":
            return jsonify(
                {
                    "error": {
                        "code": "forbidden",
                        "message": "Administrator privileges are required for this action.",
                    }
                }
            ), 403
        return fn(*args, **kwargs)

    return wrapper
