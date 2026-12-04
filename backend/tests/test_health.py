from fastapi.testclient import TestClient
from pydantic import BaseModel, field_validator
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
    assert "message" in body["error"]
    assert isinstance(body["error"]["message"], str)
    assert body["error"]["message"]
    assert "details" in body["error"]
    assert body["error"]["details"] is None


def test_unexpected_exception_uses_internal_error_envelope():
    app = create_app()

    @app.get("/api/v1/test-boom")
    def boom():
        raise RuntimeError("boom")

    client = TestClient(app, raise_server_exceptions=False)
    res = client.get("/api/v1/test-boom")
    assert res.status_code == 500
    body = res.json()
    assert body == {
        "error": {
            "code": "INTERNAL_ERROR",
            "message": "An unexpected internal error occurred",
            "details": None,
        }
    }


def test_validation_error_with_value_error_is_json_serializable():
    app = create_app()

    class SamplePayload(BaseModel):
        weight: float

        @field_validator("weight")
        @classmethod
        def must_be_positive(cls, value: float) -> float:
            if value <= 0:
                raise ValueError("weight must be positive")
            return value

    @app.post("/api/v1/test-validate")
    def validate(payload: SamplePayload):
        return payload

    client = TestClient(app)
    res = client.post("/api/v1/test-validate", json={"weight": -1})
    assert res.status_code == 422
    body = res.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert body["error"]["message"] == "Request validation failed"
    assert isinstance(body["error"]["details"], list)
    assert len(body["error"]["details"]) == 1
