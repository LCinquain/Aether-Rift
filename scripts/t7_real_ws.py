"""Run the T7 real LingBot smoke test through the project's WebSocket endpoint.

This script intentionally uses one visible idle GPU and remaps it to torch device
zero. It receives one complete 16-frame source chunk, then closes the stream so
the model and CUDA context are released for other users.
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VENDOR = ROOT / "vendor" / "lingbot-world-v2-realtime"
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(VENDOR))

from fastapi.testclient import TestClient

from backend.server import create_app, real_engine_factory


SEED = ROOT / "assets" / "seeds" / "stage1_floating_ruins.png"
ACTION_PATH = VENDOR / "examples" / "00"
CHECKPOINT = VENDOR / "weights" / "lingbot-world-v2-1.3b-causal-fast"
ASSETS = VENDOR / "weights" / "lingbot-world-v2-14b-causal-fast"


def main() -> int:
    if not SEED.exists() or not CHECKPOINT.exists() or not ASSETS.exists():
        raise FileNotFoundError("T7 seed or model weights are missing")

    def factory():
        return real_engine_factory(
            SEED,
            "A floating ancient ruin skiff crosses a luminous aether rift, crisp cinematic game world",
            ACTION_PATH,
            CHECKPOINT,
            ASSETS,
            device=0,
            seed=17,
            chunk_size=4,
            frame_num=65,
            preset="fast",
        )

    factory.mode = "real"
    started = time.monotonic()
    received = 0
    first_latency = None
    last_chunk = None
    peak_vram = 0.0
    attention_backend = None
    execution_mode = None
    app = create_app(factory)
    with TestClient(app) as client:
        with client.websocket_connect("/ws/game") as ws:
            init = ws.receive_json()
            if init.get("mode") != "real":
                raise RuntimeError(f"unexpected mode response: {init}")
            while received < 16:
                telemetry = ws.receive_json()
                payload = ws.receive_bytes()
                if telemetry.get("type") != "frame" or not payload.startswith(b"RIFF"):
                    raise RuntimeError("invalid WebSocket frame pair")
                received += 1
                first_latency = telemetry["chunk_latency_ms"] if first_latency is None else first_latency
                last_chunk = telemetry["chunk_id"]
                peak_vram = max(peak_vram, float(telemetry.get("vram_gb", 0.0)))
                attention_backend = telemetry.get("attention_backend", attention_backend)
                execution_mode = telemetry.get("execution_mode", execution_mode)
            ws.send_json({"type": "camera_state", "keys": ["KeyW"], "dx": 3.0, "dy": -1.0, "seq": 1})
            ws.send_json({"type": "spell_cast", "spell": "frost"})
    result = {
        "mode": "real",
        "gpu_visible": os.environ.get("CUDA_VISIBLE_DEVICES"),
        "frames_received": received,
        "last_chunk_id": last_chunk,
        "first_frame_chunk_latency_ms": first_latency,
        "telemetry_peak_vram_gb": peak_vram,
        "attention_backend": attention_backend,
        "execution_mode": execution_mode,
        "wall_seconds": round(time.monotonic() - started, 3),
    }
    output = ROOT / "bench" / "results" / "t7_real_ws.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
