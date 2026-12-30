/** Arcane-tech performance, objective, referee, spell, and live keycap HUD. */
export class GameHUD {
  constructor(root = document.querySelector('#app')) {
    this.root = root;
    this.keys = new Set();
    this.mouseDown = false;
    this.frames = 0;
    this.lastFrameReport = performance.now();
    this.playbackFps = 0;
    this.onReset = null;
    this.onTogglePause = null;
    this.flashTimers = new Map();
    this.element = document.createElement('section');
    this.element.id = 'game-hud';
    this.element.innerHTML = `
      <div class="loading-banner" data-k="loading">Waiting for first neural frame…</div>
      <div class="damage-flash" data-k="damage-flash"></div>
      <div class="hitmarker" data-k="hitmarker">✕</div>
      <div class="stage-callout" data-k="callout" hidden><strong data-k="callout-title"></strong><span data-k="callout-hint"></span></div>
      <header class="hud-panel perf-panel">
        <div class="brand"><span class="brand-mark">✦</span><strong>AETHER RIFT</strong><span class="status-dot" data-k="status">CONNECTING</span><button class="pause-btn" data-action="pause">[P] PAUSE &amp; KEYS</button></div>
        <div class="telemetry-grid">
          <span>PLAYBACK <b data-k="playback">0 FPS</b></span><span>ENGINE <b data-k="engine">0 FPS</b></span>
          <span>CHUNK <b data-k="latency">0 ms</b></span><span>BUFFER <b data-k="buffer">0</b></span><span>VRAM <b data-k="vram">0 GB</b></span>
        </div>
        <div class="prompt-strip"><b>WORLD PROMPT</b><span data-k="world-prompt">Initializing LingBot-World 2.0...</span></div>
      </header>
      <aside class="hud-panel objective-panel">
        <div class="eyebrow">RIFT <b data-k="stage">1 / 3</b></div><h2 data-k="objective-name">FROZEN RUNOFF</h2>
        <p data-k="objective">Destroy 3 Molten Cores — Aim &amp; Left-Click or [1] Frost (2x).</p>
        <div class="bar-row"><span>INTEGRITY</span><strong data-k="hp-label">100</strong></div><div class="meter hp-meter"><i data-k="hp-bar"></i></div>
        <div class="bar-row"><span>MANA</span><strong data-k="mana-label">100</strong></div><div class="meter mana-meter"><i data-k="mana-bar"></i></div>
        <div class="bar-row"><span>STABILITY</span><strong data-k="stability-label">180s</strong></div><div class="meter stability-meter"><i data-k="stability-bar"></i></div>
        <div class="referee-title">VISUAL REFEREE <span data-k="referee-backend">CV</span></div>
        <div class="gauge-row"><span>OBJECTIVE</span><i class="gauge"><b data-k="referee-objective"></b></i></div>
        <div class="gauge-row"><span>HAZARD</span><i class="gauge hazard-gauge"><b data-k="referee-hazard"></b></i></div>
      </aside>
      <aside class="hud-panel keycap-overlay" aria-label="Live Input Visualizer">
        <div class="kc-title">LIVE INPUT <span class="kc-last" data-k="last-action">READY</span></div>
        <div class="kc-layout">
          <div class="kc-cluster">
            <div class="kc-row"><span class="kc" data-code="KeyQ">Q</span><span class="kc" data-code="KeyW">W</span><span class="kc" data-code="KeyE">E</span></div>
            <div class="kc-row"><span class="kc" data-code="KeyA">A</span><span class="kc" data-code="KeyS">S</span><span class="kc" data-code="KeyD">D</span></div>
            <div class="kc-row"><span class="kc wide" data-code="ShiftLeft">SHIFT</span><span class="kc mouse" data-code="Mouse0">LMB</span></div>
          </div>
          <div class="kc-cluster">
            <div class="kc-row"><span class="kc spell frost" data-code="Digit1">1</span><span class="kc spell storm" data-code="Digit2">2</span><span class="kc spell solar" data-code="Digit3">3</span></div>
            <div class="kc-row"><span class="kc util" data-code="F3">F3</span><span class="kc util" data-code="KeyP">P</span><span class="kc util" data-code="KeyR">R</span></div>
            <div class="kc-row"><span class="kc wide util" data-code="MouseMove">MOUSE LOOK</span></div>
          </div>
        </div>
      </aside>
      <footer class="hud-panel bottom-panel"><div class="spells">
        <span class="spell-badge frost" data-spell-badge="Digit1"><b>[1]</b> FROST <em data-k="cooldown-frost">READY</em></span>
        <span class="spell-badge storm" data-spell-badge="Digit2"><b>[2]</b> STORM <em data-k="cooldown-storm">READY</em></span>
        <span class="spell-badge solar" data-spell-badge="Digit3"><b>[3]</b> SOLAR <em data-k="cooldown-solar">READY</em></span>
      </div><div class="controls"><span>[P/H] PAUSE &amp; KEYS</span><span>[F3] WARP</span><span>[M] MUTE</span><span>[R] RESET</span><span data-k="input">INPUT —</span></div></footer>
      <div class="pause-modal" data-k="pause-modal" hidden><h3>✦ PAUSED · CONTROLS &amp; GUIDE</h3><p class="pause-sub">LingBot-World 2.0 inference &amp; stability timer are paused while this panel is open.</p><div class="key-grid"><div class="key-row"><span class="key-cap">W / S</span><span>Forward boost / Brake hover (gentle glide active)</span></div><div class="key-row"><span class="key-cap">A / D</span><span>Strafe left &amp; right to dodge plasma orbs</span></div><div class="key-row"><span class="key-cap">Q / E</span><span>Ascend / Descend camera altitude</span></div><div class="key-row"><span class="key-cap">SHIFT</span><span>Sprint boost + dynamic FOV zoom</span></div><div class="key-row"><span class="key-cap">MOUSE</span><span>60 Hz homography look &amp; reticle lock-on</span></div><div class="key-row"><span class="key-cap">L-CLICK</span><span>Primary Arcane Bolt (intercept orbs / hit cores)</span></div><div class="key-row"><span class="key-cap">1 / 2 / 3</span><span>Frost / Storm / Solar (2x stage dmg + LIVE world prompt!)</span></div><div class="key-row"><span class="key-cap">F3</span><span>Toggle WebGL2 Homography Warp debug field</span></div><div class="key-row"><span class="key-cap">P / H</span><span>Toggle Pause &amp; Controls Guide</span></div><div class="key-row"><span class="key-cap">M / R</span><span>Mute procedural audio / Reset world &amp; stages</span></div></div><div class="pause-actions"><button data-action="resume">RESUME GAME [P]</button><button data-action="reset-from-pause">RESET RIFT [R]</button></div></div>
      <div class="result-modal" data-k="modal" hidden><div class="modal-glyph">✦</div><strong data-k="result"></strong><p data-k="result-detail"></p><button data-action="reset">RESET RIFT</button></div>`;
    root.append(this.element);
    this.bindInputOverlay();
  }

  _normalizeCode(code) {
    if (code === 'ShiftRight') return 'ShiftLeft';
    if (code === 'KeyH') return 'KeyP';
    return code;
  }

  _flashCap(code, label = null, durationMs = 420) {
    const norm = this._normalizeCode(code);
    const el = this.element.querySelector(`.kc[data-code="${norm}"]`);
    if (el) {
      el.classList.add('flash');
      clearTimeout(this.flashTimers.get(norm));
      this.flashTimers.set(norm, setTimeout(() => el.classList.remove('flash'), durationMs));
    }
    if (label) {
      this.set('last-action', label);
      clearTimeout(this._lastActionTimer);
      this._lastActionTimer = setTimeout(() => this.set('last-action', 'ACTIVE'), 1300);
    }
  }

  _syncKeycaps() {
    this.element.querySelectorAll('.kc[data-code]').forEach((el) => {
      const code = el.dataset.code;
      let active = false;
      if (code === 'Mouse0') active = this.mouseDown;
      else if (code === 'ShiftLeft') active = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      else if (code === 'KeyP') active = this.keys.has('KeyP') || this.keys.has('KeyH');
      else if (code !== 'MouseMove') active = this.keys.has(code);
      el.classList.toggle('active', active);
    });
    ['Digit1', 'Digit2', 'Digit3'].forEach((d) => {
      const badge = this.element.querySelector(`[data-spell-badge="${d}"]`);
      if (badge) badge.classList.toggle('active', this.keys.has(d));
    });
  }

  bindInputOverlay() {
    const ACTION_LABELS = {
      KeyW: 'BOOST FORWARD', KeyS: 'BRAKE / REVERSE', KeyA: 'STRAFE LEFT', KeyD: 'STRAFE RIGHT',
      KeyQ: 'DESCEND', KeyE: 'ASCEND', ShiftLeft: 'SPRINT FOV', ShiftRight: 'SPRINT FOV',
      Digit1: 'CAST [1] FROST', Digit2: 'CAST [2] STORM', Digit3: 'CAST [3] SOLAR',
      F3: 'TOGGLE WARP DEBUG', KeyP: 'PAUSE / GUIDE', KeyH: 'PAUSE / GUIDE', KeyR: 'RESET RIFT', KeyM: 'TOGGLE MUTE',
    };
    window.addEventListener('keydown', (event) => {
      this.keys.add(event.code);
      const label = ACTION_LABELS[event.code];
      if (['Digit1', 'Digit2', 'Digit3', 'F3', 'KeyP', 'KeyH', 'KeyR', 'KeyM'].includes(event.code)) {
        this._flashCap(event.code, label, 900);
      } else if (label) {
        this.set('last-action', label);
      }
      this.updateInputOverlay();
    });
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code);
      this.updateInputOverlay();
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
      this.updateInputOverlay();
    });
    window.addEventListener('mousedown', (event) => {
      if (event.button === 0) {
        this.mouseDown = true;
        this._flashCap('Mouse0', 'FIRE BOLT', 260);
        this.updateInputOverlay();
      }
    });
    window.addEventListener('mouseup', () => {
      this.mouseDown = false;
      this.updateInputOverlay();
    });
    window.addEventListener('mousemove', (event) => {
      if (Math.abs(event.movementX) + Math.abs(event.movementY) > 4) {
        this._flashCap('MouseMove', null, 180);
      }
    });
    this.element.querySelector('[data-action="reset"]').addEventListener('click', () => this.onReset?.());
    this.element.querySelector('[data-action="pause"]')?.addEventListener('click', (e) => { e.stopPropagation(); this.onTogglePause?.(); });
    this.element.querySelector('[data-action="resume"]')?.addEventListener('click', (e) => { e.stopPropagation(); this.onTogglePause?.(false); });
    this.element.querySelector('[data-action="reset-from-pause"]')?.addEventListener('click', (e) => { e.stopPropagation(); this.onTogglePause?.(false); this.onReset?.(); });
  }

  updateInputOverlay() {
    this._syncKeycaps();
    this.set('input', `${[...this.keys].join(' ') || '—'}${this.mouseDown ? ' · PRIMARY' : ''}`);
  }
  set(key, value) { const node = this.element.querySelector(`[data-k="${key}"]`); if (node) node.textContent = value; }
  setBar(key, value) { const node = this.element.querySelector(`[data-k="${key}"]`); if (node) node.style.width = `${Math.max(0, Math.min(100, value))}%`; }

  updateCooldowns(cooldowns = {}) {
    ['frost', 'storm', 'solar'].forEach((spell) => {
      const remaining = Number(cooldowns[spell] || 0);
      this.set(`cooldown-${spell}`, remaining > 0 ? `${remaining.toFixed(1)}s` : 'READY');
    });
  }

  update(telemetry = {}) {
    if (!telemetry.playback_tick) this.frames += 1;
    const now = performance.now();
    if (now - this.lastFrameReport >= 500) {
      this.playbackFps = this.frames * 1000 / (now - this.lastFrameReport);
      this.frames = 0;
      this.lastFrameReport = now;
    }
    if (Number.isFinite(telemetry.playback_fps)) this.playbackFps = telemetry.playback_fps;
    this.set('playback', `${this.playbackFps.toFixed(0)} FPS`);
    if (telemetry.engine_fps !== undefined) this.set('engine', `${Number(telemetry.engine_fps).toFixed(1)} FPS`);
    if (telemetry.chunk_latency_ms !== undefined) this.set('latency', `${Number(telemetry.chunk_latency_ms).toFixed(0)} ms`);
    if (telemetry.buffer_depth !== undefined) this.set('buffer', `${telemetry.buffer_depth}`);
    if (telemetry.vram_gb !== undefined) this.set('vram', `${Number(telemetry.vram_gb).toFixed(1)} GB`);
    if (telemetry.status) this.set('status', String(telemetry.status).toUpperCase());
    if (telemetry.world_prompt) this.set('world-prompt', telemetry.world_prompt);
    const game = telemetry.game_state;
    if (!game) return;
    this.updateCooldowns(game.cooldowns);
    const hp = Number(game.hp ?? 100); const mana = Number(game.mana ?? 100); const stability = Number(game.stability_timer ?? 180);
    this.set('stage', `${game.stage ?? 1} / 3`); this.set('objective-name', String(game.objective_name ?? 'ACTIVE RIFT').toUpperCase());
    this.set('objective', game.objective ?? 'Objective active'); this.set('hp-label', `${Math.round(hp)}`); this.set('mana-label', `${Math.round(mana)}`); this.set('stability-label', `${Math.ceil(stability)}s`);
    this.setBar('hp-bar', hp); this.setBar('mana-bar', mana); this.setBar('stability-bar', stability / 180 * 100);
    const referee = telemetry.referee_scores || game.referee || {};
    this.set('referee-backend', String(referee.backend ?? 'CV').toUpperCase()); this.setBar('referee-objective', Number(referee.objective ?? 0) * 100); this.setBar('referee-hazard', Number(referee.hazard ?? 0) * 100);
    const modal = this.element.querySelector('[data-k="modal"]');
    if (game.status === 'won' || game.status === 'lost') { this.set('result', game.status === 'won' ? 'RIFT STABILIZED' : 'SKIFF LOST'); this.set('result-detail', `SCORE ${game.score ?? 0} · BEST COMBO ${game.best_combo ?? 0}`); if (modal) modal.hidden = false; } else if (modal) modal.hidden = true;
  }

  setLoading(loading) { const banner = this.element.querySelector('[data-k="loading"]'); if (banner) banner.hidden = !loading; }
  setPaused(paused) {
    const modal = this.element.querySelector('[data-k="pause-modal"]');
    if (modal) modal.hidden = !paused;
    const btn = this.element.querySelector('[data-action="pause"]');
    if (btn) btn.textContent = paused ? '[P] RESUME' : '[P] PAUSE & KEYS';
  }
  showCallout(title, hint, durationMs = 3400) {
    this.set('callout-title', title); this.set('callout-hint', hint);
    const box = this.element.querySelector('[data-k="callout"]');
    if (!box) return; box.hidden = false;
    clearTimeout(this._calloutTimer);
    this._calloutTimer = setTimeout(() => { box.hidden = true; }, durationMs);
  }
  flashHit() {
    const el = this.element.querySelector('[data-k="hitmarker"]');
    if (!el) return; el.classList.add('active');
    clearTimeout(this._hitTimer);
    this._hitTimer = setTimeout(() => el.classList.remove('active'), 130);
  }
  flashDamage() {
    const el = this.element.querySelector('[data-k="damage-flash"]');
    if (!el) return; el.classList.add('active');
    clearTimeout(this._dmgTimer);
    this._dmgTimer = setTimeout(() => el.classList.remove('active'), 260);
  }
}

export const hud = new GameHUD();
