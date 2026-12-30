"""Closed-loop gameplay state for the three-stage Aether Rift experience.

The state object is deliberately independent from FastAPI and the renderer.  It
accepts spell events and visual-referee feedback, then exposes a serializable
snapshot for the browser HUD and for deterministic unit tests.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Mapping


class GameStatus(str, Enum):
    """Terminal and active states of a run."""

    PLAYING = "playing"
    WON = "won"
    LOST = "lost"


@dataclass(frozen=True)
class SpellSpec:
    """Gameplay cost and cooldown contract for one spell."""

    objective: str
    mana_cost: float
    cooldown: float
    score_value: int


@dataclass(frozen=True)
class StageSpec:
    """Readable objective metadata shown by the HUD."""

    name: str
    description: str
    spell: str


SPELLS: dict[str, SpellSpec] = {
    "frost": SpellSpec("freeze_hazard", 20.0, 1.25, 100),
    "storm": SpellSpec("bridge_rift", 25.0, 1.50, 125),
    "solar": SpellSpec("ignite_monolith", 30.0, 1.75, 150),
    "bolt": SpellSpec("damage", 5.0, 0.20, 20),
}

STAGE_OBJECTIVES: tuple[StageSpec, ...] = (
    StageSpec("Frozen Runoff", "Destroy 3 Molten Cores — Aim & Left-Click or [1] Frost (2x).", "frost"),
    StageSpec("Storm Bridge", "Destroy 3 Storm Pylons — Aim & [2] Storm (2x), dodge orbs (A/D).", "storm"),
    StageSpec("Solar Monolith", "Shatter the Boss Monolith — [3] Solar (2x) & dodge plasma orbs.", "solar"),
)
OBJECTIVES: tuple[str, ...] = tuple(stage.spell for stage in STAGE_OBJECTIVES)


@dataclass
class GameState:
    """Mutable run state with deterministic resource and scoring rules."""

    hp: float = 100.0
    mana: float = 100.0
    stage: int = 1
    status: GameStatus = GameStatus.PLAYING
    seed: int = 42
    hazard_damage: float = 10.0
    stability_timer: float = 180.0
    objective_progress: list[bool] = field(default_factory=lambda: [False, False, False])
    casts: int = 0
    score: int = 0
    combo: int = 0
    best_combo: int = 0
    cooldowns: dict[str, float] = field(default_factory=dict)
    hazard_exposure: float = 0.0
    referee_backend: str = "none"
    referee_objective: float = 0.0
    referee_hazard: float = 0.0

    @property
    def alive(self) -> bool:
        """Return whether input and simulation updates are still accepted."""

        return self.status is GameStatus.PLAYING and self.hp > 0.0

    @property
    def current_stage(self) -> StageSpec:
        """Return metadata for the active stage, clamped for terminal states."""

        index = min(max(self.stage - 1, 0), len(STAGE_OBJECTIVES) - 1)
        return STAGE_OBJECTIVES[index]

    @property
    def objective_description(self) -> str:
        """Human-readable active objective for the HUD."""

        return self.current_stage.description

    def snapshot(self) -> dict[str, Any]:
        """Return JSON-compatible state without exposing mutable internals."""

        return {
            "hp": round(self.hp, 3),
            "mana": round(self.mana, 3),
            "stage": self.stage,
            "status": self.status.value,
            "seed": self.seed,
            "hazard_damage": self.hazard_damage,
            "stability_timer": round(self.stability_timer, 3),
            "objective_progress": list(self.objective_progress),
            "objective": self.objective_description,
            "objective_name": self.current_stage.name,
            "casts": self.casts,
            "score": self.score,
            "combo": self.combo,
            "best_combo": self.best_combo,
            "cooldowns": {name: round(value, 3) for name, value in self.cooldowns.items()},
            "referee": {
                "backend": self.referee_backend,
                "objective": round(self.referee_objective, 4),
                "hazard": round(self.referee_hazard, 4),
            },
        }

    def _finish_stage(self, spell: str) -> None:
        """Advance the objective sequence after a successful elemental cast."""

        index = self.stage - 1
        if 0 <= index < len(self.objective_progress):
            self.objective_progress[index] = True
        self.combo += 1
        self.best_combo = max(self.best_combo, self.combo)
        self.score += SPELLS[spell].score_value * max(1, self.combo)
        if self.stage == len(STAGE_OBJECTIVES):
            self.status = GameStatus.WON
        else:
            self.stage += 1

    def cast_spell(self, spell: str, *, advance_stage: bool = True) -> bool:
        """Attempt a spell cast, enforcing mana and per-spell cooldowns."""

        spec = SPELLS.get(str(spell))
        if not self.alive or spec is None:
            return False
        if self.cooldowns.get(spell, 0.0) > 1e-9 or self.mana < spec.mana_cost:
            return False
        self.mana -= spec.mana_cost
        self.casts += 1
        self.cooldowns[spell] = spec.cooldown
        if not advance_stage:
            return True
        if spell in {stage.spell for stage in STAGE_OBJECTIVES}:
            expected_spell = self.current_stage.spell
            if spell == expected_spell:
                self._finish_stage(spell)
            else:
                self.combo = 0
                self.score += spec.score_value
        else:
            self.combo += 1
            self.best_combo = max(self.best_combo, self.combo)
            self.score += spec.score_value
        return True

    def record_target_hit(
        self,
        spell: str = "bolt",
        *,  
        destroyed: bool = False,
        stage_cleared: bool = False,
    ) -> bool:
        """Score an actual 3D projectile hit and advance stage when all stage targets fall."""
        if not self.alive:
            return False
        spec = SPELLS.get(str(spell), SPELLS["bolt"])
        self.combo += 1
        self.best_combo = max(self.best_combo, self.combo)
        bonus = 2 if destroyed else 1
        self.score += spec.score_value * bonus
        if stage_cleared:
            index = self.stage - 1
            if 0 <= index < len(self.objective_progress):
                self.objective_progress[index] = True
            if self.stage >= len(STAGE_OBJECTIVES):
                self.status = GameStatus.WON
            else:
                self.stage += 1
                self.stability_timer = min(210.0, self.stability_timer + 30.0)
            return True
        return False

    def apply_hazard(self, damage: float | None = None) -> None:
        """Apply an immediate hazard hit and transition to LOST at zero HP."""

        if not self.alive:
            return
        amount = self.hazard_damage if damage is None else max(0.0, float(damage))
        self.hp = max(0.0, self.hp - amount)
        self.combo = 0
        if self.hp <= 0.0:
            self.status = GameStatus.LOST

    def apply_referee_feedback(self, scores: Mapping[str, Any], dt: float) -> None:
        """Use asynchronous visual scores as a bounded hazard exposure signal.

        The CV referee is intentionally conservative.  Hazard damage starts only
        after sustained high hazard confidence and is capped per second, keeping
        transient edge detections from deciding a run by themselves.
        """

        if not self.alive:
            return
        self.referee_backend = str(scores.get("backend", self.referee_backend))
        self.referee_objective = max(0.0, min(1.0, float(scores.get("objective", 0.0))))
        self.referee_hazard = max(0.0, min(1.0, float(scores.get("hazard", 0.0))))
        seconds = max(0.0, min(float(dt), 1.0))
        if self.referee_hazard >= 0.82:
            self.hazard_exposure = min(1.0, self.hazard_exposure + seconds * 1.5)
        else:
            self.hazard_exposure = max(0.0, self.hazard_exposure - seconds * 0.8)
        if self.hazard_exposure >= 0.75:
            damage_rate = self.hazard_damage * 0.18 * self.referee_hazard
            self.hp = max(0.0, self.hp - damage_rate * seconds)
            if self.hp <= 0.0:
                self.status = GameStatus.LOST

    def tick(self, seconds: float) -> None:
        """Advance timers, regenerate mana, and cool down spells."""

        if not self.alive:
            return
        elapsed = max(0.0, float(seconds))
        self.stability_timer = max(0.0, self.stability_timer - elapsed)
        self.mana = min(100.0, self.mana + elapsed * 5.0)
        self.cooldowns = {
            name: max(0.0, remaining - elapsed)
            for name, remaining in self.cooldowns.items()
        }
        if self.stability_timer <= 0.0:
            self.status = GameStatus.LOST

    def reset(self, seed: int | None = None) -> None:
        """Reset all run, score, cooldown, and referee state."""

        self.hp = 100.0
        self.mana = 100.0
        self.stage = 1
        self.status = GameStatus.PLAYING
        self.stability_timer = 180.0
        self.objective_progress = [False] * len(STAGE_OBJECTIVES)
        self.casts = 0
        self.score = 0
        self.combo = 0
        self.best_combo = 0
        self.cooldowns.clear()
        self.hazard_exposure = 0.0
        self.referee_backend = "none"
        self.referee_objective = 0.0
        self.referee_hazard = 0.0
        if seed is not None:
            self.seed = int(seed)
