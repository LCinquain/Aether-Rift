import numpy as np

from backend.engine import MockWorldEngine


def test_mock_frames_shape_animation_and_timing_metadata():
    engine = MockWorldEngine(cadence=0, max_chunks=1, seed=7)
    frames = list(engine.frames())
    assert len(frames) == 16
    assert frames[0].rgb.shape == (480, 832, 3)
    assert frames[0].rgb.dtype == np.uint8
    assert not np.array_equal(frames[0].rgb, frames[1].rgb)
    assert frames[0].frame_id == 0 and frames[-1].frame_id == 15
    assert frames[0].t_ready >= frames[0].chunk_gen_start


def test_mock_input_prompt_reset_and_close():
    engine = MockWorldEngine(cadence=0, max_chunks=1)
    engine.update_prompt("storm")
    engine.update_input(["KeyW", "Space"], dx=3, dy=-2, seq=4)
    assert engine.prompt == "storm"
    assert engine._input["keys"] == ["KeyW", "Space"]
    assert engine._input["seq"] == 4
    engine.reset(seed=3)
    assert engine.seed == 3
    engine.close()
    assert list(engine.frames()) == []
