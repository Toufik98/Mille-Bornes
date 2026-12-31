from fastapi.testclient import TestClient

from app.main import app


def test_room():
    # « with » : une seule boucle d'événements pour les deux connexions, comme en service.
    with TestClient(app) as client, client.websocket_connect("/api/v1/ws") as a:
        assert a.receive_json() == {"presents": 1}
        with client.websocket_connect("/api/v1/ws") as b:
            assert a.receive_json() == b.receive_json() == {"presents": 2}
            b.send_text("x" * 300)
            assert a.receive_json() == b.receive_json() == {"texte": "x" * 200}
        assert a.receive_json() == {"presents": 1}
