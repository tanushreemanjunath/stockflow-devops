#!/usr/bin/env sh
set -eu

BASE_URL="${1:-http://localhost:5000}"
echo "[smoke] Running StockFlow smoke checks against ${BASE_URL}..."

for i in $(seq 1 20); do
  if curl -fsS "${BASE_URL}/health" | grep -q '"status":"healthy"'; then
    echo "[smoke] /health OK"
    break
  fi
  if [ "$i" -eq 20 ]; then
    echo "[smoke] ERROR: /health check failed after 20 attempts"
    exit 1
  fi
  sleep 2
done

curl -fsS "${BASE_URL}/metrics" | grep -q "stockflow_http_requests_total"
echo "[smoke] /metrics OK"

curl -fsS "${BASE_URL}/login" | grep -q "StockFlow"
echo "[smoke] /login OK"

curl -fsS "${BASE_URL}/api/auth/csrf" | grep -q "csrf_token"
echo "[smoke] /api/auth/csrf OK"

echo "[smoke] All smoke checks passed."
