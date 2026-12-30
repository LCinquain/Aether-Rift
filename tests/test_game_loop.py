import asyncio

import numpy as np

from backend.game_state import GameState, GameStatus, STAGE_OBJECTIVES
from backend.referee import AsyncVisualReferee


def test_win_reset_and_stage_metadata():
    game = GameState(seed=7)
    assert game.current_stage.name == "Frozen Runoff"
    assert game.cast_spell("frost")
    assert game.stage == 2
    assert game.cast_spell("storm")
    assert game.stage == 3
    assert game.cast_spell("solar")
    assert game.status == GameStatus.WON
    assert game.score > 0 and game.best_combo == 3
    game.reset(9)
    assert game.status == GameStatus.PLAYING
    assert game.stage == 1 and game.seed == 9
    assert game.score == 0 and not game.cooldowns


def test_spell_cooldowns_mana_and_combo():
    game = GameState(mana=50)
    assert game.cast_spell("bolt")
    assert not game.cast_spell("bolt")
    game.tick(0.25)
    assert game.cast_spell("bolt")
    game.tick(10)
    assert game.mana < 100
    assert game.cooldowns["bolt"] == 0


def test_hazard_timeout_and_referee_feedback_lose():
    game = GameState()
    game.apply_hazard(100)
    assert game.status == GameStatus.LOST
    game.reset()
    game.tick(180)
    assert game.status == GameStatus.LOST
    game.reset()
    for _ in range(8):
        game.apply_referee_feedback({"backend": "cv", "objective": 0.2, "hazard": 0.95}, 0.25)
    assert game.referee_backend == "cv"
    assert game.referee_hazard == 0.95
    assert game.hp < 100


def test_async_cv_referee():
    async def run():
        referee = AsyncVisualReferee(use_model=False)
        output = await referee.score(np.zeros((16, 16, 3), dtype=np.uint8), "freeze_hazard")
        await referee.close()
        assert output["backend"] == "cv"
        assert 0 <= output["objective"] <= 1
        assert 0 <= output["hazard"] <= 1

    asyncio.run(run())
