"""Measure the real Aether Rift stream and its presentation ablations.

The default invocation uses one explicitly selected idle GPU and runs for at least
two minutes. Every throughput and memory number in the output is captured from the
WebSocket stream or CUDA telemetry. WebP and homography measurements operate on
frames captured during that same run.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import statistics
import sys
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
VENDOR = ROOT / "vendor" / "lingbot-world-v2-realtime"
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(VENDOR))

from backend.server import create_app, real_engine_factory  # noqa: E402


SEED = ROOT / "assets" / "seeds" / "stage1_floating_ruins.png"
ACTION_PATH = VENDOR / "examples" / "00"
CHECKPOINT = VENDOR / "weights" / "lingbot-world-v2-1.3b-causal-fast"
ASSETS = VENDOR / "weights" / "lingbot-world-v2-14b-causal-fast"


def percentile(values: list[float], quantile: float) -> float:
    if not values:
        return float("nan")
    ordered = sorted(values)
    index = (len(ordered) - 1) * quantile
    low = math.floor(index)
    high = math.ceil(index)
    return ordered[low] + (ordered[high] - ordered[low]) * (index - low)


def build_factory(args: argparse.Namespace):
    def factory():
        return real_engine_factory(
            SEED,
            "A floating ancient ruin skiff crosses a luminous aether rift, crisp cinematic game world",
            ACTION_PATH,
            CHECKPOINT,
            ASSETS,
            device=0,
            decoder_gpu=1 if args.decoder_gpu is not None else None,
            seed=args.seed,
            chunk_size=args.chunk_size,
            frame_num=args.frame_num,
            preset=args.preset,
            denoising_steps=args.denoising_steps,
            loop=True,
        )

    factory.mode = "real"
    return factory


def stream_run(args: argparse.Namespace, minimum_duration: float = 120.0) -> dict[str, Any]:
    """Collect paired telemetry and WebP frames from the real endpoint."""
    app = create_app(build_factory(args))
    started = time.monotonic()
    deadline = None
    frames: list[np.ndarray] = []
    arrival_times: list[float] = []
    chunk_first: dict[int, float] = {}
    telemetry_rows: list[dict[str, Any]] = []
    with TestClient(app) as client:
        with client.websocket_connect("/ws/game") as websocket:
            init = websocket.receive_json()
            if init.get("mode") != "real":
                raise RuntimeError(f"real endpoint did not initialize: {init}")
            deadline = time.monotonic() + max(float(minimum_duration), float(args.duration))
            while time.monotonic() < deadline:
                telemetry = websocket.receive_json()
                payload = websocket.receive_bytes()
                now = time.monotonic()
                image = np.asarray(Image.open(__import__("io").BytesIO(payload)).convert("RGB"))
                frames.append(image)
                arrival_times.append(now)
                telemetry_rows.append(telemetry)
                chunk = int(telemetry["chunk_id"])
                chunk_first.setdefault(chunk, now)
                if len(frames) == 1:
                    websocket.send_json({"type": "camera_state", "keys": ["KeyW"], "dx": 2.0, "dy": -1.0, "seq": 1})
                    websocket.send_json({"type": "spell_cast", "spell": "frost"})
    elapsed = time.monotonic() - started
    chunks = sorted(chunk_first)
    chunk_intervals = np.diff([chunk_first[c] for c in chunks]).tolist()
    # The first five chunks include graph warm-up and cache filling. The rest is
    # the measured steady-state interval distribution.
    warm_intervals = chunk_intervals[:5]
    steady_intervals = chunk_intervals[5:]
    vram = [float(row.get("vram_gb", 0.0)) for row in telemetry_rows]
    depths = [int(row.get("buffer_depth", 0)) for row in telemetry_rows]
    frame_indices: dict[int, list[int]] = {}
    for row in telemetry_rows:
        frame_indices.setdefault(int(row["chunk_id"]), []).append(int(row["frame_id"]) % 16)
    frame_id_gaps = sum(
        max(0, max(indices) - min(indices) + 1 - len(set(indices)))
        for indices in frame_indices.values()
        if indices
    )
    if not telemetry_rows:
        raise RuntimeError("stream ended before the first frame arrived")
    return {
        "duration_s": elapsed,
        "endurance_duration_s": elapsed,
        "frames_received": len(frames),
        "chunks_received": len(chunks),
        "first_frame_latency_ms": float(telemetry_rows[0]["chunk_latency_ms"]),
        "warm_chunk_intervals_ms": [round(value * 1000.0, 3) for value in warm_intervals],
        "steady_chunk_intervals_ms": [round(value * 1000.0, 3) for value in steady_intervals],
        "steady_interval_p50_ms": round(percentile([value * 1000 for value in steady_intervals], 0.5), 3),
        "steady_interval_p95_ms": round(percentile([value * 1000 for value in steady_intervals], 0.95), 3),
        "steady_fps": round(16.0 / percentile(steady_intervals, 0.5), 4) if steady_intervals else None,
        "peak_vram_gb": round(max(vram, default=0.0), 4),
        "buffer_depth_min": min(depths, default=0),
        "buffer_depth_max": max(depths, default=0),
        "buffer_empty_observations": sum(depth == 0 for depth in depths),
        "frame_id_gaps": frame_id_gaps,
        "buffer_underrun_rate": round(frame_id_gaps / max(1, len(telemetry_rows)), 8),
        "attention_backend": telemetry_rows[-1].get("attention_backend") if telemetry_rows else None,
        "execution_mode": telemetry_rows[-1].get("execution_mode") if telemetry_rows else None,
        "frames": frames,
        "telemetry": telemetry_rows,
        "arrival_times": arrival_times,
    }


def webp_ablation(frame: np.ndarray, qualities: list[int]) -> list[dict[str, Any]]:
    image = Image.fromarray(frame, mode="RGB")
    rows = []
    for quality in qualities:
        samples = []
        sizes = []
        for _ in range(5):
            import io
            output = io.BytesIO()
            started = time.perf_counter()
            image.save(output, format="WEBP", quality=quality, method=0)
            samples.append((time.perf_counter() - started) * 1000.0)
            sizes.append(len(output.getvalue()))
        rows.append({"quality": quality, "bytes": int(statistics.median(sizes)),
                     "encode_ms_median": round(statistics.median(samples), 4)})
    return rows


def homography_ablation(frame: np.ndarray) -> list[dict[str, Any]]:
    height, width = frame.shape[:2]
    focal = 0.5 * height / math.tan(math.radians(70.0) / 2.0)
    k = np.array([[focal, 0, width / 2], [0, focal, height / 2], [0, 0, 1]], dtype=np.float64)
    rows = []
    for yaw_deg in (0.0, 0.5, 1.0, 2.0):
        yaw = math.radians(yaw_deg)
        rotation = np.array([[math.cos(yaw), 0, math.sin(yaw)], [0, 1, 0],
                             [-math.sin(yaw), 0, math.cos(yaw)]], dtype=np.float64)
        homography = k @ rotation @ np.linalg.inv(k)
        warped = cv2.warpPerspective(frame, homography, (width, height), flags=cv2.INTER_LINEAR,
                                     borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        source = frame.astype(np.float32)
        error = np.abs(warped.astype(np.float32) - source)
        valid = np.any(warped != 0, axis=2)
        rows.append({"yaw_deg": yaw_deg, "mae_rgb": round(float(error.mean()), 5),
                     "valid_fraction": round(float(valid.mean()), 6)})
    return rows


def write_figures(result: dict[str, Any]) -> None:
    import matplotlib.pyplot as plt

    figure_dir = ROOT / "docs" / "figures"
    figure_dir.mkdir(parents=True, exist_ok=True)
    intervals = result["steady_chunk_intervals_ms"]
    fig, axis = plt.subplots(figsize=(8, 4.5), dpi=160)
    axis.plot(np.arange(1, len(intervals) + 1), intervals, color="#36c2b4", linewidth=1.6)
    axis.axhline(result["steady_interval_p50_ms"], color="#f0a34a", linestyle="--", label="p50")
    axis.set(xlabel="Steady-state chunk index", ylabel="Chunk interval (ms)", title="LingBot-World 2.0 steady-state timing")
    axis.grid(alpha=0.25)
    axis.legend()
    fig.tight_layout()
    fig.savefig(figure_dir / "t8_steady_chunk_intervals.png")
    plt.close(fig)

    fig, axis = plt.subplots(figsize=(7, 4.5), dpi=160)
    webp = result["webp_ablation"]
    axis.bar([str(row["quality"]) for row in webp], [row["bytes"] for row in webp], color="#6d8cff")
    axis.set(xlabel="WebP quality", ylabel="Encoded bytes", title="WebP transport-size ablation")
    axis.grid(axis="y", alpha=0.25)
    fig.tight_layout()
    fig.savefig(figure_dir / "t8_webp_quality.png")
    plt.close(fig)

    fig, axis = plt.subplots(figsize=(7, 4.5), dpi=160)
    warp = result["homography_ablation"]
    axis.plot([row["yaw_deg"] for row in warp], [row["mae_rgb"] for row in warp], marker="o", color="#ef6c78")
    axis.set(xlabel="Rotation delta (degrees)", ylabel="Mean absolute RGB difference", title="Homography warp error")
    axis.grid(alpha=0.25)
    fig.tight_layout()
    fig.savefig(figure_dir / "t8_homography_error.png")
    plt.close(fig)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gpu", type=int, default=4, help="Physical GPU exposed as CUDA device zero")
    parser.add_argument("--decoder-gpu", type=int, default=None, help="Optional visible decoder device index")
    parser.add_argument("--duration", type=float, default=125.0, help="Endurance duration, clamped to 120 seconds")
    parser.add_argument("--minimum-duration", type=float, default=120.0,
                        help="Minimum duration for the run. Use a shorter value only for ablations.")
    parser.add_argument("--frame-num", type=int, default=65)
    parser.add_argument("--chunk-size", type=int, default=4)
    parser.add_argument("--denoising-steps", type=int, choices=(2, 3, 4), default=4)
    parser.add_argument("--preset", choices=("fast", "exact", "stock"), default="fast")
    parser.add_argument("--seed", type=int, default=17)
    parser.add_argument("--webp-qualities", default="60,80,95")
    parser.add_argument("--output", type=Path, default=ROOT / "bench" / "results" / "t8_real_benchmark.json")
    parser.add_argument("--denoising-ablation", action="store_true",
                        help="Run additional measured 2-step and 3-step streams and save their results.")
    parser.add_argument("--two-gpu-output", type=Path,
                        default=ROOT / "bench" / "results" / "t8_two_gpu_benchmark.json")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    for path in (SEED, CHECKPOINT, ASSETS, ACTION_PATH):
        if not path.exists():
            raise FileNotFoundError(path)
    os.environ["CUDA_VISIBLE_DEVICES"] = str(args.gpu) if args.decoder_gpu is None else f"{args.gpu},{args.decoder_gpu}"
    os.environ.setdefault("TMPDIR", str(ROOT.parent / "tmp"))
    os.environ.setdefault("TORCHINDUCTOR_CACHE_DIR", str(ROOT / ".inductor_cache"))
    result = stream_run(args, minimum_duration=args.minimum_duration)
    result["gpu_visible"] = os.environ["CUDA_VISIBLE_DEVICES"]
    result["denoising_steps"] = args.denoising_steps
    result["webp_ablation"] = webp_ablation(result["frames"][-1], [int(value) for value in args.webp_qualities.split(",")])
    result["homography_ablation"] = homography_ablation(result["frames"][-1])
    result.pop("frames")
    result.pop("telemetry")
    result.pop("arrival_times")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n")
    write_figures(result)
    if args.denoising_ablation:
        ablation = []
        for steps in (2, 3):
            args.denoising_steps = steps
            measured = stream_run(args, minimum_duration=args.minimum_duration)
            measured.pop("frames")
            measured.pop("telemetry")
            measured.pop("arrival_times")
            measured["denoising_steps"] = steps
            ablation.append(measured)
        (ROOT / "bench" / "results" / "t8_denoising_ablation.json").write_text(
            json.dumps(ablation, indent=2) + "\n"
        )
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
