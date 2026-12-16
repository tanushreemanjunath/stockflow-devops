import pytest
from app.models.product import compute_stock_status


@pytest.mark.parametrize(
    "qty,threshold,expected",
    [
        (0, 10, "out_of_stock"),
        (0, 0, "out_of_stock"),
        (1, 10, "critical"),
        (5, 10, "critical"),
        (6, 10, "low"),
        (10, 10, "low"),
        (11, 10, "healthy"),
        (1, 1, "low"),
        (2, 1, "healthy"),
        (5, 0, "healthy"),
    ],
)
def test_compute_stock_status_boundaries(qty, threshold, expected):
    assert compute_stock_status(qty, threshold) == expected


def test_opening_quantity_creates_incoming_transaction(admin_client, sample_refs):
    resp = admin_client.post(
        "/api/products",
        json={
            "name": "Managed 24-Port Switch",
            "sku": "SW-24P-01",
            "category_id": sample_refs["category_id"],
            "supplier_id": sample_refs["supplier_id"],
            "unit_price": 249.50,
            "quantity": 25,
            "min_threshold": 10,
            "description": "Gigabit PoE switch",
        },
        headers=admin_client.csrf_headers,
    )
    assert resp.status_code == 201
    product = resp.get_json()["product"]
    assert product["quantity"] == 25
    assert product["status"] == "healthy"

    detail = admin_client.get(f"/api/products/{product['id']}")
    assert detail.status_code == 200
    txs = detail.get_json()["transactions"]
    assert len(txs) == 1
    assert txs[0]["movement_type"] == "in"
    assert txs[0]["quantity"] == 25
    assert txs[0]["balance_after"] == 25
    assert txs[0]["reference_number"] == "OPENING-SW-24P-01"


def test_direct_quantity_edit_is_forbidden(admin_client, sample_refs):
    create = admin_client.post(
        "/api/products",
        json={
            "name": "Cat6 Patch Cable",
            "sku": "CAB-6-10M",
            "category_id": sample_refs["category_id"],
            "supplier_id": sample_refs["supplier_id"],
            "unit_price": 12.00,
            "quantity": 10,
            "min_threshold": 5,
        },
        headers=admin_client.csrf_headers,
    )
    pid = create.get_json()["product"]["id"]

    bad = admin_client.put(
        f"/api/products/{pid}",
        json={"quantity": 99},
        headers=admin_client.csrf_headers,
    )
    assert bad.status_code == 400
    assert bad.get_json()["error"]["code"] == "direct_quantity_edit_forbidden"

    ok = admin_client.put(
        f"/api/products/{pid}",
        json={"name": "Cat6A Patch Cable", "quantity": 10},
        headers=admin_client.csrf_headers,
    )
    assert ok.status_code == 200
    assert ok.get_json()["product"]["name"] == "Cat6A Patch Cable"


def test_stock_never_goes_negative_and_updates_status(admin_client, sample_refs):
    create = admin_client.post(
        "/api/products",
        json={
            "name": "SFP+ Transceiver",
            "sku": "SFP-10G-SR",
            "category_id": sample_refs["category_id"],
            "supplier_id": sample_refs["supplier_id"],
            "unit_price": 45.00,
            "quantity": 12,
            "min_threshold": 10,
        },
        headers=admin_client.csrf_headers,
    )
    pid = create.get_json()["product"]["id"]

    fail_out = admin_client.post(
        "/api/transactions",
        json={
            "product_id": pid,
            "movement_type": "out",
            "quantity": 15,
            "reference_number": "SO-9001",
            "notes": "Over-allocation attempt",
        },
        headers=admin_client.csrf_headers,
    )
    assert fail_out.status_code == 400
    assert fail_out.get_json()["error"]["code"] == "insufficient_stock"

    low_out = admin_client.post(
        "/api/transactions",
        json={"product_id": pid, "movement_type": "out", "quantity": 4, "reference_number": "SO-9002"},
        headers=admin_client.csrf_headers,
    )
    assert low_out.status_code == 201
    assert low_out.get_json()["product"]["quantity"] == 8
    assert low_out.get_json()["product"]["status"] == "low"

    crit_out = admin_client.post(
        "/api/transactions",
        json={"product_id": pid, "movement_type": "out", "quantity": 3, "reference_number": "SO-9003"},
        headers=admin_client.csrf_headers,
    )
    assert crit_out.status_code == 201
    assert crit_out.get_json()["product"]["status"] == "critical"

    zero_out = admin_client.post(
        "/api/transactions",
        json={"product_id": pid, "movement_type": "out", "quantity": 5, "reference_number": "SO-9004"},
        headers=admin_client.csrf_headers,
    )
    assert zero_out.status_code == 201
    assert zero_out.get_json()["product"]["quantity"] == 0
    assert zero_out.get_json()["product"]["status"] == "out_of_stock"

    notifs = admin_client.get("/api/notifications?type=alerts").get_json()["items"]
    types = {n["type"] for n in notifs}
    assert {"low", "critical", "out_of_stock"}.issubset(types)


def test_transactions_are_immutable(admin_client, sample_refs):
    create = admin_client.post(
        "/api/products",
        json={
            "name": "Rack PDU",
            "sku": "PDU-1U-8",
            "category_id": sample_refs["category_id"],
            "supplier_id": sample_refs["supplier_id"],
            "unit_price": 120.00,
            "quantity": 5,
            "min_threshold": 2,
        },
        headers=admin_client.csrf_headers,
    )
    pid = create.get_json()["product"]["id"]
    tx_id = admin_client.get(f"/api/products/{pid}").get_json()["transactions"][0]["id"]

    for method in ("put", "patch", "delete"):
        resp = getattr(admin_client, method)(
            f"/api/transactions/{tx_id}",
            json={"quantity": 100},
            headers=admin_client.csrf_headers,
        )
        assert resp.status_code == 405
        assert resp.get_json()["error"]["code"] == "transaction_immutable"


def test_deletion_blocked_when_referenced(admin_client, sample_refs):
    p_with_tx = admin_client.post(
        "/api/products",
        json={
            "name": "Fiber Patch Panel",
            "sku": "FPP-24LC",
            "category_id": sample_refs["category_id"],
            "supplier_id": sample_refs["supplier_id"],
            "unit_price": 85.00,
            "quantity": 4,
            "min_threshold": 2,
        },
        headers=admin_client.csrf_headers,
    ).get_json()["product"]

    del_p = admin_client.delete(f"/api/products/{p_with_tx['id']}", headers=admin_client.csrf_headers)
    assert del_p.status_code == 409
    assert del_p.get_json()["error"]["code"] == "product_has_transactions"

    del_cat = admin_client.delete(
        f"/api/categories/{sample_refs['category_id']}", headers=admin_client.csrf_headers
    )
    assert del_cat.status_code == 409
    assert del_cat.get_json()["error"]["code"] == "category_in_use"

    del_sup = admin_client.delete(
        f"/api/suppliers/{sample_refs['supplier_id']}", headers=admin_client.csrf_headers
    )
    assert del_sup.status_code == 409
    assert del_sup.get_json()["error"]["code"] == "supplier_in_use"

    p_empty = admin_client.post(
        "/api/products",
        json={
            "name": "Draft SKU",
            "sku": "DRAFT-001",
            "category_id": sample_refs["category_id"],
            "supplier_id": sample_refs["supplier_id"],
            "unit_price": 10.00,
            "quantity": 0,
            "min_threshold": 5,
        },
        headers=admin_client.csrf_headers,
    ).get_json()["product"]

    del_empty = admin_client.delete(f"/api/products/{p_empty['id']}", headers=admin_client.csrf_headers)
    assert del_empty.status_code == 200
