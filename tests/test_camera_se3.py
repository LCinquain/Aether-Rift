import numpy as np

from backend.camera_se3 import (
    CameraSE3,
    make_intrinsics,
    normalized_intrinsics,
    rodrigues,
    rotational_homography,
)


def test_rodrigues_and_homography():
    rotation = rodrigues([0, 0, np.pi / 2])
    assert np.allclose(rotation.T @ rotation, np.eye(3))
    assert np.allclose(rotation @ [1, 0, 0], [0, 1, 0], atol=1e-6)
    intrinsics = make_intrinsics(832, 480)
    assert np.allclose(rotational_homography(intrinsics, rotation), intrinsics @ rotation @ np.linalg.inv(intrinsics))


def test_normalized_intrinsics_are_uv_space():
    normalized = normalized_intrinsics(832, 480)
    assert np.allclose(normalized[0, 2], 0.5)
    assert np.allclose(normalized[1, 2], 0.5)
    assert 0.3 < normalized[0, 0] < 0.6
    assert 0.6 < normalized[1, 1] < 0.9


def test_camera_step_and_chunk_shapes():
    camera = CameraSE3()
    camera.target_velocity = np.array([1.0, 0.0, 0.0])
    camera.step(0.1, sprint=True, damage=1)
    assert camera.position[0] > 0
    assert camera.fov_deg > camera.base_fov_deg
    poses, intrinsics = camera.sample_chunk()
    assert poses.shape == (4, 4, 4)
    assert intrinsics.shape == (4, 3, 3)
    assert np.allclose(poses[:, 3, 3], 1)
    assert np.allclose(poses[:, :3, :3] @ np.transpose(poses[:, :3, :3], (0, 2, 1)), np.eye(3), atol=1e-5)


def test_jump_arc_and_se3_pose():
    camera = CameraSE3()
    camera.step(0.2, jump=True)
    first_height = camera.position[1]
    camera.step(0.2)
    assert camera.position[1] > first_height
    assert np.allclose(camera.pose_matrix()[3], [0, 0, 0, 1])
