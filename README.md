<div align="center">

# ✦ AETHER RIFT

### Real-Time Hybrid Neural–Rasterized Aerial Combat Game Powered by LingBot-World 2.0 (1.3B)

[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![PyTorch](https://img.shields.io/badge/PyTorch-2.8%20CUDA%2012.8-EE4C2C?style=for-the-badge&logo=pytorch&logoColor=white)](https://pytorch.org/)
[![WebGL2](https://img.shields.io/badge/WebGL2-Custom%20GLSL-990000?style=for-the-badge&logo=webgl&logoColor=white)](https://www.khronos.org/webgl/)
[![Three.js](https://img.shields.io/badge/Three.js-60%2F120Hz%20Hybrid%203D-000000?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Hardware](https://img.shields.io/badge/NVIDIA-RTX%204090%20(sm__89)-76B900?style=for-the-badge&logo=nvidia&logoColor=white)](https://www.nvidia.com/)
[![Report](https://img.shields.io/badge/Technical%20Report-5--Page%20PDF-B31B1B?style=for-the-badge&logo=adobeacrobatreader&logoColor=white)](docs/report.pdf)
[![License](https://img.shields.io/badge/Code-MIT%20%7C%20Model%20CC%20BY--NC--SA%204.0-2563EB?style=for-the-badge)](#license--acknowledgments)

**CSC4140 Computer Graphics Final Project (AI Option) · The Chinese University of Hong Kong, Shenzhen**  
*Turning a 1.3B autoregressive diffusion world model into a responsive, 60/120 Hz closed-loop 3D interactive game on consumer RTX 4090 GPUs.*

[Technical Report (PDF)](docs/report.pdf) · [Full 1080p60 Demo Video (1.0× Unedited)](https://github.com/LCinquain/Aether-Rift/releases/tag/v1.0) · [Quick Start](#quick-start) · [Benchmarks](#measured-rtx-4090-benchmarks)

<br/>

<img src="docs/media/demo_preview.gif" width="90%" alt="Aether Rift real-time 3-stage gameplay preview on dual RTX 4090 GPUs"/>

<p><em>Unedited 1.0× real-time capture on dual RTX 4090 GPUs: Stage 1 Sunlit Sky Sanctuary → Stage 2 Tempest Archipelago → Stage 3 Solar Citadel Boss.</em></p>

</div>

---

## Key Numbers at a Glance

| Metric | Baseline (`1-GPU SDPA, cs=4`) | Final (`2-GPU SageTriton + Fused VAE, cs=2`) | Improvement |
|---|---:|---:|---:|
| **Median Chunk Latency (p50)** | `3133.3 ms` | **`1085.6 ms`** | **2.89× faster response** |
| **Native 4-Step Engine FPS** | `5.11 FPS` | **`7.55 FPS`** | **+47.8% throughput** |
| **Peak Per-GPU VRAM** | `13.83 GiB` | **`13.24 GiB`** | **0 OOM (24 GB budget)** |
| **Stage Rift Jump Re-Anchor** | `46.3 s` (cold VAE encode) | **`1.50 – 1.72 s`** (cached) | **~28× faster transitions** |
| **Client Display & Input Loop** | 60 / 120 Hz burst-freeze | **Smooth 60 / 120 Hz Cross-Fade + Homography** | **0.0000° roll drift** |

---

## Live Gameplay Gallery

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/media/stage1_combat.jpg" alt="Stage 1 Sunlit Sky Sanctuary"/>
      <br/><sub><b>Stage 1 · Sunlit Sky Sanctuary</b> — Armored Molten Sentinels, sculpted 3D gauntlet, 100 FPS HUD &amp; live keycap visualizer.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/media/stage2_storm.jpg" alt="Stage 2 Tempest Archipelago"/>
      <br/><sub><b>Stage 2 · Tempest Archipelago</b> — 1.5 s Rift Jump re-anchor into lightning storm skies &amp; twin-wing Tempest Drones (10.1 FPS burst).</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/media/stage3_boss.jpg" alt="Stage 3 Solar Sky Citadel Boss"/>
      <br/><sub><b>Stage 3 · Solar Sky Citadel Boss</b> — 6-pod Solar Ophanim Boss, interceptable plasma orbs &amp; 138 BPM D-Harmonic-Minor Boss theme.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/media/pause_guide.jpg" alt="Pause and Controls Guide Modal"/>
      <br/><sub><b>[P/H] Pause &amp; Controls Guide</b> — Cleanly gates GPU inference (<code>pipe.chunk_gate</code>) and stability timer mid-flight.</sub>
    </td>
  </tr>
</table>

---

## System Architecture

<div align="center">
  <img src="docs/figures/system_architecture.png" width="96%" alt="Aether Rift Decoupled Neural-Rasterized System Architecture"/>
</div>

**Aether Rift** decouples heavy autoregressive world-model inference on a remote dual-RTX 4090 host from a zero-build 60/120 Hz browser graphics engine over a single SSH-tunneled WebSocket stream:

1. **RTX 4090 (`sm_89`) Acceleration Stack** (`backend/engine.py`, `patches/vendor_lingbot_realtime.patch`):
   - Isolated the upstream `sm_89` `CUDA error: unspecified launch failure` strictly to SageAttention's FP8 PV kernel and routed self-attention through **`sageattn_qk_int8_pv_fp16_triton`** (`LINGBOT_ATTN=sage_triton`, **1.68×** faster than PyTorch BF16 SDPA).
   - Combined **Fused FP16 VAE** (`LINGBOT_VAE_FUSED=1`, `LINGBOT_VAE_SUBPIXEL=1`), **uMT5-XXL CPU offload**, **2-GPU DiT + VAE pipeline parallelism** (`--decoder-gpu`), and **`chunk_size=2`** (8 frames/chunk) while retaining native 4-step distillation quality.
   - Bounded long-horizon VRAM to $O(1)$ with sliding causal KV-cache (`sink_size=6`, `local_attn_size=24`) and persisted stage I2V VAE latents (`.vae_y_cache/`) + T5 embeddings for **2.45–6.18 s** warm starts and **1.50–1.72 s** mid-game **Rift Jumps**.
2. **Explicit $SE(3)$ Kinematics & Zero-Roll Horizon Stabilizer** (`backend/camera_se3.py`, `backend/engine.py`):
   - Rodrigues exponential map on $\mathfrak{so}(3)$, spring-damper translation, parabolic jump arc, and sprint FOV interpolation ($70^\circ \leftrightarrow 82^\circ$).
   - Wraps `pipe.pose_provider` with an upright world-up Euler pose reconstructor $R_{t+1} = R_y(\psi_{t+1}) R_x(-\phi_{t+1})$ clamping $|\phi| \le 16^\circ$ with gentle auto-leveling and idle aerial glide ($v_{\text{fwd}}=0.18$), achieving **`max_roll = 0.0000°`** across 30-chunk extreme sweeps.
3. **WebGL2 Rotational Homography & Temporal Cross-Fade** (`frontend/js/homography_shader.js`, `frontend/js/ring_buffer.js`):
   - Exact column-major rotational homography $H = K R_\Delta K^{-1}$ in normalized $[0, 1]$ UV space with exponential smooth relaxation (`decayDelta()`), `±0.10 rad` clamping + 4% zoom-in overscan (zero peripheral black wedges), shader-side `1 - v` orientation correction for Chromium/Edge `ImageBitmap`, and `F3` live warp-field visualizer.
   - Adaptive `FramePacer` over a 24-frame `FrameRingBuffer` emits fractional `blendAlpha` for dual-texture (`prevFrame` / `currFrame`) temporal cross-fading plus per-spell Frost / Storm / Solar full-screen shaders.
4. **Hybrid 3D Rasterized Combat & Procedural Audio** (`frontend/js/foreground_3d.js`, `frontend/js/audio.js`, `frontend/js/hud.js`):
   - Transparent Three.js Porter–Duff Over foreground with procedural PBR metallic/rune bump maps, additive radial glow sprites, sculpted arcane gauntlet, 3-stage armored constructs (*Molten Sentinels* → *Tempest Drones* → *Solar Ophanim Boss*), Fresnel hit-ripple shields, and glowing plasma ribbon trails.
   - Live chunk-level `1/2/3` prompt injection (`pipe.prompt_provider`), asynchronous `SigLIP2`/CV visual referee (`backend/referee.py`), esports-style `LIVE INPUT` keycap overlay, and zero-asset Web Audio dynamic-BPM soundtrack (`96 BPM` D Dorian → `118 BPM` Tempest Pulse → `138 BPM` D Harmonic Minor Boss Anthem).

---

## Measured RTX 4090 Benchmarks

All benchmarks were recorded directly on idle NVIDIA RTX 4090 GPUs at `832×464` resolution with uMT5-XXL on CPU (`0 OOM` across every run; raw traces archived in [`bench/results/`](bench/results/)).

| Configuration | GPUs | Steps | Chunk | Steady p50 (ms) | Steady FPS | Peak VRAM |
|---|---:|---:|---:|---:|---:|---:|
| 1-GPU Eager FP8 (no compile) | 1 | 4 | 4 | 3875.6 | 4.13 | 13.11 GiB |
| 1-GPU SDPA Baseline (132 s endurance, 595 frames) | 1 | 4 | 4 | 3133.3 | 5.11 | 13.83 GiB |
| 2-GPU SDPA DiT + VAE Split | 2 | 4 | 4 | 2646.7 | 6.05 | 13.24 GiB |
| 1-GPU SDPA (3-step ablation) | 1 | 3 | 4 | 2640.4 | 6.06 | 13.83 GiB |
| 1-GPU SDPA (2-step ablation) | 1 | 2 | 4 | 2257.3 | 7.09 | 13.83 GiB |
| 2-GPU SageTriton + Fused VAE (`cs=4`, `win=24`) | 2 | 4 | 4 | 2378.4 | 7.06 | 13.24 GiB |
| **2-GPU Final: SageTriton + Fused VAE (`cs=2`, `win=24`)** | **2** | **4** | **2** | **1085.6** | **7.55** | **13.24 GiB** |

<div align="center">
  <img src="docs/figures/t8_config_comparison.png" width="94%" alt="RTX 4090 Configuration Comparison"/>
</div>

<details>
<summary><b>View Additional Ablation Figures (Latency Trace, WebP Transport, Homography Sensitivity &amp; 3-Stage Depth Seeds)</b></summary>
<br/>
<p align="center">
  <img src="docs/figures/seed_worlds_strip.png" width="92%" alt="Three Depth-Anchored Photorealistic Seed Worlds"/><br/>
  <sub>Custom 832×480 depth-anchored floating-island + mountain-valley seed worlds preventing open-sky horizon inversion.</sub>
</p>
<p align="center">
  <img src="docs/figures/t8_steady_chunk_intervals.png" width="48%" alt="Steady Chunk Latency Evolution"/>
  <img src="docs/figures/t8_webp_quality.png" width="48%" alt="WebP Transport Ablation"/>
</p>
<p align="center">
  <img src="docs/figures/t8_homography_error.png" width="52%" alt="Homography Rotational Sensitivity"/>
</p>
</details>

---

## Quick Start

### Option A — Instant Zero-GPU UI / Combat Preview (Mock Engine)

Try the full 60/120 Hz WebGL2 shader, Three.js 3D combat, live keycap HUD, and procedural Web Audio engine on any laptop in 30 seconds:

```bash
git clone https://github.com/LCinquain/Aether-Rift.git
cd Aether-Rift
pip install -r requirements.txt
python scripts/run_server.py --mode mock --port 8765
```
Open **`http://127.0.0.1:8765`** in Chrome or Edge and click the canvas to lock the pointer.

### Option B — Full Real-Time LingBot-World 2.0 on RTX 4090 (1 or 2 GPUs)

```bash
# 1. Install PyTorch 2.8 (CUDA 12.8), upstream engine, and apply our sm_89 / prompt_provider / _y_cache patch
bash scripts/setup_4090_env.sh

# 2. Download robbyant/lingbot-world-v2-1.3b-causal-fast and Wan2.1 VAE/T5 weights into:
#    vendor/lingbot-world-v2-realtime/weights/

# 3. Launch Dual-GPU Server (recommended: 1.09 s/chunk, 7.55 FPS @ 4-step, 13.24 GiB VRAM)
PY=vendor/lingbot-world-v2-realtime/.venv/bin/python
"$PY" scripts/run_server.py --mode real --gpu 0 --decoder-gpu 1 --port 8765

# Or Single-GPU Server:
"$PY" scripts/run_server.py --mode real --gpu 0 --port 8765
```

If running on a remote GPU server, forward port `8765` locally:

```bash
ssh -N -L 8765:127.0.0.1:8765 <user>@<server_ip>
```

---

## Controls

| Input | Action |
|---|---|
| `W / S` | Forward thrust / Brake hover (gentle `0.18` idle aerial glide active) |
| `A / D` | Strafe left / right to dodge incoming plasma orbs |
| `Q / E` | Descend / Ascend altitude |
| `Shift` | Sprint boost + dynamic FOV zoom ($70^\circ \to 82^\circ$) |
| `Mouse Move` | 60/120 Hz WebGL2 homography look & reticle lock-on |
| `Left Click` | Fire Primary Arcane Plasma Spear (damage constructs / intercept orbs) |
| `1 / 2 / 3` | Cast **Frost Beam** / **Storm Surge** / **Solar Flare** (2× stage damage + live chunk-level world prompt injection) |
| `P / H` | Pause GPU inference & stability timer + open Controls Guide |
| `F3` | Toggle WebGL2 Homography Warp debug field |
| `M` / `R` | Mute procedural audio / Cleanly reset all 3 stages & KV-cache |

---

## Project Structure & Testing

```text
Aether-Rift/
├── backend/
│   ├── camera_se3.py        # Explicit SE(3) Rodrigues kinematics, spring-damper & FOV
│   ├── engine.py            # RealLingBotEngine (sage_triton, horizon lock, Rift Jump) & MockWorldEngine
│   ├── game_state.py        # 3-stage state machine, 180s+30s stability timer, mana & cooldowns
│   ├── referee.py           # Asynchronous SigLIP2 / deterministic CV visual referee
│   └── server.py            # FastAPI WebSocket streaming gateway & live prompt dispatch
├── frontend/
│   ├── index.html & css/    # Zero-build browser cockpit UI & esports LIVE INPUT keycap panel
│   └── js/                  # homography_shader.js, ring_buffer.js, foreground_3d.js, audio.js, hud.js, ws_client.js
├── assets/seeds/            # 3 custom 832×480 depth-anchored photorealistic stage seed worlds
├── patches/                 # vendor_lingbot_realtime.patch (sage_triton, prompt_provider, .vae_y_cache)
├── bench/                   # RTX 4090 benchmark harness, raw JSON traces & SIGGRAPH figure generator
├── docs/                    # 5-page report.pdf, report.tex, defense_math_notes.md, figures & demo media
├── scripts/                 # run_server.py, setup_4090_env.sh
├── tests/                   # 12 unit & integration tests (SE(3), game loop, WebSocket protocol)
└── AI_Usage_Log.md          # Transparent AI tool usage & engineering audit log
```

Run the automated test suite and regenerate all report figures:

```bash
PYTHONPATH=. pytest tests/ -q
python bench/plot_figures.py
```

---

## License & Acknowledgments

- **Project Code**: Released under the [MIT License](LICENSE).
- **World Model Weights**: [`robbyant/lingbot-world-v2-1.3b-causal-fast`](https://huggingface.co/robbyant/lingbot-world-v2-1.3b-causal-fast) (LingBot-World 2.0, Ant Group) is licensed under **CC BY-NC-SA 4.0** (non-commercial academic and research use only). Model weights and caches are excluded from this repository.
- Built on top of [`lingbot-world-v2-realtime`](https://github.com/Kaarelson/lingbot-world-v2-realtime) with custom `sm_89` Triton attention, live chunk prompt hooks, and multi-stage VAE latent caching (`patches/vendor_lingbot_realtime.patch`).
- **Author**: Xingjian Li ([@LCinquain](https://github.com/LCinquain)) · CSC4140 Computer Graphics, The Chinese University of Hong Kong, Shenzhen.
