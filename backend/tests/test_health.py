from fastapi.testclient import TestClient
from app.main import create_app


def test_health_endpoint_returns_ok():
    app = create_app()
    client = TestClient(app)
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_not_found_uses_uniform_error_envelope():
    app = create_app()
    client = TestClient(app)
    res = client.get("/api/v1/nonexistent-route")
    assert res.status_code == 404
    body = res.json()
    assert "error" in body
    assert body["error"]["code"] == "NOT_FOUND"
