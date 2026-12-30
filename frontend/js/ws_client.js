import { FrameRingBuffer, FramePacer } from './ring_buffer.js';
import { HomographyRenderer } from './homography_shader.js';
import { createForeground } from './foreground_3d.js';
import { hud } from './hud.js';
import { audio } from './audio.js';

const app = document.querySelector('#app');
const neuralCanvas = document.querySelector('#neural-canvas');
const ring = new FrameRingBuffer(24);
let renderer = null;
let debugWarp = false;
let isPaused = false;
let websocket = null;
let foreground = null;
const heldKeys = new Set();
let inputSequence = 0;

try {
  renderer = new HomographyRenderer(neuralCanvas);
  renderer.setCameraIntrinsics(832, 832, 416, 240);
} catch (error) {
  hud.update({ status: error.message });
}

let activeSpellType = 0;       // 0=none, 1=frost, 2=storm, 3=solar
let spellIntensity = 0.0;      // Decays smoothly by real dt (works identically at 60/120/144 Hz)
let lowHealthIntensity = 0.0;
let lastChunkId = -1;
let lastGameStatus = 'playing';

const SPELL_CALLOUTS = {
  1: ['❄ FROST BEAM CAST', 'World Prompt Injected → Freezing Ancient Ruins into Ice'],
  2: ['⚡ STORM SURGE CAST', 'World Prompt Injected → Summoning Lightning Tempest'],
  3: ['☀ SOLAR FLARE CAST', 'World Prompt Injected → Igniting Golden Solar God-Rays'],
};

const pacer = new FramePacer((frame, ctx) => {
  spellIntensity = Math.max(0.0, spellIntensity - ctx.dt * 0.88);
  renderer?.decayDelta?.(ctx.dt, 0.38);
  renderer?.render(frame, {
    debug: debugWarp,
    blendAlpha: ctx.blendAlpha,
    spellType: activeSpellType,
    spellIntensity,
    timeSec: ctx.timeSec,
    chroma: lowHealthIntensity > 0.05 ? 0.016 : 0.002,
    lowHealth: lowHealthIntensity,
    vignette: 0.14 + lowHealthIntensity * 0.42,
  });
  hud.update({ buffer_depth: ring.depth, playback_tick: true, playback_fps: ctx.pacer.fps });
}, { initialNeuralFps: 8.5, targetBufferDepth: 5 }).start(ring);

function send(message) {
  if (websocket?.readyState === WebSocket.OPEN) websocket.send(JSON.stringify(message));
}

function updateStrafe() {
  const dir = (heldKeys.has('KeyD') ? 1 : 0) - (heldKeys.has('KeyA') ? 1 : 0);
  foreground?.setStrafe?.(dir);
}

function setPaused(nextState) {
  isPaused = typeof nextState === 'boolean' ? nextState : !isPaused;
  if (isPaused) {
    heldKeys.clear();
    document.exitPointerLock?.();
  }
  pacer.setPaused(isPaused);
  foreground?.setPaused?.(isPaused);
  audio.setPaused(isPaused);
  hud.setPaused(isPaused);
  hud.update({ status: isPaused ? 'paused' : (audio.muted ? 'muted' : 'online') });
  send({ type: 'pause', paused: isPaused });
}

function sendInput(dx = 0, dy = 0) {
  if (isPaused) return;
  updateStrafe();
  send({ type: 'input', keys: [...heldKeys], dx, dy, seq: inputSequence += 1 });
  renderer?.setMouseDelta(dx, dy);
  foreground?.setLookDelta?.(dx, dy);
}

window.addEventListener('keydown', (event) => {
  audio.enable();
  heldKeys.add(event.code);
  hud.updateInputOverlay();
  if (event.code === 'F3') {
    debugWarp = !debugWarp;
    app.classList.toggle('debug', debugWarp);
  }
  if ((event.code === 'KeyP' || event.code === 'KeyH') && !event.repeat) { setPaused(); return; }
  if (isPaused) return;
  if (event.code === 'KeyR') {
    setPaused(false);
    pacer.reset();
    renderer?.resetDelta?.();
    foreground?.reset?.();
    send({ type: 'reset' });
  }
  if (event.code === 'KeyM' && !event.repeat) {
    audio.enable();
    audio.toggle();
    hud.update({ status: audio.muted ? 'muted' : 'online' });
  }
  if (['Digit1', 'Digit2', 'Digit3'].includes(event.code) && !event.repeat) {
    audio.enable();
    const spellIdx = Number(event.code.at(-1));
    const spell = ['frost', 'storm', 'solar'][spellIdx - 1];
    activeSpellType = spellIdx;
    spellIntensity = 1.0;
    foreground?.cast(spellIdx);
    audio.spell(spellIdx);
    const callout = SPELL_CALLOUTS[spellIdx];
    if (callout) hud.showCallout(callout[0], callout[1], 1900);
    send({ type: 'spell', spell, combat_mode: true });
  }
  sendInput();
});

window.addEventListener('keyup', (event) => {
  heldKeys.delete(event.code);
  hud.updateInputOverlay();
  sendInput();
});

window.addEventListener('mousemove', (event) => {
  if (document.pointerLockElement === app || event.buttons) sendInput(event.movementX, event.movementY);
});

app.addEventListener('mousedown', (event) => {
  if (isPaused || event.target.closest('button, .pause-modal, .result-modal')) return;
  audio.enable();
  if (event.button === 0) {
    foreground?.cast(0);
    audio.spell(0);
    send({ type: 'spell', spell: 'bolt', combat_mode: true });
  }
});

app.addEventListener('click', (event) => {
  if (isPaused || event.target.closest('button, .pause-modal, .result-modal')) return;
  app.requestPointerLock?.();
});

foreground = await createForeground(app, {
  onStageSpawn: ({ stage, title, hint }) => {
    audio.setStage(stage);
    hud.showCallout(title, hint, 3600);
  },
  onTargetHit: ({ spell, destroyed, stageCleared }) => {
    hud.flashHit();
    if (destroyed) audio.destroy();
    else audio.hit();
    send({ type: 'target_hit', spell, destroyed, stage_cleared: stageCleared });
  },
  onPlayerHit: (damage) => {
    hud.flashDamage();
    audio.warning();
    send({ type: 'player_hit', damage });
  },
});

hud.onReset = () => {
  setPaused(false);
  pacer.reset();
  foreground?.reset?.();
  send({ type: 'reset' });
};
hud.onTogglePause = (val) => setPaused(val);

websocket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/game`);
websocket.binaryType = 'blob';
websocket.onopen = () => {
  hud.update({ status: 'loading' });
  send({ type: 'init' });
};
websocket.onclose = () => hud.update({ status: 'offline' });
websocket.onerror = () => hud.update({ status: 'connection error' });
websocket.onmessage = async (event) => {
  if (typeof event.data === 'string') {
    const telemetry = JSON.parse(event.data);
    hud.update({ ...telemetry, buffer_depth: ring.depth });
    if (typeof telemetry.engine_fps === 'number' && telemetry.engine_fps > 2.5) {
      pacer.setTargetNeuralFps(telemetry.engine_fps);
    }
    if (telemetry.game_state && typeof telemetry.game_state.hp === 'number') {
      lowHealthIntensity = Math.max(0.0, (50.0 - telemetry.game_state.hp) / 50.0);
      if (typeof telemetry.game_state.stage === 'number') {
        audio.setStage(telemetry.game_state.stage);
      }
      const st = telemetry.game_state.status;
      if (st && st !== lastGameStatus) {
        lastGameStatus = st;
        if (st === 'won') audio.victory();
        else if (st === 'lost') audio.defeat();
      }
    }
    if (telemetry.type === 'rift_jump') {
      activeSpellType = telemetry.stage === 2 ? 2 : 3;
      spellIntensity = 1.0;
      renderer?.resetDelta?.();
      audio.stageClear();
      hud.showCallout(
        telemetry.stage === 2 ? '⚡ RIFT JUMP → TEMPEST ARCHIPELAGO' : '☀ RIFT JUMP → SOLAR CITADEL',
        'World Model Re-Anchored to New Stage Seed · Zero Drift',
        2600,
      );
      return;
    }
    if (typeof telemetry.chunk_id === 'number' && telemetry.chunk_id !== lastChunkId) {
      lastChunkId = telemetry.chunk_id;
      // Gentle partial handoff instead of an abrupt snap back to 0°
      renderer?.decayDelta?.(0.25, 0.38);
    }
    if (telemetry.type === 'telemetry' && telemetry.camera) {
      renderer?.setRotationDelta(telemetry.camera.yaw ?? 0, telemetry.camera.pitch ?? 0);
    }
    return;
  }
  const image = await createImageBitmap(event.data);
  ring.push(image);
  hud.setLoading(false);
  if (!audio.muted && !isPaused) hud.update({ status: 'online' });
};
