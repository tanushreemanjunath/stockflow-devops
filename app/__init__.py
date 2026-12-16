import os
from flask import Flask, jsonify, request
from sqlalchemy.exc import IntegrityError
from werkzeug.exceptions import HTTPException

from app.config import CONFIG_MAP
from app.extensions import db
from app.routes import ALL_BLUEPRINTS
from app.routes.security import load_current_user, validate_csrf
from app.services.auth_service import bootstrap_admin
from app.services.exceptions import ServiceError
from app.services.metrics_service import init_metrics


def create_app(config_name: str | None = None, config_override: dict | None = None) -> Flask:
    app = Flask(
        __name__,
        template_folder="templates",
        static_folder="static",
    )

    env_name = (config_name or os.environ.get("FLASK_ENV") or "development").lower()
    cfg_cls = CONFIG_MAP.get(env_name, CONFIG_MAP["development"])
    app.config.from_object(cfg_cls)

    if config_override:
        app.config.update(config_override)

    if not app.config.get("SECRET_KEY"):
        raise RuntimeError("SECRET_KEY environment variable must be set in production.")

    db.init_app(app)

    from app import models  # noqa: F401

    for bp in ALL_BLUEPRINTS:
        app.register_blueprint(bp)

    init_metrics(app)

    @app.before_request
    def _before_request():
        load_current_user()
        csrf_error = validate_csrf()
        if csrf_error is not None:
            return csrf_error
        return None

    @app.after_request
    def _security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        return response

    @app.errorhandler(ServiceError)
    def _handle_service_error(err: ServiceError):
        return (
            jsonify(
                {
                    "error": {
                        "code": err.code,
                        "message": err.message,
                        "details": err.details,
                    }
                }
            ),
            err.status_code,
        )

    @app.errorhandler(IntegrityError)
    def _handle_integrity_error(_err: IntegrityError):
        db.session.rollback()
        return (
            jsonify(
                {
                    "error": {
                        "code": "integrity_error",
                        "message": "Database constraint violation. Check for duplicate values or active references.",
                    }
                }
            ),
            409,
        )

    @app.errorhandler(HTTPException)
    def _handle_http_exception(err: HTTPException):
        if request.path.startswith("/api/"):
            return (
                jsonify(
                    {
                        "error": {
                            "code": err.name.lower().replace(" ", "_"),
                            "message": err.description,
                        }
                    }
                ),
                err.code or 500,
            )
        return err

    @app.errorhandler(Exception)
    def _handle_unexpected_error(err: Exception):
        app.logger.exception("Unhandled application error: %s", err)
        if request.path.startswith("/api/"):
            return (
                jsonify(
                    {
                        "error": {
                            "code": "internal_server_error",
                            "message": "An unexpected server error occurred.",
                        }
                    }
                ),
                500,
            )
        return jsonify({"error": {"code": "internal_server_error", "message": "Internal server error"}}), 500

    with app.app_context():
        if app.config.get("AUTO_CREATE_TABLES", False):
            db.create_all()
            bootstrap_admin(
                name=app.config.get("ADMIN_NAME", "System Administrator"),
                email=app.config.get("ADMIN_EMAIL", ""),
                password=app.config.get("ADMIN_PASSWORD", ""),
            )

    return app
