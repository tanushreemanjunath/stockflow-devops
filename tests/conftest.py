import pytest
from sqlalchemy.pool import StaticPool

from app import create_app
from app.extensions import db
from app.models import Category, Supplier, User
from app.services.auth_service import bootstrap_admin


@pytest.fixture()
def app():
    test_app = create_app(
        "testing",
        config_override={
            "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:",
            "SQLALCHEMY_ENGINE_OPTIONS": {
                "connect_args": {"check_same_thread": False},
                "poolclass": StaticPool,
            },
        },
    )
    with test_app.app_context():
        db.create_all()
        bootstrap_admin(
            name=test_app.config["ADMIN_NAME"],
            email=test_app.config["ADMIN_EMAIL"],
            password=test_app.config["ADMIN_PASSWORD"],
        )
        staff = User(
            full_name="Warehouse Staff",
            email="staff@stockflow.test",
            role="staff",
            is_active=True,
        )
        staff.set_password("StaffPassword123!")
        db.session.add(staff)
        db.session.commit()
        yield test_app
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


def get_csrf_headers(client) -> dict:
    resp = client.get("/api/auth/csrf")
    assert resp.status_code == 200
    token = resp.get_json()["csrf_token"]
    return {"X-CSRF-Token": token}


def login_as(client, email: str, password: str) -> dict:
    headers = get_csrf_headers(client)
    resp = client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers=headers,
    )
    assert resp.status_code == 200
    new_token = resp.get_json()["csrf_token"]
    return {"X-CSRF-Token": new_token}


@pytest.fixture()
def admin_client(app):
    c = app.test_client()
    c.csrf_headers = login_as(c, app.config["ADMIN_EMAIL"], app.config["ADMIN_PASSWORD"])
    return c


@pytest.fixture()
def staff_client(app):
    c = app.test_client()
    c.csrf_headers = login_as(c, "staff@stockflow.test", "StaffPassword123!")
    return c


@pytest.fixture()
def sample_refs(app):
    with app.app_context():
        cat = Category(name="Networking", description="Switches and routers", icon="server", color="#8B5CF6")
        sup = Supplier(
            name="Apex Components",
            contact_name="Maya Chen",
            email="sales@apex.test",
            phone="+1-555-0101",
            address="100 Industrial Way",
        )
        db.session.add_all([cat, sup])
        db.session.commit()
        return {"category_id": cat.id, "supplier_id": sup.id}
