# Aether Rift: A Hybrid Neural-Rasterized Real-Time Interactive Game Powered by LingBot-World 2.0 (1.3B)

**Course**: CSC4140 Computer Graphics — Final Project (AI Option)  
**Author**: Xingjian Li (Individual Submission)  
**Target Foundation Model**: `robbyant/lingbot-world-v2-1.3b-causal-fast` (1.3B Causal DiT, CC BY-NC-SA 4.0)  
**Hardware Platform**: NVIDIA GeForce RTX 4090 (24 GB GDDR6X, Ada Lovelace `sm_89`), 1 TB Host RAM, Ubuntu 22.04, CUDA 12.8 / PyTorch 2.8.0

---

## Abstract

We present **Aether Rift**, a closed-loop, real-time interactive game that couples an action-conditioned neural world model (`LingBot-World 2.0 Small`, 1.3B) with classical 60 Hz Computer Graphics rendering techniques. Pure causal diffusion world models emit 16-frame video chunks every 2.2–3.4 seconds on a consumer RTX 4090 GPU and possess no intrinsic notion of game rules, health, or collision. To bridge this gap, we engineer an asynchronous producer–consumer streaming architecture over FastAPI WebSockets (`WebP` payloads paired with real-time telemetry), paired with a zero-build browser client integrating: (1) explicit $SE(3)$ rigid-body camera kinematics (`backend/camera_se3.py`), (2) client-side rotational homography latency masking ($H = K R_\Delta K^{-1}$) in a custom WebGL2 fragment shader with elemental distortion and low-health chromatic aberration, (3) a 60 FPS Three.js 3D first-person arcane cockpit and projectile particle system alpha-composited over the neural video stream, and (4) a 3-stage closed-loop game state machine with live dynamic prompt interventions and an asynchronous visual referee (local `SigLIP2` / deterministic CV fallback). We systematically diagnose Ada `sm_89` kernel incompatibilities in SageAttention 2.2 and TorchDynamo, verify zero-OOM stability across a 132.05-second continuous endurance run (40 chunks / 595 frames, 13.83 GiB peak VRAM, 0 dropped frames), and demonstrate an **+18.4%** lossless speedup via 2-GPU DiT+VAE pipeline parallelism (5.11 FPS $\to$ 6.05 FPS) alongside denoising-step, WebP transport, and homography sensitivity ablations.

---

## 1. Introduction & Motivation

Traditional real-time graphics pipelines construct interactive worlds from explicit triangle meshes, physically based materials, and rasterization or ray tracing. Action-conditioned neural world models such as **LingBot-World 2.0** offer a complementary paradigm—*Interactive Neural Rendering*—synthesizing 3D-consistent video chunks directly in latent space from camera actions and text prompts. However, deploying a 1.3B causal Diffusion Transformer (DiT) as a genuinely playable game on consumer 24 GB GPUs surfaces four systems and Computer Graphics challenges:

1. **Chunked Inference Latency vs. 60 Hz Responsiveness**: Causal world models generate 16 RGB frames ($832 \times 464$) together per chunk. Running inference synchronously blocks input and display for 2–3 seconds.
2. **24 GB VRAM Ceiling & `sm_89` Kernel Compatibility**: Full-clip FP32 VAE decoding exceeds 30 GB VRAM, and upstream RTX 5090 (`sm_120`) fast presets assume prebuilt SageAttention/TorchDynamo kernels that fail on RTX 4090 (`sm_89`).
3. **Inter-Chunk Camera Lag**: During the 2.6–3.1 s window while the next chunk denoises, mouse-look appears frozen unless masked geometrically on the client.
4. **Absence of Closed-Loop Game State**: Pixel predictors do not track health, mana, stage objectives, or victory conditions.

**Aether Rift** solves all four challenges in a unified, reproducible architecture deployable via a single SSH port forward (`ssh -L 8765:127.0.0.1:8765`).

---

## 2. System Architecture & Asynchronous Streaming Pipeline

The system decouples heavy neural synthesis on remote RTX 4090 server GPU(s) from 60 Hz interactive rendering on the player's local browser:

```
[Local Browser (60 Hz)]                          [Remote RTX 4090 Server]
  Keyboard / Mouse / Spells  ---(WS JSON)----->  FastAPI /ws/game + GameState + SE(3) InputState
                                                        |
  FrameRingBuffer (cap=8)    <--(WS Telemetry    Bounded Async Queue (cap=3)
  + FramePacer (60 Hz)           + WebP Q80)---         ^
         |                                       Producer Thread: RealLingBotEngine
         v                                       - 4-step Causal DiT (GPU 0, BF16 SDPA)
  Layer 1: WebGL2 Homography Shader              - Sliding KV-Cache (sink=6, win=18)
           (H = K R_delta K^-1 + Post-FX)        - uMT5-XXL Text Encoder (Host CPU RAM)
  Layer 2: Three.js 3D Arcane Cockpit            - Chunked FP16 VAE Decoder (GPU 0 or GPU 1)
  Layer 3: Performance & Gameplay HUD            - AsyncVisualReferee (SigLIP2 / CV fallback)
```

### 2.1 Producer–Consumer Decoupling & Backpressure
In `backend/server.py`, `StreamSession` executes the blocking `RealLingBotEngine.frames()` generator inside an executor thread that feeds a bounded `asyncio.Queue(maxsize=3)`. A concurrent WebSocket consumer drains frames, encodes each $832 \times 464$ RGB array to WebP (`quality=80, method=0`), and emits paired JSON telemetry (`chunk_id`, `frame_id`, `chunk_latency_ms`, `vram_gb`, `buffer_depth`, `attention_backend`, `game_state`) followed by the binary WebP payload. A separate `receive_control()` task ingests live key/mouse states, spell casts, and `reset` commands without waiting for chunk completion. On the browser side (`frontend/js/ring_buffer.js`), `FrameRingBuffer` (capacity 8) decodes incoming blobs via `createImageBitmap()` while `FramePacer` drives a smooth `requestAnimationFrame` display loop at 60 Hz.

### 2.2 RTX 4090 (`sm_89`) Memory & Kernel Engineering
The upstream `lingbot-world-v2-realtime` `fast` preset targets RTX 5090 (`sm_120`), combining FP8 linears, SageAttention 2.2, and `torch.compile`. On RTX 4090 (`sm_89`), we systematically isolated each component:
- **SageAttention 2.2 (`sm_89`)**: Even in an isolated eager NHD attention micro-test, the compiled `sm_89` extension reproducibly triggered `CUDA error: unspecified launch failure`, whereas PyTorch native BF16 Scaled Dot-Product Attention (SDPA) passed deterministically.
- **T5 Offload & Chunked VAE**: Keeping the uMT5-XXL text encoder in host CPU RAM (`t5_cpu=True`) and enabling streaming chunk-by-chunk FP16 VAE decoding (`LINGBOT_VAE_STREAM=1`, `LINGBOT_DECODE_FIRST=1`) reduced peak allocated VRAM from >30 GB down to **13.83 GiB** on a single RTX 4090.
- **2-GPU DiT + VAE Pipeline Parallelism (Bonus)**: By passing `--decoder-gpu`, the 1.3B DiT executes on GPU 0 while chunked VAE decoding is offloaded to GPU 1 (`decoder_device_id=1`), overlapping spatial decoding with subsequent denoising and cutting per-GPU peak VRAM further to **13.24 GiB**.

---

## 3. Computer Graphics Technical Integration

### 3.1 Explicit $SE(3)$ Rigid-Body Camera Kinematics (`backend/camera_se3.py`)
Camera state is modeled on $SE(3)$ via $T_{c2w} = \begin{bmatrix} R & \mathbf{t} \\ \mathbf{0}^\top & 1 \end{bmatrix}$ with $R \in SO(3)$ updated through Rodrigues' exponential map:
$$
R(\boldsymbol{\omega}) = I + \frac{\sin\theta}{\theta}[\boldsymbol{\omega}]_\times + \frac{1-\cos\theta}{\theta^2}[\boldsymbol{\omega}]_\times^2, \qquad \theta = \|\boldsymbol{\omega}\|_2.
$$
Locomotion integrates a spring-damper velocity controller ($k_s=18, k_d=8$), parabolic jump height $h(u) = 4 H u(1-u)$, dynamic sprint FOV interpolation ($70^\circ \leftrightarrow 82^\circ$) updating pinhole intrinsics $K(f_x, f_y, c_x, c_y)$, and decaying high-frequency damage camera shake. `sample_chunk(n=4)` exports `(4, 4, 4)` extrinsics and `(4, 3, 3)` intrinsics matching LingBot's `poses.npy`/`intrinsics.npy` specification.

### 3.2 Client-Side Homography Latency Masking (`frontend/js/homography_shader.js`)
For pure camera rotation $R_\Delta \in SO(3)$ during the inter-chunk interval, depth cancels in projective projection, yielding the exact 2D homography:
$$
H = K \, R_\Delta \, K^{-1}, \qquad \tilde{\mathbf{q}} = H \begin{bmatrix} u \\ v \\ 1 \end{bmatrix}, \qquad \mathbf{w} = \left(\frac{\tilde{q}_x}{\tilde{q}_z},\; \frac{\tilde{q}_y}{\tilde{q}_z}\right).
$$
Our WebGL2 fragment shader computes `invertMat3(K)` directly in column-major WebGL layout, accumulates live mouse deltas into $R_\Delta$, warps the latest neural texture immediately at 60 Hz, fades disoccluded borders smoothly via `smoothstep(0.0, 0.025, ...)`, and resets $R_\Delta \to I$ upon arrival of each new `chunk_id`. Pressing `F3` toggles a live warp-field debug visualization showing warped UV coordinates and horizontal displacement magnitude.

### 3.3 Hybrid 3D Rasterization & Custom GLSL Post-Processing
Over the WebGL2 neural canvas, `frontend/js/foreground_3d.js` renders a transparent 60 FPS Three.js scene (`alpha: true`) alpha-composited via Porter-Duff Over blending ($C_{\text{out}} = \alpha_{\text{fg}} C_{\text{fg}} + (1-\alpha_{\text{fg}}) C_{\text{bg}}$). It features a first-person arcane gauntlet/skiff rails, aiming reticle, procedural recoil animation, and ballistic 3D elemental projectiles with burst particles (plus a graceful 2D Canvas fallback if CDN Three.js is blocked offline). Simultaneously, the GLSL fragment shader applies spell-triggered wave distortion, elemental tinting, and radial low-HP chromatic aberration + vignette.

---

## 4. Closed-Loop Game Design ("Aether Rift")

To transcend a passive walking simulator, **Aether Rift** implements a complete 3-stage gameplay loop (`backend/game_state.py`, `backend/referee.py`, `frontend/js/hud.js`, `frontend/js/audio.js`):
- **Three Stages & Custom 832×480 Seed Worlds (`assets/seeds/`)**: (1) *Floating Ruins* (`stage1_floating_ruins.png`), (2) *Molten Canyon* (`stage2_molten_canyon.png`), and (3) *Aether Citadel* (`stage3_aether_citadel.png`).
- **Elemental Spells & Live Prompt Intervention**: Pressing `1` (*Frost Beam*, 20 mana), `2` (*Storm Surge*, 25 mana), or `3` (*Solar Flare*, 30 mana) simultaneously fires a 60 FPS 3D projectile + Web Audio synth sound, triggers GLSL elemental distortion, and calls `engine.update_prompt()` to inject live world-altering event prompts into LingBot-World 2.0 (freezing lava rivers, summoning lightning bridges, igniting monoliths).
- **Asynchronous Visual Referee**: `AsyncVisualReferee` runs off the critical path in a worker thread pool, loading local `google/siglip2-so400m-patch16-naflex` zero-shot classification when available (with a deterministic saturation/brightness/edge-energy CV fallback) to score objective completion and hazard intensity on decoded frames.
- **Win / Lose / Reset Closure & Live Performance HUD**: Stabilizing all 3 rifts before HP reaches 0 or the 90 s stability timer expires triggers the Victory state; pressing `R` cleanly resets `GameState`, clears held inputs, rebuilds `LiveSource`, and restarts the KV-cache. The HUD continuously displays Playback FPS, Engine FPS, Chunk Latency (ms), Ring Buffer Depth, Peak VRAM (GiB), live WASD/mouse/spell key overlay, HP/Mana bars, and stage objectives.

---

## 5. Experimental Evaluation & Ablation Studies

All quantitative measurements were recorded directly from the real `/ws/game` streaming pipeline on idle NVIDIA RTX 4090 GPUs (`bench/run_benchmarks.py`, raw logs preserved in `bench/results/*.json`).

### 5.1 Real-Time Throughput, 2-GPU Pipeline Parallelism & VRAM Profiling

| Configuration (RTX 4090, T5 on CPU) | GPUs | Steps | First-Frame (ms) | Steady p50 (ms) | Steady p95 (ms) | Steady FPS | Peak VRAM (GiB) | Frame Gaps |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **1-GPU Eager SDPA (132 s Endurance)** | 1 | 4 | 1856.39 | 3133.35 | 3386.10 | **5.11** | 13.83 | **0 / 595** |
| **2-GPU DiT + VAE Pipeline Split** | 2 | 4 | **1690.46** | **2646.74** | **2897.63** | **6.05 (+18.4%)** | **13.24** | **0 / 241** |
| 1-GPU Eager FP8 + SDPA (no compile) | 1 | 4 | 2593.61 | 3875.57 | 4172.65 | 4.13 | 13.11 | 0 / 136 |
| 1-GPU SDPA (3-Step Ablation) | 1 | 3 | 1861.91 | 2640.39 | 2878.66 | 6.06 | 13.83 | 0 / 197 |
| 1-GPU SDPA (2-Step Ablation) | 1 | 2 | 1845.53 | 2257.29 | 2386.51 | **7.09 (+38.8%)** | 13.83 | 0 / 225 |

![RTX 4090 Steady-State Chunk Intervals](figures/t8_steady_chunk_intervals.png)

![Multi-Configuration Throughput and Peak VRAM](figures/t8_config_comparison.png)

**Key Findings**:
1. **2+ Minute Endurance Stability**: Over **132.05 seconds** (40 chunks, 595 WebP frames), peak allocated VRAM remained flat at **13.825 GiB** (well below the 24 GB limit) with **zero OOM events** and **0.0% frame-gap underrun rate**, confirming that the sliding KV-cache (`sink=6, win=18`) strictly bounds memory.
2. **2-GPU Pipeline Parallelism Advantage**: Offloading the chunked VAE decoder to a second RTX 4090 (`--decoder-gpu`) reduced steady-state median chunk interval from 3133.35 ms to **2646.74 ms** (**+18.4% FPS**, 5.11 $\to$ 6.05 FPS) and cut first-frame latency by 166 ms, while lowering per-card peak VRAM to 13.24 GiB.
3. **Why Eager FP8 Slowed Down Without `torch.compile`**: Enabling `torchao` FP8 dynamic weight/activation quantization without TorchDynamo fusion (`LINGBOT_FP8=1` in eager mode) lowered peak VRAM by 0.72 GiB (13.11 GiB) but increased steady p50 latency to 3875.57 ms (4.13 FPS) due to un-fused quantization kernel launches. Furthermore, `LINGBOT_TORCH_COMPILE=1` on `sm_89` timed out during initial FX graph tracing/compilation, validating our conservative `sm89_sdpa_eager` default.
4. **Denoising-Step Trade-Off**: Reducing causal denoising from 4 $\to$ 3 $\to$ 2 steps scales single-GPU steady throughput linearly from 5.11 $\to$ 6.06 $\to$ 7.09 FPS (+38.8%) at identical VRAM (13.83 GiB), offering a clean real-time speed/fidelity knob.

### 5.2 WebP Transport & Homography Sensitivity Ablations

| WebP Quality | Encoded Payload (bytes) | Bandwidth @ 6 FPS | Median Encode Latency (ms) |
|---:|---:|---:|---:|
| Q = 60 | 11,262 B (11.0 KB) | ~0.53 Mbps | 10.73 |
| **Q = 80 (Selected)** | **14,222 B (13.9 KB)** | **~0.67 Mbps** | **4.59** |
| Q = 95 | 24,170 B (23.6 KB) | ~1.13 Mbps | 7.24 |

| Yaw Delta ($\Delta\psi$) | Mean Abs RGB Diff (0–255) | Valid Warped FOV Coverage |
|---:|---:|---:|
| $0.0^\circ$ | 0.00 | 100.00% |
| $0.5^\circ$ | 3.16 | 98.98% |
| $1.0^\circ$ | 5.20 | 97.90% |
| $2.0^\circ$ | 8.59 | 95.75% |

![WebP Quality Ablation](figures/t8_webp_quality.png)

![Homography Warp Error Sensitivity](figures/t8_homography_error.png)

WebP `Q=80` with `method=0` hits the Pareto optimum: only **13.9 KB/frame** (~0.67 Mbps over SSH tunnel) and **4.59 ms** CPU encode time—negligible compared to ~2.6–3.1 s chunk synthesis. For homography latency masking, small inter-chunk yaw deltas ($\le 2^\circ$) retain >95.7% valid pixels with graceful vignette edge fading.

---

## 6. Failure-Case Analysis & Mitigations

1. **Rapid Camera Yaw Drift & Disocclusion**: Rotating faster than ~45°/s during a 2.6–3.1 s chunk exposes unseen peripheral regions in the homography warp and can cause structural hallucination when the world model shifts outside its `local_attn_size=18` window. *Mitigation*: We cap incremental client-side warp rotation, apply smooth `smoothstep` border vignetting, reset $R_\Delta \to I$ upon every fresh chunk, and retain `sink_size=6` anchor latent frames.
2. **Periodic 4-Chunk Interval Sawtooth**: In Figure 1, steady chunk intervals oscillate periodically between ~2.70 s and ~3.39 s (1-GPU) or ~2.19 s and ~2.91 s (2-GPU) every 4 chunks—corresponding directly to `LiveSource`'s 65-frame loop / KV-cache sliding-window eviction cycle. The client `FrameRingBuffer` absorbs this jitter so the 60 Hz frontend never stalls.
3. **Chunk-Boundary Frame-ID Accounting Bug (Resolved)**: Early profiling falsely reported a ~6.5% buffer underrun rate because `LiveSource` reserves 3 overlap frames at chunk transitions. Grouping frame indices per chunk confirmed **0 true dropped frames** across all 595 endurance frames.

---

## 7. Conclusion & Future Work

**Aether Rift** demonstrates that a 1.3B causal world model can power a responsive, closed-loop 3D interactive game on consumer RTX 4090 hardware when combined with asynchronous ring buffering, explicit $SE(3)$ camera math, exact rotational homography latency masking, and 60 FPS Three.js foreground compositing. Future extensions include integrating `LingBot-Map` on a dedicated GPU for real-time 3D point-cloud minimap collision detection and custom `sm_89` FlashAttention-3/FP8 fused kernels to push single-4090 throughput past 12 FPS.
