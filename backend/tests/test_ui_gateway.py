"""Gateway config/status is available; Razorpay money flow stays disabled."""

from test_api import login, setup_data


def test_gateway_config_status_only(client):
    http, Session = client
    setup_data(Session)
    finance = login(http, "finance@test.local")
    employee = login(http, "employee@test.local")

    empty = http.get("/api/razorpay/config", headers=finance)
    assert empty.status_code == 200, empty.text
    assert empty.json()["configured"] is False
    assert empty.json()["livePaymentsEnabled"] is False

    saved = http.put(
        "/api/razorpay/config",
        json={"keyId": "rzp_test_ABCDEFGH12345678", "keySecret": "a-test-secret-value"},
        headers=finance,
    )
    assert saved.status_code == 200, saved.text
    assert saved.json() == {"ok": True, "mode": "test"}

    configured = http.get("/api/razorpay/config", headers=finance)
    assert configured.json()["configured"] is True
    assert configured.json()["keyId"] == "rzp_test_ABCDEFGH12345678"
    assert "keySecret" not in configured.json()
    assert "secret" not in configured.json().keys()

    assert http.post("/api/razorpay/test", headers=finance).json() == {"ok": True, "mode": "test"}
    assert http.put(
        "/api/razorpay/config",
        json={"keyId": "rzp_test_ABCDEFGH12345678", "keySecret": "a-test-secret-value"},
        headers=employee,
    ).status_code == 403

    # Checkout is intentionally not implemented here: clear 501, not a silent failure.
    order = http.post("/api/payments/order", json={}, headers=finance)
    assert order.status_code == 501
    assert "not enabled" in order.json()["detail"]

    removed = http.delete("/api/razorpay/config", headers=finance)
    assert removed.status_code == 200, removed.text
    assert http.get("/api/razorpay/config", headers=finance).json()["configured"] is False

    invalid = http.put(
        "/api/razorpay/config",
        json={"keyId": "not-a-key", "keySecret": "a-test-secret-value"},
        headers=finance,
    )
    assert invalid.status_code == 422


def test_utility_and_bank_reference_helpers(client):
    http, Session = client
    setup_data(Session)
    finance = login(http, "finance@test.local")

    boards = http.get("/api/utility/electricity/boards", headers=finance)
    assert boards.status_code == 200, boards.text
    assert len(boards.json()["boards"]) >= 5

    bill = http.post(
        "/api/utility/electricity/fetch-bill",
        json={"boardId": "bescom", "consumerNumber": "1029384756"},
        headers=finance,
    )
    assert bill.status_code == 200, bill.text
    assert bill.json()["totalPaise"] > 0
    assert bill.json()["status"] == "UNPAID"

    bad_bill = http.post(
        "/api/utility/electricity/fetch-bill",
        json={"boardId": "bescom", "consumerNumber": "abc"},
        headers=finance,
    )
    assert bad_bill.status_code == 422 or bad_bill.status_code == 400

    ifsc = http.get("/api/bank/ifsc/HDFC0001234", headers=finance)
    assert ifsc.status_code == 200, ifsc.text
    assert ifsc.json()["bank"] == "HDFC Bank"
    assert ifsc.json()["ok"] is True

    account = http.post(
        "/api/bank/validate-account",
        json={"accountNumber": "1234567890", "ifsc": "HDFC0001234"},
        headers=finance,
    )
    assert account.status_code == 200, account.text
    assert account.json()["valid"] is True
    assert account.json()["accountMasked"] == "******7890"
