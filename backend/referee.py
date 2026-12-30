"""Non-blocking visual objective and hazard scoring for live frames."""
from __future__ import annotations

import asyncio
import os
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import numpy as np


class AsyncVisualReferee:
    """Score decoded frames in a worker without stalling neural generation.

    SigLIP2 is optional.  The default CV path uses bounded saturation,
    brightness, and horizontal edge energy, which is deterministic and safe for
    the mock server and CPU-only tests.
    """

    def __init__(
        self,
        model_dir: str = os.environ.get("SIGLIP2_MODEL_DIR", ""),
        use_model: bool = True,
        workers: int = 1,
    ) -> None:
        self.model_dir = model_dir
        self._model = None
        self._executor = ThreadPoolExecutor(max_workers=max(1, int(workers)))
        if use_model and os.path.isdir(model_dir):
            self._load_model()

    def _load_model(self) -> None:
        """Load the optional local model and retain the CV fallback on failure."""

        try:
            from transformers import pipeline

            self._model = pipeline(
                "zero-shot-image-classification",
                model=self.model_dir,
                device=-1,
            )
        except Exception:
            self._model = None

    @staticmethod
    def _array(frame: Any) -> np.ndarray:
        """Convert PIL, NumPy, and array-like frames to RGB float input."""

        value = frame.convert("RGB") if hasattr(frame, "convert") else frame
        array = np.asarray(value)
        if array.ndim != 3 or array.shape[2] < 3:
            raise ValueError("referee expects an RGB image with shape (H, W, 3)")
        return array[..., :3]

    def _score(self, frame: Any, objective: str) -> dict[str, Any]:
        """Compute one objective/hazard score synchronously in the worker."""

        if self._model is not None:
            try:
                output = self._model(
                    frame,
                    candidate_labels=[objective, "hazard", "neutral"],
                )
                values = {item["label"]: float(item["score"]) for item in output}
                return {
                    "objective": max(0.0, min(1.0, values.get(objective, 0.0))),
                    "hazard": max(0.0, min(1.0, values.get("hazard", 0.0))),
                    "backend": "siglip2",
                }
            except Exception:
                pass

        image = self._array(frame).astype(np.float32) / 255.0
        saturation = float((image.max(axis=2) - image.min(axis=2)).mean())
        brightness = float(image.mean())
        horizontal_edges = float(np.abs(np.diff(image, axis=1)).mean())
        vertical_edges = float(np.abs(np.diff(image, axis=0)).mean())
        hazard = min(1.0, (horizontal_edges + vertical_edges) * 4.0)
        objective_score = min(1.0, 0.35 * saturation + 0.65 * brightness)
        return {
            "objective": objective_score,
            "hazard": hazard,
            "backend": "cv",
            "objective_name": objective,
        }

    async def score(self, frame: Any, objective: str = "rift") -> dict[str, Any]:
        """Schedule scoring and return the result asynchronously."""

        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self._executor, self._score, frame, objective)

    async def close(self) -> None:
        """Release worker resources without waiting for a long model call."""

        self._executor.shutdown(wait=False, cancel_futures=True)

    async def __aenter__(self) -> "AsyncVisualReferee":
        return self

    async def __aexit__(self, *_args: Any) -> None:
        await self.close()
