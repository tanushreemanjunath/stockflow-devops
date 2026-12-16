# StockFlow — Inventory & Warehouse Management System

StockFlow is a full-stack Inventory & Warehouse Management System built with **Flask**, **SQLAlchemy**, **MySQL 8**, **Gunicorn**, **Chart.js**, **Prometheus**, **Grafana**, **Pytest**, **Docker Compose**, **Jenkins**, and **SonarQube**. It features a dark SaaS interface inspired by Linear, Vercel, and Raycast, strict atomic stock-ledger rules, role-based access control, and production-style DevOps observability.

---

## 1. Prerequisites

- **Docker Engine 24+** and **Docker Compose v2+** (`docker compose version`)
- **Python 3.11+** (only needed if running `pytest` locally outside Docker)
- **Git** (for Jenkins SCM checkout)
- At least **4 GB free RAM** if running the optional Jenkins + SonarQube CI stack alongside the app stack

---

## 2. One-Command Startup

```bash
cd stockflow
cp .env.example .env
# Edit .env and set your own passwords & SECRET_KEY (optional for local lab demo)
docker compose up --build -d
```

On first start, the application container automatically:
1. Waits for MySQL 8 to pass its health check.
2. Creates all database tables with foreign keys, indexes, and `CHECK` constraints.
3. Bootstraps the initial `admin` user from `ADMIN_EMAIL` / `ADMIN_PASSWORD` (and optional demo `staff` user).
4. Seeds **6 categories**, **6 suppliers**, **24 realistic products**, **12 months of chronological stock transactions**, and **alert/movement notifications** (idempotent — safe to restart).

To stop services:

```bash
docker compose down          # Keeps persistent MySQL, Prometheus, and Grafana volumes
docker compose down -v       # Full clean reset (deletes volumes)
```

---

## 3. Service URLs & Ports

| Service | Default URL | Health / Key Endpoint | Purpose |
| :--- | :--- | :--- | :--- |
| **StockFlow Web & API** | `http://localhost:5000` | `http://localhost:5000/health` | Main SaaS UI & Flask REST API |
| **Prometheus Metrics** | `http://localhost:5000/metrics` | Scraped every 10s | Multi-worker Gunicorn metrics |
| **Prometheus UI** | `http://localhost:9090` | `http://localhost:9090/targets` | Time-series metrics explorer |
| **Grafana** | `http://localhost:3000` | Auto-provisioned home dashboard | Real-time observability dashboard |
| **MySQL 8** | Internal (`mysql:3306`) | `mysqladmin ping` | Persistent relational storage |
| **Jenkins** *(CI stack)* | `http://localhost:8080` | `docker-compose.ci.yml` | CI/CD pipeline server |
| **SonarQube** *(CI stack)* | `http://localhost:9000` | `docker-compose.ci.yml` | Static analysis & quality gate |

---

## 4. Demo Login Setup

Credentials are never hardcoded in source code; they are read from `.env`.

If you copied `.env.example` directly to `.env`:
- **Admin login:** `admin@stockflow.local` / `ChangeMeAdmin123!`
- **Staff login:** `staff@stockflow.local` / `ChangeMeStaff123!`
- **Grafana login:** `admin` / `ChangeMeGrafana123!`

You can also register a new `staff` account directly from `http://localhost:5000/register`, or manage team accounts as an admin under **Settings → User Management**.

To re-seed demo inventory cleanly at any time:

```bash
docker compose exec app python -m scripts.seed --reset
```

---

## 5. Running Automated Tests & Coverage

Run the Pytest suite locally (uses an isolated SQLite in-memory database — no MySQL required):

```bash
python3 -m venv .venv
source .venv/bin/activate        # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
pytest --cov=app --cov-report=term-missing --cov-fail-under=80 tests/
```

Or run the tests inside a disposable container with zero local Python setup:

```bash
docker run --rm -v "$(pwd):/src" -w /src python:3.11.11-slim-bookworm sh -c   "pip install --no-cache-dir -r requirements.txt && pytest --cov=app --cov-report=term-missing --cov-fail-under=80 tests/"
```

Run smoke tests against a live stack:

```bash
./scripts/smoke_test.sh http://localhost:5000
```

---

## 6. Jenkins & SonarQube Setup (CI/CD Stack)

Start the separate CI/CD compose stack (ensure `.env` has `SONAR_DB_PASSWORD` set):

```bash
docker compose -f docker-compose.ci.yml up -d
```

### Step-by-Step Configuration

1. **Linux host prerequisite for SonarQube (Elasticsearch):**
   ```bash
   sudo sysctl -w vm.max_map_count=524288
   ```
2. **Unlock Jenkins (`http://localhost:8080`):**
   ```bash
   docker exec stockflow-jenkins cat /var/jenkins_home/secrets/initialAdminPassword
   ```
   Install suggested plugins, plus **SonarQube Scanner for Jenkins** and **JUnit**.
3. **Configure SonarQube (`http://localhost:9000`):**
   - Sign in with default `admin` / `admin` and change the password.
   - Create a local project with key `stockflow` (matches `sonar-project.properties`).
   - Generate a User Token under **My Account → Security**.
   - Create a Webhook under **Administration → Configuration → Webhooks** pointing to `http://jenkins:8080/sonarqube-webhook/` so `waitForQualityGate` completes automatically.
4. **Connect Jenkins to SonarQube & Tools:**
   - Add the SonarQube token in Jenkins (**Manage Jenkins → Credentials → Secret text**).
   - Register the server under **Manage Jenkins → System → SonarQube servers** with name **`SonarQube`** (matches `withSonarQubeEnv('SonarQube')` in `Jenkinsfile`) and URL `http://sonarqube:9000`.
   - Ensure `python3`, `sonar-scanner`, and Docker CLI are available on the Jenkins agent.
5. **Create Pipeline Job:**
   - New Item → **Pipeline** → Pipeline script from SCM → Git → point to your repository containing `Jenkinsfile`.
   - Trigger **Build Now** to execute: *Checkout → Install Dependencies → Test & Coverage (≥80%) → SonarQube Analysis → Quality Gate → Build Docker Image → Deploy → Smoke Test*.

---

## 7. Lab Exam Demonstration Script (5-Minute Walkthrough)

1. **Start & Verify Health (30s):**
   Run `docker compose ps` to show all 4 services (`mysql`, `app`, `prometheus`, `grafana`) in `healthy` state. Open `http://localhost:5000/health` and `http://localhost:5000/metrics` to demonstrate live health JSON and multi-worker Prometheus counters.
2. **Authentication & Overview Analytics (60s):**
   Sign in at `http://localhost:5000/login` as Admin. Highlight the 4 KPI cards with 30-day percentage deltas and sparklines, toggle the Stock In vs. Stock Out chart between **Monthly** and **Weekly**, and point out live low-stock alerts and recent transactions.
3. **Inventory Rules & Atomic Stock Movements (90s):**
   - Go to **Inventory**, open **Add Product**, and create a SKU with opening quantity `10` and minimum threshold `8`. Open its detail drawer to show the automatic `OPENING-<SKU>` incoming transaction.
   - Click **Edit** on the product to show quantity is locked (cannot be edited directly).
   - Go to **Stock Movements**, select **Outgoing**, try dispatching `15` units → show the live preview and API error blocking negative stock.
   - Dispatch `7` units → stock drops to `3` (≤ 50% of threshold `8`), status automatically changes to **Critical (red)**, and a new unread notification appears in the top-bar bell.
   - Try deleting the product (or a category/supplier with linked products) → show the `409 Conflict` message explaining why referenced records cannot be deleted.
4. **Reports, CSV Export & RBAC (60s):**
   - Open **Reports & Analytics**, change the date filter (`90D` / `12M`), and click **Low-Stock CSV** to download a real CSV export.
   - Open **Settings**, show Admin **User Management**, then sign out and sign in as Staff to verify Admin-only controls (category creation, deletion, user management) are enforced on both UI and API (`403`).
5. **Observability & CI/CD (60s):**
   - Open **Grafana** (`http://localhost:3000`) to show the auto-provisioned **StockFlow — Application Observability** dashboard displaying live request rate, p50/p95/p99 latency, error rate, and DB/App health from the clicks you just made.
   - Show `Jenkinsfile`, `sonar-project.properties`, and run `pytest --cov=app` to conclude.

---

## 8. Architecture & Security Highlights

- **Layered Flask Architecture:** Application factory (`create_app`), modular Blueprints (`app/routes/`), domain services (`app/services/`), and SQLAlchemy models (`app/models/`).
- **Row-Level Concurrency Control:** `record_stock_movement` wraps `SELECT ... FOR UPDATE`, balance validation, stock update, immutable `StockTransaction` insert, and `Notification` creation inside one database transaction.
- **Security Controls:** PBKDF2-SHA256 salted password hashes, `HttpOnly` + `SameSite=Lax` sessions, per-session CSRF token validation (`X-CSRF-Token`) on all API mutations, RBAC decorators, parameterized SQLAlchemy queries, and non-root Docker runtime user (`uid 1001`).
