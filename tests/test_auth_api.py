from tests.conftest import get_csrf_headers


def test_unauthenticated_access_blocked(client):
    resp = client.get("/")
    assert resp.status_code in (302, 308)
    final = client.get("/", follow_redirects=True)
    assert final.status_code == 200
    assert b"login" in final.data.lower()
    assert client.get("/api/overview").status_code == 401
    assert client.get("/api/products").status_code == 401
    assert client.get("/api/users").status_code == 401


def test_csrf_required_for_mutations(client):
    resp = client.post("/api/auth/login", json={"email": "admin@stockflow.test", "password": "AdminPassword123!"})
    assert resp.status_code == 403
    assert resp.get_json()["error"]["code"] == "csrf_invalid"


def test_register_login_logout_profile_password_flow(client):
    headers = get_csrf_headers(client)

    weak = client.post(
        "/api/auth/register",
        json={"full_name": "Alex Rivera", "email": "alex@warehouse.test", "password": "short"},
        headers=headers,
    )
    assert weak.status_code == 400

    reg = client.post(
        "/api/auth/register",
        json={"full_name": "Alex Rivera", "email": "alex@warehouse.test", "password": "StrongPassword1!"},
        headers=headers,
    )
    assert reg.status_code == 201
    body = reg.get_json()
    assert body["user"]["role"] == "staff"
    auth_headers = {"X-CSRF-Token": body["csrf_token"]}

    dup = client.post(
        "/api/auth/register",
        json={"full_name": "Alex Clone", "email": "alex@warehouse.test", "password": "StrongPassword1!"},
        headers=auth_headers,
    )
    assert dup.status_code == 409

    upd = client.put(
        "/api/auth/profile",
        json={"full_name": "Alex M. Rivera", "email": "alex.m@warehouse.test"},
        headers=auth_headers,
    )
    assert upd.status_code == 200
    assert upd.get_json()["user"]["full_name"] == "Alex M. Rivera"

    bad_pw = client.put(
        "/api/auth/password",
        json={"current_password": "WrongPassword1!", "new_password": "NewPassword99!"},
        headers=auth_headers,
    )
    assert bad_pw.status_code == 400

    ok_pw = client.put(
        "/api/auth/password",
        json={"current_password": "StrongPassword1!", "new_password": "NewPassword99!"},
        headers=auth_headers,
    )
    assert ok_pw.status_code == 200

    out = client.post("/api/auth/logout", headers=auth_headers)
    assert out.status_code == 200
    assert client.get("/api/auth/me").status_code == 401

    new_headers = {"X-CSRF-Token": out.get_json()["csrf_token"]}
    login = client.post(
        "/api/auth/login",
        json={"email": "alex.m@warehouse.test", "password": "NewPassword99!"},
        headers=new_headers,
    )
    assert login.status_code == 200


def test_rbac_staff_restrictions_and_admin_user_management(admin_client, staff_client, sample_refs):
    assert (
        staff_client.post(
            "/api/categories",
            json={"name": "Unauthorized Cat"},
            headers=staff_client.csrf_headers,
        ).status_code
        == 403
    )
    assert (
        staff_client.delete(
            f"/api/suppliers/{sample_refs['supplier_id']}",
            headers=staff_client.csrf_headers,
        ).status_code
        == 403
    )
    assert staff_client.get("/api/users").status_code == 403

    users_resp = admin_client.get("/api/users")
    assert users_resp.status_code == 200
    assert len(users_resp.get_json()["items"]) == 2

    created = admin_client.post(
        "/api/users",
        json={
            "full_name": "Jordan Operator",
            "email": "jordan@stockflow.test",
            "password": "OperatorPass123!",
            "role": "staff",
        },
        headers=admin_client.csrf_headers,
    )
    assert created.status_code == 201
    new_uid = created.get_json()["user"]["id"]

    me_id = admin_client.get("/api/auth/me").get_json()["user"]["id"]
    assert admin_client.delete(f"/api/users/{me_id}", headers=admin_client.csrf_headers).status_code == 409
    assert admin_client.put(f"/api/users/{me_id}", json={"role": "staff"}, headers=admin_client.csrf_headers).status_code == 409

    upd = admin_client.put(
        f"/api/users/{new_uid}",
        json={"role": "admin", "is_active": False},
        headers=admin_client.csrf_headers,
    )
    assert upd.status_code == 200
    assert upd.get_json()["user"]["is_active"] is False

    deletable = admin_client.post(
        "/api/users",
        json={
            "full_name": "Temp Staff",
            "email": "temp.staff@stockflow.test",
            "password": "OperatorPass123!",
            "role": "staff",
        },
        headers=admin_client.csrf_headers,
    )
    assert deletable.status_code == 201
    del_uid = deletable.get_json()["user"]["id"]

    assert admin_client.delete(f"/api/users/{del_uid}", headers=admin_client.csrf_headers).status_code == 200