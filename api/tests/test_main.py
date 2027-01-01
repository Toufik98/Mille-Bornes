from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    assert client.get("/health").json() == {"status": "ok", "version": "dev", "data": None}


def test_openapi():
    assert client.get("/api/openapi.json").json()["servers"] == [{"url": "/projects/rafalune/"}]
