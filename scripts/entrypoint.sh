#!/usr/bin/env sh
set -eu

echo "[entrypoint] Preparing Prometheus multiprocess directory..."
if [ -n "${PROMETHEUS_MULTIPROC_DIR:-}" ]; then
  rm -rf "${PROMETHEUS_MULTIPROC_DIR:?}"/*
  mkdir -p "${PROMETHEUS_MULTIPROC_DIR}"
fi

echo "[entrypoint] Waiting for database readiness..."
python - <<'PY'
import os, socket, time, sys

host = os.environ.get("MYSQL_HOST", "")
port = int(os.environ.get("MYSQL_PORT", "3306"))
if host:
    for attempt in range(1, 61):
        try:
            with socket.create_connection((host, port), timeout=2):
                print(f"[entrypoint] MySQL reachable at {host}:{port} (attempt {attempt}).")
                sys.exit(0)
        except OSError:
            time.sleep(2)
    print(f"[entrypoint] ERROR: Timed out waiting for MySQL at {host}:{port}.", file=sys.stderr)
    sys.exit(1)
PY

if [ "${AUTO_SEED:-true}" = "true" ]; then
  echo "[entrypoint] Running idempotent database initialization & seed..."
  python -m scripts.seed
else
  echo "[entrypoint] Initializing tables and admin account..."
  python - <<'PY'
import os
from app import create_app
from app.extensions import db
from app.services.auth_service import bootstrap_admin

app = create_app(os.environ.get("FLASK_ENV", "production"))
with app.app_context():
    db.create_all()
    bootstrap_admin(
        app.config.get("ADMIN_NAME", "System Administrator"),
        app.config.get("ADMIN_EMAIL", ""),
        app.config.get("ADMIN_PASSWORD", ""),
    )
PY
fi

echo "[entrypoint] Starting Gunicorn..."
exec gunicorn -c gunicorn.conf.py run:app
