import time
from datetime import datetime, timezone
from flask import Blueprint, Response, current_app, jsonify
from sqlalchemy import text

from app.extensions import db
from app.services.metrics_service import render_metrics, set_health_gauges

ops_bp = Blueprint("ops", __name__)
APP_START_TIME = time.time()


@ops_bp.get("/health")
def health_check():
    db_ok = False
    db_error = None
    try:
        db.session.execute(text("SELECT 1"))
        db_ok = True
    except Exception as exc:
        db_error = str(exc)

    healthy = db_ok
    set_health_gauges(healthy=healthy, db_ok=db_ok)

    payload = {
        "status": "healthy" if healthy else "degraded",
        "database": "connected" if db_ok else "unreachable",
        "version": current_app.config.get("APP_VERSION", "1.0.0"),
        "uptime_seconds": round(time.time() - APP_START_TIME, 2),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    if db_error and current_app.config.get("DEBUG"):
        payload["detail"] = db_error
    return jsonify(payload), (200 if healthy else 503)


@ops_bp.get("/metrics")
def prometheus_metrics():
    payload, content_type = render_metrics()
    return Response(payload, status=200, mimetype=content_type)
