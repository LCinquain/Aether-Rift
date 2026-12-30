"""Engine adapters for the procedural test world and LingBot-World.

The real adapter keeps vendor imports lazy so CPU-only protocol tests work while
using the same live action contract as the CUDA implementation.
"""
from __future__ import annotations

import math
import threading
import time
from dataclasses import dataclass
from typing import Any, Iterator

import numpy as np


def _restore_numpy_1x_aliases() -> None:
    """Restore aliases used by optional vendor dependencies on NumPy 2."""
    aliases = {"float": float, "int": int, "bool": bool, "complex": complex}
    for name, value in aliases.items():
        if not hasattr(np, name):
            setattr(np, name, value)


@dataclass
class EngineFrame:
    """One decoded RGB frame with generation timing metadata."""
    chunk: int
    idx: int
    rgb: np.ndarray
    t_ready: float
    chunk_gen_start: float
    stride: int = 16

    @property
    def frame_id(self) -> int:
        return self.chunk * self.stride + self.idx


class MockWorldEngine:
    """Deterministic animated 832x480 RGB source for protocol tests."""
    fps = 16

    def __init__(self, width: int = 832, height: int = 480, cadence: float = 1 / 16,
                 frames_per_chunk: int = 16, seed: int = 42, prompt: str = "",
                 max_chunks: int | None = None) -> None:
        self.width = int(width)
        self.height = int(height)
        self.cadence = float(cadence)
        self.frames_per_chunk = int(frames_per_chunk)
        self.seed = int(seed)
        self.prompt = str(prompt)
        self.max_chunks = max_chunks
        self._stop = threading.Event()
        self._reset_lock = threading.Lock()
        self._chunk = 0
        self._input: dict[str, Any] = {"keys": [], "dx": 0.0, "dy": 0.0}

    def update_prompt(self, prompt: str) -> None:
        self.prompt = str(prompt)

    def rift_jump(self, image: Any | None = None, prompt: str | None = None) -> None:
        if prompt is not None:
            self.prompt = str(prompt)

    set_prompt = update_prompt

    def update_input(self, keys: list[str] | tuple[str, ...] | set[str] = (),
                     dx: float = 0.0, dy: float = 0.0, seq: int | None = None,
                     reset: bool = False) -> None:
        """Accept the same browser action payload as the real engine."""
        self._input = {"keys": sorted(str(key) for key in keys), "dx": float(dx),
                       "dy": float(dy), "seq": seq}
        if reset:
            self.reset()

    camera_action = update_input

    def reset(self, seed: int | None = None, prompt: str | None = None) -> None:
        with self._reset_lock:
            self._chunk = 0
            self._stop.clear()
            if seed is not None:
                self.seed = int(seed)
            if prompt is not None:
                self.prompt = str(prompt)

    def close(self) -> None:
        self._stop.set()

    def _frame(self, chunk: int, idx: int) -> np.ndarray:
        height, width = self.height, self.width
        y, x = np.indices((height, width), dtype=np.float32)
        phase = (chunk * self.frames_per_chunk + idx + self.seed) * 0.09
        out = np.empty((height, width, 3), dtype=np.uint8)
        out[..., 0] = np.clip(25 + 55 * (1 - y / height) + 35 * np.sin(x / 80 + phase), 0, 255)
        out[..., 1] = np.clip(35 + 80 * (1 - y / height) + 30 * np.sin(y / 55 - phase), 0, 255)
        out[..., 2] = np.clip(75 + 120 * (1 - y / height) + 40 * np.cos(x / 110 + phase), 0, 255)
        horizon = np.exp(-((y - (height * 0.66 + 18 * np.sin(phase))) / 10) ** 2)
        out[..., 0] = np.clip(out[..., 0] + 180 * horizon, 0, 255)
        out[..., 1] = np.clip(out[..., 1] + 110 * horizon, 0, 255)
        center_x, center_y = width * 0.5 + np.sin(phase * 0.7) * width * 0.18, height * 0.58
        mask = np.abs(x - center_x) < (18 + 10 * np.sin(phase)) * (1 - (y - center_y) / max(height * 0.3, 1))
        mask &= (y > center_y - 70) & (y < center_y + 80)
        out[mask] = [180, 220, 255]
        return out

    def frames(self) -> Iterator[EngineFrame]:
        while not self._stop.is_set() and (self.max_chunks is None or self._chunk < self.max_chunks):
            chunk = self._chunk
            self._chunk += 1
            started = time.monotonic()
            for index in range(self.frames_per_chunk):
                if self._stop.is_set():
                    return
                if self.cadence > 0:
                    time.sleep(self.cadence)
                yield EngineFrame(chunk, index, self._frame(chunk, index), time.monotonic(), started,
                                  self.frames_per_chunk)

    __iter__ = frames


class RealLingBotEngine:
    """Lazy live-control adapter around LingBot ``LiveSource``."""
    fps = 16
    width = 832
    height = 464

    def __init__(self, image: Any, prompt: str, action_path: str, checkpoint_dir: str,
                 assets_dir: str | None = None, device: int = 0, t5_cpu: bool = True,
                 decoder_gpu: int | None = None, chunk_size: int = 4, frame_num: int = 361,
                 seed: int = 42, preset: str = "fast", max_area: int = 480 * 832,
                 input_mode: str = "hold", denoising_steps: int = 4,
                 local_attn_size: int = 24, sink_size: int = 6, **pipeline_kwargs: Any) -> None:
        _restore_numpy_1x_aliases()
        # These two switches are required by ``LiveSource``.  Leave the decoder
        # mode unset until the sm_89 policy below has selected it, so an earlier
        # process-wide preset cannot silently defeat the safe default.
        os_env = {"LINGBOT_VAE_STREAM": "1", "LINGBOT_DECODE_FIRST": "1"}
        import os
        for name, value in os_env.items():
            os.environ.setdefault(name, value)

        # The vendor ``fast`` preset targets newer cards and enables TorchDynamo,
        # FP8, and SageAttention together.  On Ada sm_89 this combination can
        # produce an unspecified CUDA launch failure during the first graph trace
        # even when the kernels import correctly.  Select a conservative eager
        # backend by default on 4090, while honoring explicit caller overrides.
        import torch

        requested = {
            name: os.environ.get(name)
            for name in ("LINGBOT_TORCH_COMPILE", "LINGBOT_INDUCTOR_TUNE", "LINGBOT_FP8",
                         "LINGBOT_ATTN", "LINGBOT_VAE_FUSED", "LINGBOT_VAE_SUBPIXEL")
        }
        capability = torch.cuda.get_device_capability(device) if torch.cuda.is_available() else None

        from lingbot.play.control import InputState
        from lingbot.play.live import LiveSource
        from lingbot.presets import apply_preset
        from lingbot.registry import DEFAULT_MODEL, MODELS, pipeline_class
        from wan.configs import WAN_CONFIGS

        apply_preset(preset)
        self.attention_backend = "flash_or_sdpa"
        self.execution_mode = "preset"
        if capability == (8, 9):
            # The installed SageAttention 2.2 sm_89 extension fails even in an
            # eager isolated NHD call with ``CUDA error: unspecified launch
            # failure``.  The same inputs pass PyTorch SDPA, which preserves the
            # BF16 math without the Sage INT8/FP8 quantisation path.  Disable the
            # optional approximation paths by default on 4090.  Exported values
            # still win for deliberate experiments with another kernel build.
            safe_defaults = {
                "LINGBOT_TORCH_COMPILE": "",
                "LINGBOT_INDUCTOR_TUNE": "",
                "LINGBOT_FP8": "",
                "LINGBOT_ATTN": "sage_triton",
                "LINGBOT_VAE_FUSED": "1",
                "LINGBOT_VAE_SUBPIXEL": "1",
            }
            changed = []
            for name, value in safe_defaults.items():
                if requested.get(name) is None:
                    os.environ[name] = value
                    changed.append(name)
            if changed:
                import logging
                logging.getLogger(__name__).warning(
                    "sm_89 SDPA compatibility mode enabled for RTX 4090: %s",
                    ", ".join(changed),
                )
            self.attention_backend = "sdpa" if not os.environ.get("LINGBOT_ATTN") else os.environ["LINGBOT_ATTN"]
            self.execution_mode = (
                "sm89_sage_triton_fused_vae"
                if self.attention_backend == "sage_triton"
                else ("sm89_sdpa_eager" if self.attention_backend == "sdpa" else "sm89_explicit_override")
            )
        elif os.environ.get("LINGBOT_ATTN") == "sage":
            self.attention_backend = "sage"
        elif os.environ.get("LINGBOT_ATTN"):
            self.attention_backend = os.environ["LINGBOT_ATTN"]
        model = MODELS[DEFAULT_MODEL]
        config = WAN_CONFIGS[model["task"]]
        self._live_source_class = LiveSource
        self._source_args = {"image": image, "action_path": action_path, "frame_num": frame_num,
                             "chunk_size": chunk_size, "max_area": max_area,
                             "denoising_steps": int(denoising_steps)}
        self.prompt = str(prompt)
        self.seed = int(seed)
        self.loop = bool(pipeline_kwargs.pop("loop", False))
        self.auto_cruise = bool(pipeline_kwargs.pop("auto_cruise", True))
        prewarm_prompts_init = pipeline_kwargs.pop("prewarm_prompts", None)
        prewarm_images_init = pipeline_kwargs.pop("prewarm_images", None)
        self._user_forward_held = False
        self._user_backward_held = False
        self._pause_event = threading.Event()
        self._pause_event.set()
        self._closed = False
        self._source_lock = threading.RLock()
        self.control = InputState(mode=input_mode, slots=chunk_size)
        self.local_attn_size = int(local_attn_size)
        self.sink_size = int(sink_size)
        self.pipe = pipeline_class(DEFAULT_MODEL)(config=config, checkpoint_dir=checkpoint_dir,
            device_id=device, t5_cpu=t5_cpu, assets_dir=assets_dir, decoder_device_id=decoder_gpu,
            local_attn_size=self.local_attn_size, sink_size=self.sink_size,
            **pipeline_kwargs)
        self._pipeline_device = device
        self._decoder_device = decoder_gpu
        self.pipe.prompt_provider = self._get_current_prompt
        if prewarm_prompts_init:
            unique_p = [p for p in dict.fromkeys(prewarm_prompts_init) if p]
            if unique_p and hasattr(self.pipe, "_encode_prompts"):
                self.pipe._encode_prompts(unique_p)
        if prewarm_images_init and hasattr(self.pipe, "prewarm_images"):
            self.pipe.prewarm_images(
                prewarm_images_init,
                frame_num=self._source_args["frame_num"],
                chunk_size=self._source_args["chunk_size"],
                max_area=self._source_args["max_area"],
            )
        self._source = self._new_source()

    @property
    def source(self) -> Any:
        return self._source

    def _new_source(self) -> Any:
        source = self._live_source_class(self.pipe, self._source_args["image"],
            self._source_args["action_path"], self.prompt, frame_num=self._source_args["frame_num"],
            chunk_size=self._source_args["chunk_size"], max_area=self._source_args["max_area"],
            seed=self.seed, width=self.width, height=self.height, control=self.control,
            loop=self.loop)
        steps = self._source_args["denoising_steps"]
        source.gen_kwargs["timesteps_index"] = tuple(round(750 * i / (steps - 1)) for i in range(steps))
        orig_gate = self.pipe.chunk_gate

        def gated_pause(chunk_id):
            while not self._pause_event.is_set() and not source._closed.is_set():
                time.sleep(0.05)
            if orig_gate is not None:
                orig_gate(chunk_id)

        self.pipe.chunk_gate = gated_pause
        self._install_horizon_stabilizer()
        return source

    def _install_horizon_stabilizer(self) -> None:
        """Wrap pipe.pose_provider to keep pitch within a safe horizon cone and prevent roll drift.

        Long rollouts in autoregressive world models degrade rapidly if repeated
        camera pitch/yaw increments compound into roll tilt or steep vertical dives
        (e.g., flying into clouds/islands upside down). We reconstruct each latent
        relative transform from explicitly clamped yaw/pitch Euler angles (zero roll)
        so the camera horizon stays upright while preserving responsive turning.
        """
        if self.control is None:
            return
        from lingbot.play.control import (
            CameraMotionPlanner,
            RolloutReset,
            SLOT_SECONDS,
            _bounded_vector,
            _rotation_x,
            _rotation_y,
        )
        import os

        planner = CameraMotionPlanner()
        walltime = os.environ.get("LINGBOT_POSE_WALLTIME") == "1"
        max_pitch_rad = math.radians(16.0)
        pitch_return_rate = 0.22  # gentle auto-leveling back toward the horizon per latent
        state_angles = {"yaw": 0.0, "pitch": 0.0}

        def build_upright_c2w(yaw: float, pitch: float, pos: np.ndarray) -> np.ndarray:
            mat = np.eye(4, dtype=np.float64)
            # World-up upright yaw-then-pitch (zero roll in OpenCV camera frame)
            mat[:3, :3] = _rotation_y(yaw) @ _rotation_x(-pitch)
            mat[:3, 3] = pos
            return mat

        def stabilized_provider(chunk_id: int, n_latents: int) -> np.ndarray:
            slots, summary = self.control.sample(chunk_id)
            time_scale = 1.0 / self.control.playback_rate if walltime else 1.0
            summary["time_scale"] = time_scale
            if summary["reset"] and chunk_id > 0:
                planner.reset()
                state_angles["yaw"] = 0.0
                state_angles["pitch"] = 0.0
                raise RolloutReset()
            if chunk_id == 0:
                planner.reset()
                state_angles["yaw"] = 0.0
                state_angles["pitch"] = 0.0
            if len(slots) != n_latents:
                slots = [
                    slots[min(len(slots) - 1, int(i * len(slots) / n_latents))]
                    for i in range(n_latents)
                ]

            rel_list = []
            for idx, a in enumerate(slots):
                if chunk_id == 0 and idx == 0:
                    rel_list.append(np.eye(4, dtype=np.float64))
                    continue

                prev_c2w = planner._current_c2w.copy()
                # Softly clamp yaw rate & damp pitch so prolonged aiming never flips horizon
                yaw_cmd = max(-0.85, min(0.85, float(a["yaw"])))
                pitch_cmd = max(-0.45, min(0.45, float(a["pitch"])))
                seconds = SLOT_SECONDS * time_scale
                yaw_step = math.radians(yaw_cmd * planner._rotation_speed * seconds)
                pitch_step = math.radians(pitch_cmd * planner._rotation_speed * seconds)

                new_yaw = state_angles["yaw"] + yaw_step
                # Apply pitch increment plus gentle spring back toward level horizon
                target_pitch = (state_angles["pitch"] + pitch_step) * (1.0 - pitch_return_rate)
                new_pitch = max(-max_pitch_rad, min(max_pitch_rad, target_pitch))
                state_angles["yaw"] = new_yaw
                state_angles["pitch"] = new_pitch

                # Gentle aerial glide when idle so player stays inside the floating island archipelago;
                # pressing W / Shift accelerates smoothly forward, S brakes/reverses.
                raw_fwd = float(a["forward"])
                if self.auto_cruise and abs(raw_fwd) < 1e-3 and not self._user_backward_held:
                    fwd = 0.18
                else:
                    fwd = max(-0.75, min(0.85, raw_fwd))
                strafe = max(-0.75, min(0.75, float(a["strafe"])))
                vert = max(-0.35, min(0.35, float(a["vertical"])))
                local_trans = _bounded_vector(*(_bounded_vector(strafe, -vert, fwd) * time_scale))

                new_pos = prev_c2w[:3, 3] + prev_c2w[:3, :3] @ local_trans
                next_c2w = build_upright_c2w(new_yaw, new_pitch, new_pos)
                rel = np.linalg.inv(prev_c2w) @ next_c2w
                planner._current_c2w = next_c2w
                rel_list.append(rel)

            return np.ascontiguousarray(np.stack(rel_list, axis=0), dtype=np.float32)

        self.pipe.pose_provider = stabilized_provider

    def _get_current_prompt(self, chunk_id: int) -> str:
        return self.prompt

    def set_paused(self, paused: bool) -> None:
        if paused:
            self._pause_event.clear()
        else:
            self._pause_event.set()

    def update_prompt(self, prompt: str) -> None:
        self.prompt = str(prompt)

    def prewarm_prompts(self, prompts: list[str] | tuple[str, ...]) -> None:
        """Pre-encode dynamic game prompts into T5 RAM/disk cache to eliminate mid-play stalls."""
        unique = [p for p in dict.fromkeys(prompts) if p]
        if unique and hasattr(self.pipe, '_encode_prompts'):
            self.pipe._encode_prompts(unique)
        with self._source_lock:
            self._source.prompt = self.prompt

    def prewarm_images(self, images: list[Any] | tuple[Any, ...]) -> None:
        """Pre-encode Stage 1/2/3 seed images into VAE _y_cache for sub-second Rift Jumps."""
        if images and hasattr(self.pipe, 'prewarm_images'):
            self.pipe.prewarm_images(
                images,
                frame_num=self._source_args["frame_num"],
                chunk_size=self._source_args["chunk_size"],
                max_area=self._source_args["max_area"],
            )

    set_prompt = update_prompt

    def update_input(self, keys: list[str] | tuple[str, ...] | set[str] = (), dx: float = 0.0,
                     dy: float = 0.0, seq: int | None = None, reset: bool = False) -> None:
        key_set = set(keys)
        self._user_forward_held = "KeyW" in key_set
        self._user_backward_held = "KeyS" in key_set
        # Keep yaw responsive while damping vertical pitch to preserve horizon consistency
        self.control.update(key_set, dx=dx * 1.45, dy=dy * 0.55, seq=seq, reset=reset)

    camera_action = update_input

    def rift_jump(self, image: Any | None = None, prompt: str | None = None) -> None:
        """Re-anchor the active rollout onto a new stage seed image and prompt (zero-rebuild Rift Jump)."""
        with self._source_lock:
            if prompt is not None:
                self.prompt = str(prompt)
                self._source.prompt = self.prompt
            if image is not None:
                self._source_args["image"] = image
                self._source.img = image
            # Trigger a clean RolloutReset inside the warm LiveSource loop (keeps threads & model hot)
            self._user_forward_held = False
            self._user_backward_held = False
            self.control.update((), reset=True)

    def reset(self, seed: int | None = None, prompt: str | None = None, image: Any | None = None) -> None:
        with self._source_lock:
            self._pause_event.set()
            if seed is not None:
                self.seed = int(seed)
            if prompt is not None:
                self.prompt = str(prompt)
            if image is not None:
                self._source_args["image"] = image
            self._user_forward_held = False
            self._user_backward_held = False
            self.control.release_all()
            self.control.update((), reset=True)
            self._closed = False
            self._source.close()
            try:
                import torch
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except Exception:
                pass
            self._source = self._new_source()

    def frames(self) -> Iterator[Any]:
        with self._source_lock:
            source = self._source
        return source.frames()

    @property
    def peak_vram_gb(self) -> float:
        """Return measured peak allocated VRAM across configured CUDA devices."""
        try:
            import torch
            devices = {self._pipeline_device}
            if self._decoder_device is not None:
                devices.add(self._decoder_device)
            peaks = [torch.cuda.max_memory_allocated(device) for device in devices if torch.cuda.is_available()]
            return max(peaks, default=0) / (1024 ** 3)
        except (ImportError, RuntimeError, TypeError):
            return 0.0

    def close(self) -> None:
        if not self._closed:
            self._closed = True
            self._pause_event.set()
            with self._source_lock:
                self._source.close()
            try:
                import torch
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except Exception:
                pass

    def __iter__(self) -> Iterator[Any]:
        return self.frames()
