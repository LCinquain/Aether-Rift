"""FastAPI streaming gateway for Aether Rift.

The producer runs the engine in a worker thread and places frames into a bounded
async queue.  The WebSocket consumer sends a telemetry JSON message followed by
its WebP payload, keeping slow clients from blocking generation.
"""
from __future__ import annotations
import asyncio
import io
import os
import threading
import time
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image
from .engine import MockWorldEngine
from .game_state import GameState
from .referee import AsyncVisualReferee

ROOT = Path(__file__).resolve().parents[1]
STAGE_SEED_PATHS = {
    1: ROOT / "assets" / "seeds" / "stage1_floating_ruins.png",
    2: ROOT / "assets" / "seeds" / "stage2_molten_canyon.png",
    3: ROOT / "assets" / "seeds" / "stage3_aether_citadel.png",
}
STAGE_PROMPTS = {
    1: "Aerial flight through spaced sunlit sandstone floating ruin islands with pale glowing blue crystals above a vast sunlit mountain valley and drifting clouds, crisp blue sky above, stable level horizon",
    2: "Aerial flight through spaced ancient stone floating ruin islands crackling with cyan lightning arcs beneath dramatic slate-blue storm clouds above a rugged misty mountain valley, stable level horizon",
    3: "Aerial flight through spaced golden sandstone floating sanctuary islands toward a distant sunlit sky citadel above warm golden clouds and rugged mountain ridges, bright blue sky zenith, stable level horizon",
}
SPELL_PROMPTS = {
    "frost": "Aerial flight through spaced floating stone ruin islands dusted with shimmering cyan frost crystals and cool aurora mist above a deep mountain valley, bright sky above, stable level horizon",
    "storm": "Aerial flight through spaced floating stone ruin islands surrounded by dramatic storm clouds and bright cyan lightning arcs above a rugged mountain valley, stable level horizon",
    "solar": "Aerial flight through spaced floating stone ruin islands bathed in blazing golden sunlight and warm amber volumetric god-rays above sunlit clouds and mountain ridges, stable level horizon",
}

def _load_stage_image(stage: int):
    path = STAGE_SEED_PATHS.get(int(stage))
    if path and path.exists():
        return Image.open(path).convert("RGB")
    return None
FRONTEND = ROOT / "frontend"

class StreamSession:
    def __init__(self, engine, referee=None):
        self.engine = engine
        self.game = GameState()
        self.queue: asyncio.Queue = asyncio.Queue(maxsize=16)
        self.stop = asyncio.Event()
        self._closed = False
        self._reset_requested = False
        self.paused = False
        self.started = time.monotonic()
        self.producer_task = None
        self.referee = referee or AsyncVisualReferee(
            use_model=os.environ.get("AETHER_REFEREE_SIGLIP2", "0") == "1"
        )
        self.referee_task = None
        self.referee_scores = {}
        self._frame_times = deque(maxlen=32)
        self._last_tick = time.monotonic()
        self._engine_fps = 0.0
        self._engine_lock = asyncio.Lock()
        self._engine_sync_lock = threading.RLock()
        self._last_referee_time = time.monotonic()

    async def start(self):
        self.producer_task = asyncio.create_task(self._produce())

    async def _produce(self):
        loop = asyncio.get_running_loop()
        iterator = iter(self.engine.frames())
        try:
            while not self.stop.is_set():
                # Never hold _engine_lock across blocking next(iterator) — otherwise
                # close()/reset() deadlocks if the engine is paused or rebuilding.
                frame = await loop.run_in_executor(None, lambda: next(iterator, None))
                if frame is None:
                    if self._reset_requested and not self.stop.is_set():
                        self._reset_requested = False
                        iterator = iter(self.engine.frames())
                        continue
                    break
                if self.stop.is_set():
                    break
                await self.queue.put(frame)
        except (StopAsyncIteration, asyncio.CancelledError):
            pass
        except Exception:
            # Surface a failed real-engine generation to the WebSocket consumer
            # instead of leaving it blocked forever on an empty queue.
            import logging
            logging.getLogger(__name__).exception("engine producer failed")
        finally:
            try:
                self.queue.put_nowait(None)
            except asyncio.QueueFull:
                pass

    async def close(self):
        if self._closed:
            return
        self._closed = True
        self.stop.set()
        if hasattr(self.engine, "set_paused"):
            self.engine.set_paused(False)
        # Drain queue so a producer blocked on queue.put() wakes immediately
        while True:
            try:
                self.queue.get_nowait()
            except asyncio.QueueEmpty:
                break
        await asyncio.to_thread(self._close_engine)
        if self.producer_task:
            self.producer_task.cancel()
            await asyncio.gather(self.producer_task, return_exceptions=True)
        if self.referee_task and not self.referee_task.done():
            self.referee_task.cancel()
        await self.referee.close()

    def _close_engine(self):
        with self._engine_sync_lock:
            self.engine.close()

    def _reset_engine(self, seed, prompt):
        with self._engine_sync_lock:
            stage1_img = _load_stage_image(1)
            stage1_prompt = prompt if prompt is not None else STAGE_PROMPTS[1]
            try:
                self.engine.reset(seed, stage1_prompt, image=stage1_img)
            except TypeError:
                self.engine.reset(seed, stage1_prompt)

    async def reset(self, seed=None, prompt=None):
        self._reset_requested = True
        self.game.reset(seed)
        while True:
            try:
                self.queue.get_nowait()
            except asyncio.QueueEmpty:
                break
        await asyncio.to_thread(self._reset_engine, seed, prompt)

    def advance_frame(self, frame):
        """Advance gameplay and update a measured rolling generation rate."""
        now = time.monotonic()
        dt = max(0.0, min(now - self._last_tick, 1.0))
        self._last_tick = now
        if not self.paused:
            self.game.tick(dt)
        ready = float(getattr(frame, "t_ready", now))
        self._frame_times.append(ready)
        if len(self._frame_times) >= 2:
            elapsed = self._frame_times[-1] - self._frame_times[0]
            if elapsed > 0:
                self._engine_fps = (len(self._frame_times) - 1) / elapsed

        if self.referee_task is None or self.referee_task.done():
            if self.referee_task is not None:
                try:
                    self.referee_scores = self.referee_task.result()
                    referee_dt = max(0.0, min(now - self._last_referee_time, 1.0))
                    self.game.apply_referee_feedback(self.referee_scores, referee_dt)
                    self._last_referee_time = now
                except (asyncio.CancelledError, Exception):
                    self.referee_scores = {}
            objective = f"stage_{self.game.stage}_rift"
            self.referee_task = asyncio.create_task(
                self.referee.score(getattr(frame, "rgb", frame), objective)
            )

    def update_input(self, message: dict[str, Any]) -> None:
        """Forward browser keyboard and mouse state to whichever engine is active."""
        keys = message.get("keys", message.get("held", []))
        if isinstance(keys, str):
            keys = [keys]
        updater = getattr(self.engine, "update_input", None)
        if updater is not None:
            updater(
                keys or [],
                dx=float(message.get("dx", message.get("mouse_dx", 0.0))),
                dy=float(message.get("dy", message.get("mouse_dy", 0.0))),
                seq=message.get("seq"),
            )

    async def wait_for_frame(self):
        """Return the next frame or ``None`` when a producer has stopped."""
        return await self.queue.get()


def create_app(engine_factory=None) -> FastAPI:
    factory = engine_factory or (lambda: MockWorldEngine(cadence=0.01))
    mode = getattr(factory, "mode", "real" if engine_factory is not None else "mock")
    session_guard = asyncio.Lock()
    active_session = None
    @asynccontextmanager
    async def lifespan(app): yield
    app = FastAPI(title="Aether Rift Streaming Server", lifespan=lifespan)

    @app.middleware("http")
    async def no_cache_frontend(request, call_next):
        response = await call_next(request)
        if request.url.path == "/" or request.url.path.startswith("/static/"):
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
        return response
    if FRONTEND.is_dir():
        app.mount("/static", StaticFiles(directory=str(FRONTEND)), name="static")

    @app.get("/")
    async def index():
        p = FRONTEND / "index.html"
        return FileResponse(p) if p.exists() else {"service": "aether-rift", "ws": "/ws/game"}

    @app.get("/api/health")
    async def health(): return {"status": "ok", "mode": mode}

    @app.get("/api/presets")
    async def presets(): return {"presets": ["mock", "fast", "quality"]}

    @app.websocket("/ws/game")
    async def game_socket(ws: WebSocket):
        await ws.accept()
        nonlocal active_session
        async with session_guard:
            if active_session is not None:
                await active_session.close()
            # Factory construction and a shared real-engine reset happen while
            # the ownership lock is held, but off the event loop thread.
            engine = await asyncio.to_thread(factory)
            session = StreamSession(engine)
            active_session = session
            await session.start()
        await ws.send_json({"type": "init", "mode": mode, "game_state": session.game.snapshot()})
        async def receive_control():
            try:
                while True:
                    msg = await ws.receive_json(); kind = msg.get("type", msg.get("event", ""))
                    if kind in ("input", "camera_state"):
                        session.update_input(msg)
                        continue
                    if kind in ("spell", "spell_cast"):
                        spell_name = str(msg.get("spell", msg.get("name", "bolt")))
                        combat_mode = bool(msg.get("combat_mode", False))
                        if session.game.cast_spell(spell_name, advance_stage=not combat_mode):
                            spell_prompt = SPELL_PROMPTS.get(spell_name)
                            if spell_prompt and hasattr(session.engine, "update_prompt"):
                                session.engine.update_prompt(spell_prompt)
                        await ws.send_json({"type": "state", "game_state": session.game.snapshot()})
                    elif kind == "target_hit":
                        spell_name = str(msg.get("spell", "bolt"))
                        advanced = session.game.record_target_hit(
                            spell_name,
                            destroyed=bool(msg.get("destroyed", False)),
                            stage_cleared=bool(msg.get("stage_cleared", False)),
                        )
                        if advanced:
                            next_prompt = STAGE_PROMPTS.get(session.game.stage)
                            next_image = _load_stage_image(session.game.stage)
                            if hasattr(session.engine, "rift_jump"):
                                session.engine.rift_jump(image=next_image, prompt=next_prompt)
                            elif next_prompt and hasattr(session.engine, "update_prompt"):
                                session.engine.update_prompt(next_prompt)
                            await ws.send_json({"type": "rift_jump", "stage": session.game.stage, "game_state": session.game.snapshot()})
                        else:
                            await ws.send_json({"type": "state", "game_state": session.game.snapshot()})
                    elif kind == "player_hit":
                        session.game.apply_hazard(float(msg.get("damage", 12.0)))
                        await ws.send_json({"type": "state", "game_state": session.game.snapshot()})
                    elif kind == "pause":
                        session.paused = bool(msg.get("paused", not session.paused))
                        if hasattr(session.engine, "set_paused"):
                            session.engine.set_paused(session.paused)
                        await ws.send_json({"type": "pause", "paused": session.paused, "game_state": session.game.snapshot()})
                    elif kind == "reset":
                        session.paused = False
                        if hasattr(session.engine, "set_paused"):
                            session.engine.set_paused(False)
                        await session.reset(msg.get("seed"), msg.get("prompt"))
                        await ws.send_json({"type": "init", "mode": mode, "game_state": session.game.snapshot()})
                    elif kind == "mode":
                        await ws.send_json({"type":"mode", "mode": msg.get("mode", "mock")})
            except (WebSocketDisconnect, asyncio.CancelledError): pass
        control = asyncio.create_task(receive_control())
        try:
            while True:
                frame = await session.queue.get()
                if frame is None:
                    break
                session.advance_frame(frame)
                buf = io.BytesIO(); Image.fromarray(frame.rgb).save(buf, format="WEBP", quality=80, method=0)
                telemetry = {
                    "type": "frame",
                    "chunk_id": frame.chunk,
                    "frame_id": frame.frame_id,
                    "chunk_latency_ms": round((time.monotonic() - frame.chunk_gen_start) * 1000, 2),
                    "engine_fps": round(session._engine_fps, 3),
                    "vram_gb": round(float(getattr(session.engine, "peak_vram_gb", 0.0)), 3),
                    "attention_backend": getattr(session.engine, "attention_backend", None),
                    "execution_mode": getattr(session.engine, "execution_mode", None),
                    "buffer_depth": session.queue.qsize(),
                    "game_state": session.game.snapshot(),
                    "referee_scores": session.referee_scores,
                    "world_prompt": getattr(session.engine, "prompt", ""),
                    "paused": session.paused,
                }
                await ws.send_json(telemetry); await ws.send_bytes(buf.getvalue())
        except (WebSocketDisconnect, asyncio.CancelledError): pass
        finally:
            control.cancel(); await asyncio.gather(control, return_exceptions=True)
            async with session_guard:
                if active_session is session:
                    await session.close()
                    active_session = None
    return app


def real_engine_factory(
    image_path: str | Path,
    prompt: str,
    action_path: str | Path,
    checkpoint_dir: str | Path,
    assets_dir: str | Path,
    *,
    device: int = 0,
    decoder_gpu: int | None = None,
    seed: int = 42,
    chunk_size: int = 4,
    frame_num: int = 65,
    preset: str = "fast",
    denoising_steps: int = 4,
    loop: bool = False,
    prewarm_prompts: list[str] | None = None,
    prewarm_images: list[Any] | None = None,
):
    """Build a fresh real LingBot stream for one WebSocket session.

    The callable form keeps model construction out of module import and makes the
    GPU-backed path selectable by the integration harness without changing the
    default CPU/mock server used by tests.
    """
    from PIL import Image
    from .engine import RealLingBotEngine

    image = Image.open(image_path).convert("RGB")
    return RealLingBotEngine(
        image=image,
        prompt=prompt,
        action_path=str(action_path),
        checkpoint_dir=str(checkpoint_dir),
        assets_dir=str(assets_dir),
        device=device,
        decoder_gpu=decoder_gpu,
        seed=seed,
        chunk_size=chunk_size,
        frame_num=frame_num,
        preset=preset,
        denoising_steps=denoising_steps,
        loop=loop,
        prewarm_prompts=prewarm_prompts,
        prewarm_images=prewarm_images,
    )

app = create_app()
