import os
import time
from flask import Flask, g, request
from prometheus_client import (
    CONTENT_TYPE_LATEST,
    REGISTRY,
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    generate_latest,
    multiprocess,
)

HTTP_REQUESTS_TOTAL = Counter(
    "stockflow_http_requests_total",
    "Total HTTP requests handled by StockFlow",
    ["method", "endpoint", "status"],
)

HTTP_REQUEST_DURATION_SECONDS = Histogram(
    "stockflow_http_request_duration_seconds",
    "HTTP request duration in seconds",
    ["method", "endpoint"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0),
)

HTTP_ERRORS_TOTAL = Counter(
    "stockflow_http_errors_total",
    "Total HTTP 4xx and 5xx error responses",
    ["method", "endpoint", "status"],
)

APP_UP = Gauge(
    "stockflow_app_up",
    "Application availability status (1 = healthy, 0 = degraded)",
    multiprocess_mode="liveall",
)

DB_CONNECTED = Gauge(
    "stockflow_db_connected",
    "Database connectivity indicator (1 = connected, 0 = unavailable)",
    multiprocess_mode="liveall",
)


def init_metrics(app: Flask) -> None:
    """Register Flask request lifecycle hooks for Prometheus metrics."""
    APP_UP.set(1)
    DB_CONNECTED.set(1)

    @app.before_request
    def _metrics_before_request():
        g.request_start_time = time.perf_counter()

    @app.after_request
    def _metrics_after_request(response):
        path = request.path or ""
        if path.startswith("/static/") or path == "/metrics":
            return response

        endpoint = request.url_rule.rule if request.url_rule else "unmatched"
        method = request.method
        status = str(response.status_code)

        start_time = getattr(g, "request_start_time", None)
        if start_time is not None:
            elapsed = max(0.0, time.perf_counter() - start_time)
            HTTP_REQUEST_DURATION_SECONDS.labels(method=method, endpoint=endpoint).observe(elapsed)

        HTTP_REQUESTS_TOTAL.labels(method=method, endpoint=endpoint, status=status).inc()
        if response.status_code >= 400:
            HTTP_ERRORS_TOTAL.labels(method=method, endpoint=endpoint, status=status).inc()

        return response


def set_health_gauges(healthy: bool, db_ok: bool) -> None:
    APP_UP.set(1 if healthy else 0)
    DB_CONNECTED.set(1 if db_ok else 0)


def render_metrics() -> tuple[bytes, str]:
    """
    Generate Prometheus exposition payload.
    Automatically aggregates across all Gunicorn workers when PROMETHEUS_MULTIPROC_DIR is configured.
    """
    multiproc_dir = os.environ.get("PROMETHEUS_MULTIPROC_DIR", "")
    if multiproc_dir and os.path.isdir(multiproc_dir):
        registry = CollectorRegistry()
        multiprocess.MultiProcessCollector(registry)
        return generate_latest(registry), CONTENT_TYPE_LATEST
    return generate_latest(REGISTRY), CONTENT_TYPE_LATEST
