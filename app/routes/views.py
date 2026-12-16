from flask import Blueprint, g, redirect, render_template, url_for
from app.routes.security import get_or_create_csrf_token, load_current_user, login_required

views_bp = Blueprint("views", __name__)


@views_bp.get("/login")
def login_page():
    if load_current_user():
        return redirect(url_for("views.dashboard"))
    return render_template("auth.html", mode="login", csrf_token=get_or_create_csrf_token())


@views_bp.get("/register")
def register_page():
    if load_current_user():
        return redirect(url_for("views.dashboard"))
    return render_template("auth.html", mode="register", csrf_token=get_or_create_csrf_token())


@views_bp.get("/", defaults={"view": "overview"})
@views_bp.get("/overview", defaults={"view": "overview"})
@views_bp.get("/inventory", defaults={"view": "inventory"})
@views_bp.get("/categories", defaults={"view": "categories"})
@views_bp.get("/movements", defaults={"view": "movements"})
@views_bp.get("/suppliers", defaults={"view": "suppliers"})
@views_bp.get("/reports", defaults={"view": "reports"})
@views_bp.get("/settings", defaults={"view": "settings"})
@login_required
def dashboard(view: str):
    return render_template(
        "index.html",
        initial_view=view,
        csrf_token=get_or_create_csrf_token(),
        current_user=g.current_user.to_dict(),
    )
