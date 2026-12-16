def test_categories_and_suppliers_crud(admin_client, staff_client):
    cat_resp = admin_client.post(
        "/api/categories",
        json={"name": "Power & Cooling", "description": "UPS and fans", "icon": "zap", "color": "#22D3EE"},
        headers=admin_client.csrf_headers,
    )
    assert cat_resp.status_code == 201
    cat_id = cat_resp.get_json()["category"]["id"]

    assert (
        admin_client.post(
            "/api/categories",
            json={"name": "power & cooling"},
            headers=admin_client.csrf_headers,
        ).status_code
        == 409
    )

    upd_cat = admin_client.put(
        f"/api/categories/{cat_id}",
        json={"description": "UPS, PDUs, and thermal units"},
        headers=admin_client.csrf_headers,
    )
    assert upd_cat.status_code == 200
    assert "PDUs" in upd_cat.get_json()["category"]["description"]

    sup_resp = staff_client.post(
        "/api/suppliers",
        json={
            "name": "Nordic Supply Co",
            "contact_name": "Lars Lindholm",
            "email": "orders@nordic.test",
            "phone": "+46-555-2211",
            "address": "Stockholm Port 4",
        },
        headers=staff_client.csrf_headers,
    )
    assert sup_resp.status_code == 201
    sup_id = sup_resp.get_json()["supplier"]["id"]

    assert staff_client.get(f"/api/categories/{cat_id}/products").status_code == 200
    assert staff_client.get(f"/api/suppliers/{sup_id}").status_code == 200
    assert admin_client.delete(f"/api/categories/{cat_id}", headers=admin_client.csrf_headers).status_code == 200
    assert admin_client.delete(f"/api/suppliers/{sup_id}", headers=admin_client.csrf_headers).status_code == 200


def test_products_filtering_sorting_pagination_and_search(admin_client, sample_refs):
    items_to_create = [
        ("Alpha Sensor", "SEN-001", 50.00, 40, 10),
        ("Beta Sensor", "SEN-002", 120.00, 8, 10),
        ("Gamma Sensor", "SEN-003", 30.00, 0, 10),
    ]
    for name, sku, price, qty, thresh in items_to_create:
        r = admin_client.post(
            "/api/products",
            json={
                "name": name,
                "sku": sku,
                "category_id": sample_refs["category_id"],
                "supplier_id": sample_refs["supplier_id"],
                "unit_price": price,
                "quantity": qty,
                "min_threshold": thresh,
            },
            headers=admin_client.csrf_headers,
        )
        assert r.status_code == 201

    dup = admin_client.post(
        "/api/products",
        json={
            "name": "Duplicate",
            "sku": "sen-001",
            "category_id": sample_refs["category_id"],
            "supplier_id": sample_refs["supplier_id"],
            "unit_price": 10.0,
            "quantity": 1,
            "min_threshold": 1,
        },
        headers=admin_client.csrf_headers,
    )
    assert dup.status_code == 409

    low_only = admin_client.get("/api/products?status=low").get_json()
    assert low_only["pagination"]["total"] == 1
    assert low_only["items"][0]["sku"] == "SEN-002"

    oos_only = admin_client.get("/api/products?status=out_of_stock").get_json()
    assert oos_only["pagination"]["total"] == 1
    assert oos_only["items"][0]["sku"] == "SEN-003"

    sorted_page = admin_client.get("/api/products?sort_by=unit_price&sort_dir=desc&per_page=2&page=1").get_json()
    assert len(sorted_page["items"]) == 2
    assert sorted_page["items"][0]["sku"] == "SEN-002"
    assert sorted_page["pagination"]["total_pages"] == 2

    search = admin_client.get("/api/search?q=SEN-001").get_json()
    assert len(search["products"]) == 1
    assert len(search["transactions"]) == 1


def test_transactions_filtering(admin_client, sample_refs):
    p = admin_client.post(
        "/api/products",
        json={
            "name": "Thermal Label Roll",
            "sku": "LBL-4X6",
            "category_id": sample_refs["category_id"],
            "supplier_id": sample_refs["supplier_id"],
            "unit_price": 15.00,
            "quantity": 50,
            "min_threshold": 10,
        },
        headers=admin_client.csrf_headers,
    ).get_json()["product"]

    tx_resp = admin_client.post(
        "/api/transactions",
        json={
            "product_id": p["id"],
            "movement_type": "out",
            "quantity": 12,
            "reference_number": "DISPATCH-44",
            "notes": "Zone B packing station",
            "transaction_date": "2026-06-15",
        },
        headers=admin_client.csrf_headers,
    )
    assert tx_resp.status_code == 201
    tx_id = tx_resp.get_json()["transaction"]["id"]

    single = admin_client.get(f"/api/transactions/{tx_id}")
    assert single.status_code == 200
    assert single.get_json()["transaction"]["reference_number"] == "DISPATCH-44"

    out_list = admin_client.get("/api/transactions?movement_type=out&search=DISPATCH-44").get_json()
    assert out_list["pagination"]["total"] == 1
    assert out_list["items"][0]["balance_after"] == 38
