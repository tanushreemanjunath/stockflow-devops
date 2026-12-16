def test_overview_reports_and_csv_export(admin_client, sample_refs):
    p = admin_client.post(
        "/api/products",
        json={
            "name": "Industrial Barcode Scanner",
            "sku": "SCAN-2D-PRO",
            "category_id": sample_refs["category_id"],
            "supplier_id": sample_refs["supplier_id"],
            "unit_price": 199.00,
            "quantity": 6,
            "min_threshold": 10,
        },
        headers=admin_client.csrf_headers,
    ).get_json()["product"]

    admin_client.post(
        "/api/transactions",
        json={
            "product_id": p["id"],
            "movement_type": "in",
            "quantity": 10,
            "reference_number": "PO-1010",
            "notes": "Restock batch",
        },
        headers=admin_client.csrf_headers,
    )

    ov_m = admin_client.get("/api/overview?period=monthly")
    assert ov_m.status_code == 200
    data_m = ov_m.get_json()
    assert data_m["kpis"]["total_products"]["value"] == 1
    assert data_m["kpis"]["total_units"]["value"] == 16
    assert len(data_m["kpis"]["inventory_value"]["sparkline"]) == 10
    assert len(data_m["movement_chart"]["labels"]) == 12

    ov_w = admin_client.get("/api/overview?period=weekly")
    assert ov_w.status_code == 200
    assert ov_w.get_json()["movement_chart"]["period"] == "weekly"

    rep = admin_client.get("/api/reports")
    assert rep.status_code == 200
    rep_json = rep.get_json()
    assert rep_json["summary"]["total_units"] == 16
    assert len(rep_json["monthly_activity"]) == 12
    assert len(rep_json["most_moved_products"]) == 1

    for rtype in ("inventory", "movements", "low_stock"):
        csv_resp = admin_client.get(f"/api/reports/export?type={rtype}")
        assert csv_resp.status_code == 200
        assert "text/csv" in csv_resp.content_type
        assert "attachment;" in csv_resp.headers["Content-Disposition"]


def test_notifications_read_and_unread_flow(admin_client, sample_refs):
    admin_client.post(
        "/api/products",
        json={
            "name": "Safety Helmet",
            "sku": "PPE-HLM-01",
            "category_id": sample_refs["category_id"],
            "supplier_id": sample_refs["supplier_id"],
            "unit_price": 24.00,
            "quantity": 3,
            "min_threshold": 10,
        },
        headers=admin_client.csrf_headers,
    )

    notifs = admin_client.get("/api/notifications").get_json()
    assert notifs["unread_count"] >= 2
    first_id = notifs["items"][0]["id"]

    m1 = admin_client.patch(
        f"/api/notifications/{first_id}/read",
        json={"is_read": True},
        headers=admin_client.csrf_headers,
    )
    assert m1.status_code == 200
    assert m1.get_json()["notification"]["is_read"] is True

    mall = admin_client.post("/api/notifications/read-all", headers=admin_client.csrf_headers)
    assert mall.status_code == 200
    assert mall.get_json()["unread_count"] == 0


def test_health_and_metrics_endpoints(client):
    health = client.get("/health")
    assert health.status_code == 200
    hjson = health.get_json()
    assert hjson["status"] == "healthy"
    assert hjson["database"] == "connected"

    metrics = client.get("/metrics")
    assert metrics.status_code == 200
    text_body = metrics.get_data(as_text=True)
    assert "stockflow_http_requests_total" in text_body
    assert "stockflow_http_request_duration_seconds" in text_body
    assert "stockflow_app_up" in text_body
