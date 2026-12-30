"""Textbook SE(3) camera kinematics and LingBot pose helpers."""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np


def rodrigues(axis_angle: np.ndarray | list[float] | tuple[float, ...]) -> np.ndarray:
    """Return the SO(3) exponential map for a rotation vector in radians."""

    vector = np.asarray(axis_angle, dtype=float).reshape(3)
    angle = float(np.linalg.norm(vector))
    skew = np.array(
        [
            [0.0, -vector[2], vector[1]],
            [vector[2], 0.0, -vector[0]],
            [-vector[1], vector[0], 0.0],
        ]
    )
    if angle < 1e-10:
        return np.eye(3) + skew
    return (
        np.eye(3)
        + math.sin(angle) / angle * skew
        + (1.0 - math.cos(angle)) / angle**2 * (skew @ skew)
    )


def make_intrinsics(width: int, height: int, fov_y_deg: float = 70.0) -> np.ndarray:
    """Construct a centered pinhole matrix in pixel coordinates."""

    width = int(width)
    height = int(height)
    focal_y = (height / 2.0) / math.tan(math.radians(float(fov_y_deg)) / 2.0)
    focal_x = focal_y
    return np.array(
        [[focal_x, 0.0, width / 2.0], [0.0, focal_y, height / 2.0], [0.0, 0.0, 1.0]],
        dtype=float,
    )


def normalized_intrinsics(
    width: int, height: int, fov_y_deg: float = 70.0
) -> np.ndarray:
    """Return ``K`` normalized to the renderer's [0, 1] UV coordinate space."""

    matrix = make_intrinsics(width, height, fov_y_deg)
    scale = np.diag([1.0 / float(width), 1.0 / float(height), 1.0])
    return scale @ matrix


def rotational_homography(K: np.ndarray, rotation_delta: np.ndarray) -> np.ndarray:
    """Compute the rotational image homography ``H = K R_delta K^-1``."""

    intrinsics = np.asarray(K, dtype=float).reshape(3, 3)
    rotation = np.asarray(rotation_delta, dtype=float).reshape(3, 3)
    return intrinsics @ rotation @ np.linalg.inv(intrinsics)


@dataclass
class CameraSE3:
    """First-person camera with spring motion, jump arc, FOV zoom, and shake."""

    position: np.ndarray = field(default_factory=lambda: np.zeros(3))
    rotation: np.ndarray = field(default_factory=lambda: np.eye(3))
    velocity: np.ndarray = field(default_factory=lambda: np.zeros(3))
    target_velocity: np.ndarray = field(default_factory=lambda: np.zeros(3))
    fov_deg: float = 70.0
    base_fov_deg: float = 70.0
    sprint_fov_deg: float = 82.0
    spring: float = 18.0
    damping: float = 8.0
    jump_time: float = 0.0
    jump_duration: float = 0.8
    jump_height: float = 1.2
    damage_shake: float = 0.0
    _jump_offset: float = 0.0
    _jumping: bool = False
    _shake_phase: float = 0.0

    def __post_init__(self) -> None:
        """Normalize incoming arrays and validate the rigid transform shape."""

        self.position = np.asarray(self.position, dtype=float).reshape(3)
        self.rotation = np.asarray(self.rotation, dtype=float).reshape(3, 3)
        self.velocity = np.asarray(self.velocity, dtype=float).reshape(3)
        self.target_velocity = np.asarray(self.target_velocity, dtype=float).reshape(3)

    def step(
        self,
        dt: float,
        look_delta: tuple[float, float, float] = (0.0, 0.0, 0.0),
        sprint: bool = False,
        jump: bool = False,
        damage: float = 0.0,
    ) -> np.ndarray:
        """Advance kinematics and return the camera-to-world pose matrix."""

        elapsed = max(0.0, float(dt))
        if jump and not self._jumping:
            self.jump_time = 0.0
            self._jumping = True
        previous_arc = self._jump_offset
        self.velocity += (
            self.spring * (self.target_velocity - self.velocity) - self.damping * self.velocity
        ) * elapsed
        self.position += self.velocity * elapsed
        if self._jumping and self.jump_time < self.jump_duration:
            self.jump_time += elapsed
            phase = min(self.jump_time / self.jump_duration, 1.0)
            self._jump_offset = self.jump_height * 4.0 * phase * (1.0 - phase)
            if self.jump_time >= self.jump_duration:
                self._jumping = False
        else:
            self._jump_offset = 0.0
        self.position[1] += self._jump_offset - previous_arc

        self.rotation = self.rotation @ rodrigues(look_delta)
        self.damage_shake = max(self.damage_shake, float(damage))
        self._shake_phase += elapsed * 31.0
        if self.damage_shake > 0.0:
            amplitude = self.damage_shake * 0.025
            shake_vector = amplitude * np.array(
                [
                    math.sin(self._shake_phase),
                    math.cos(self._shake_phase * 1.37),
                    0.3 * math.sin(self._shake_phase * 0.73),
                ]
            )
            self.rotation = self.rotation @ rodrigues(shake_vector)
            self.damage_shake = max(0.0, self.damage_shake - elapsed * 3.0)

        target_fov = self.sprint_fov_deg if sprint else self.base_fov_deg
        self.fov_deg += (target_fov - self.fov_deg) * min(1.0, elapsed * 10.0)
        return self.pose_matrix()

    def pose_matrix(self) -> np.ndarray:
        """Return a homogeneous camera-to-world transform in SE(3)."""

        pose = np.eye(4)
        pose[:3, :3] = self.rotation
        pose[:3, 3] = self.position
        return pose

    def sample_chunk(
        self, n: int = 4, width: int = 832, height: int = 480
    ) -> tuple[np.ndarray, np.ndarray]:
        """Return repeated pose and pixel-intrinsics arrays for a chunk."""

        count = max(1, int(n))
        pose = self.pose_matrix().astype(np.float32)
        intrinsics = make_intrinsics(width, height, self.fov_deg).astype(np.float32)
        return np.repeat(pose[None, ...], count, axis=0), np.repeat(
            intrinsics[None, ...], count, axis=0
        )

    def lingbot_chunk(
        self, n: int = 4, width: int = 832, height: int = 480
    ) -> tuple[np.ndarray, np.ndarray]:
        """Alias matching the vendor pose/intrinsics chunk convention."""

        return self.sample_chunk(n, width, height)
