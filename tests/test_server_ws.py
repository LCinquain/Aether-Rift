from fastapi.testclient import TestClient

from backend.server import create_app


def test_health_websocket_controls_and_rich_telemetry():
    with TestClient(create_app()) as client:
        assert client.get("/api/health").json()["status"] == "ok"
        with client.websocket_connect("/ws/game") as websocket:
            init = websocket.receive_json()
            assert init["type"] == "init"
            metadata = websocket.receive_json()
            assert metadata["type"] == "frame"
            assert metadata["engine_fps"] >= 0
            assert "referee_scores" in metadata
            payload = websocket.receive_bytes()
            assert payload[:4] == b"RIFF"
            websocket.send_json({"type": "input", "keys": ["KeyW"], "dx": 2, "dy": -1, "seq": 1})
            websocket.send_json({"type": "spell", "spell": "frost"})
            websocket.send_json({"type": "reset", "seed": 7})
            reset_init = websocket.receive_json()
            while reset_init.get("type") != "init":
                if reset_init.get("type") != "frame":
                    reset_init = websocket.receive_json()
                else:
                    websocket.receive_bytes()
                    reset_init = websocket.receive_json()
            assert reset_init["type"] == "init"
            assert reset_init["game_state"]["seed"] == 7


def test_reconnect_closes_previous_session_cleanly():
    class CountingEngine:
        mode = "mock"
        def __init__(self):
            self.closed = 0
            self.reset_count = 0
        def frames(self):
            from backend.engine import MockWorldEngine
            yield from MockWorldEngine(cadence=0, max_chunks=1).frames()
        def close(self):
            self.closed += 1
        def reset(self, seed=None, prompt=None):
            self.reset_count += 1
        def update_input(self, *args, **kwargs):
            return None

    engines = []
    def factory():
        engine = CountingEngine()
        engines.append(engine)
        return engine

    with TestClient(create_app(factory)) as client:
        with client.websocket_connect("/ws/game") as first:
            assert first.receive_json()["type"] == "init"
            assert first.receive_json()["type"] == "frame"
            first.receive_bytes()
        with client.websocket_connect("/ws/game") as second:
            assert second.receive_json()["type"] == "init"
            assert second.receive_json()["type"] == "frame"
            second.receive_bytes()
    assert len(engines) == 2
    assert engines[0].closed == 1
