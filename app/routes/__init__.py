from app.routes.auth import auth_bp
from app.routes.categories import categories_bp
from app.routes.notifications import notifications_bp
from app.routes.ops import ops_bp
from app.routes.overview import overview_bp
from app.routes.products import products_bp
from app.routes.reports import reports_bp
from app.routes.suppliers import suppliers_bp
from app.routes.transactions import transactions_bp
from app.routes.views import views_bp

ALL_BLUEPRINTS = [
    ops_bp,
    auth_bp,
    overview_bp,
    products_bp,
    categories_bp,
    suppliers_bp,
    transactions_bp,
    reports_bp,
    notifications_bp,
    views_bp,
]
