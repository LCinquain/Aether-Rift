# Oral Defense Mathematical Derivations & System Reference (CSC4140)

This note consolidates every mathematical derivation, coordinate convention, shader equation, and memory budget you need to explain or derive on the whiteboard during the live Q&A defense. All implementation references point directly to verified files in this repository.

---

## 1. Rigid-Body Camera Kinematics on $SE(3)$ (`backend/camera_se3.py`)

### 1.1 Pose Representation
A camera pose in world coordinates is parameterized as a rigid transformation $T_{c2w} \in SE(3)$:
$$
T_{c2w} =
\begin{bmatrix}
R & \mathbf{t} \\
\mathbf{0}^\top & 1
\end{bmatrix},
\qquad
R \in SO(3)\; (R^\top R = I,\; \det R = +1),\quad \mathbf{t} \in \mathbb{R}^3.
$$
For LingBot-World 2.0 conditioning (`poses.npy`), each 16-frame video chunk is conditioned on $N_{\text{poses}} = 4$ camera poses (one pose per 4 video frames), packed as a float32 tensor of shape $(4, 4, 4)$.

### 1.2 Rodrigues' Exponential Map $\exp: \mathfrak{so}(3) \to SO(3)$
Given an incremental axis-angle rotation vector $\boldsymbol{\omega} \in \mathbb{R}^3$ with angle $\theta = \|\boldsymbol{\omega}\|_2$ and skew-symmetric matrix
$$
[\boldsymbol{\omega}]_\times =
\begin{bmatrix}
0 & -\omega_z & \omega_y \\
\omega_z & 0 & -\omega_x \\
-\omega_y & \omega_x & 0
\end{bmatrix},
$$
the closed-form matrix exponential is Rodrigues' formula:
$$
R(\boldsymbol{\omega}) = \exp([\boldsymbol{\omega}]_\times)
= I + \frac{\sin\theta}{\theta}[\boldsymbol{\omega}]_\times + \frac{1 - \cos\theta}{\theta^2}[\boldsymbol{\omega}]_\times^2.
$$
For numerical stability as $\theta \to 0$ ($\theta < 10^{-10}$), we use the first-order Taylor expansion $I + [\boldsymbol{\omega}]_\times$. Right-multiplying $R_{t+\Delta t} = R_t \, R(\Delta \boldsymbol{\omega})$ applies local camera-frame yaw/pitch/roll while preserving orthogonality.

### 1.3 Spring-Damper Velocity, Jump Parabola, FOV Zoom & Damage Shake
- **Spring-damper locomotion**:
  $$
  \mathbf{v}_{t+\Delta t} = \mathbf{v}_t + \big(k_s (\mathbf{v}_{\text{target}} - \mathbf{v}_t) - k_d \mathbf{v}_t\big)\Delta t, \qquad \mathbf{t}_{t+\Delta t} = \mathbf{t}_t + \mathbf{v}_{t+\Delta t}\Delta t,
  $$
  with $k_s = 18.0$, $k_d = 8.0$, avoiding abrupt impulse steps in world-model conditioning.
- **Jump arc**: Normalized jump progress $u = t_{\text{jump}}/T_{\text{jump}} \in [0, 1]$ follows the parabola $h(u) = 4 H u (1 - u)$ (peak height $H = 1.2$ at $u = 0.5$, zero displacement at $u \in \{0, 1\}$).
- **Sprint FOV interpolation**: Exponential smoothing $\text{fov}_{t+\Delta t} = \text{fov}_t + (\text{fov}^* - \text{fov}_t)\min(1, 10\Delta t)$ between $70^\circ$ (base) and $82^\circ$ (sprint), dynamically updating focal length $f_y = \frac{H/2}{\tan(\text{fov}_y / 2)}$.
- **Damage shake**: Exponentially decaying high-frequency rotational perturbation $\Delta\boldsymbol{\omega}_{\text{shake}} = 0.025 \, s(t) [\sin\phi,\, \cos(1.37\phi),\, 0.3\sin(0.73\phi)]^\top$ composed via Rodrigues on $SO(3)$.

### 1.4 Pinhole Camera Intrinsics $K$
For resolution $(W, H)$ and vertical field of view $\text{fov}_y$:
$$
K =
\begin{bmatrix}
f_x & 0 & c_x \\
0 & f_y & c_y \\
0 & 0 & 1
\end{bmatrix},
\qquad
f_x = f_y = \frac{H}{2 \tan(\text{fov}_y / 2)},\quad c_x = \frac{W}{2},\quad c_y = \frac{H}{2}.
$$
In normalized texture coordinates $u, v \in [0, 1]$, dividing the first two rows by $W$ and $H$ yields $K_{\text{norm}}$ with principal point $(0.5, 0.5)$ and normalized focal lengths $(f_x/W, f_y/H)$.

---

## 2. Client-Side Rotational Homography Latency Masking (`frontend/js/homography_shader.js`)

### 2.1 Derivation of $H = K R_\Delta K^{-1}$
Between two neural chunks (a ~2.6–3.1 s window on RTX 4090), the player may rotate the mouse immediately. For a **pure rotation** $R_\Delta \in SO(3)$ about the optical center ($\Delta \mathbf{t} = \mathbf{0}$), a 3D scene point $\mathbf{X}_c$ in the previous camera frame transforms to $\mathbf{X}'_c = R_\Delta \mathbf{X}_c$. Projecting both frames through the pinhole camera matrix $K$:
$$
\tilde{\mathbf{x}} \sim K \mathbf{X}_c \implies \mathbf{X}_c \sim K^{-1} \tilde{\mathbf{x}},
$$
$$
\tilde{\mathbf{x}}' \sim K \mathbf{X}'_c = K R_\Delta \mathbf{X}_c \sim (K R_\Delta K^{-1}) \tilde{\mathbf{x}} = H \tilde{\mathbf{x}}.
$$
Crucially, **depth $Z$ cancels out completely** under pure rotation! Thus $H = K R_\Delta K^{-1}$ is geometrically exact for arbitrary scene depth during mouse-look, requiring no depth buffer.

### 2.2 Backward Warping & WebGL2 Column-Major Inverse
In the GLSL fragment shader, for each output pixel $\mathbf{u} = (u, v, 1)^\top$:
$$
\tilde{\mathbf{q}} = K \, R_\Delta \, K^{-1} \mathbf{u}, \qquad \mathbf{w} = \left(\frac{\tilde{q}_x}{\tilde{q}_z},\; \frac{\tilde{q}_y}{\tilde{q}_z}\right).
$$
- **Column-major storage**: WebGL `uniformMatrix3fv` stores matrices column-by-column. `invertMat3()` in `frontend/js/homography_shader.js` computes the exact adjugate divided by $\det(K)$ in column-major layout (verified via unit check $\|K K^{-1} - I\|_\infty < 10^{-6}$).
- **Out-of-FOV border masking**: When $|\Delta \text{yaw}|$ exposes unseen pixels outside $[0, 1]^2$, `inside = smoothstep(0.0, 0.025, min(sampleUv.x, sampleUv.y, 1-sampleUv.x, 1-sampleUv.y))` smoothly fades disoccluded borders into the vignette instead of showing stretched edge texels.
- **Chunk synchronization**: When a new `chunk_id` arrives from LingBot-World 2.0 (which already incorporates the player's latest mouse input), `ws_client.js` calls `renderer.resetDelta()` to zero out $R_\Delta \to I$ and hand off seamlessly to the freshly generated neural perspective.
- **Quantitative sensitivity (measured on real 832×464 neural frames)**:
  - $\Delta\text{yaw} = 0.5^\circ$: valid pixel coverage $98.98\%$, MAE $3.16/255$.
  - $\Delta\text{yaw} = 1.0^\circ$: valid pixel coverage $97.90\%$, MAE $5.20/255$.
  - $\Delta\text{yaw} = 2.0^\circ$: valid pixel coverage $95.75\%$, MAE $8.59/255$.

---

## 3. Hybrid Alpha Compositing & Custom GLSL Post-Processing

The display stack composites two synchronized 60 Hz layers:
1. **Bottom Layer (WebGL2 Neural + Shader Canvas)**: Decoded neural frame warped by $H = K R_\Delta K^{-1}$, modulated by:
   - Elemental wave distortion $\delta \mathbf{u} = 0.003 \, e \, (\sin(42 w_y), \cos(36 w_x))$ and frost/solar color tint;
   - Radial low-HP chromatic aberration sampling $(R, G, B)$ at $\mathbf{u} + \boldsymbol{\Delta}_c$, $\mathbf{u}$, $\mathbf{u} - \boldsymbol{\Delta}_c$ where $\boldsymbol{\Delta}_c = (\mathbf{u} - \mathbf{0.5}) \cdot c_{\text{chroma}} \cdot h_{\text{low}}$;
   - Radial vignette $1 - v \cdot \text{smoothstep}(0.35, 1.0, \sqrt{2}\|\mathbf{u} - \mathbf{0.5}\|_2)$.
2. **Top Layer (Three.js Transparent 3D Cockpit Canvas)**: Rendered with `alpha: true` (`gl.clearColor(0,0,0,0)`) and composited over the neural canvas using standard **Porter-Duff Over** blending:
   $$
   C_{\text{out}} = \alpha_{\text{fg}} C_{\text{fg}} + (1 - \alpha_{\text{fg}}) C_{\text{bg}}.
   $$
   Because the foreground Three.js scene runs strictly at display refresh rate (60 Hz) completely decoupled from the ~5–6 FPS neural inference producer, projectile trajectories, gauntlet recoil, and reticle aiming have zero perceived latency.

---

## 4. World Model Causal KV-Cache & RTX 4090 Memory Budget

- **Latent chunk shape**: 16 RGB frames ($832 \times 464$ aligned to VAE stride) correspond to 4 compressed latent frames of shape $16 \times 4 \times 58 \times 104$ ($4\times$ temporal, $8\times$ spatial compression).
- **Causal sliding KV-cache**: Retains `sink_size = 6` anchor latent frames (preserving initial scene identity and scale) plus a `local_attn_size = 18` sliding attention window, bounding attention cost and VRAM to $O(1)$ regardless of rollout length (verified over 132.05 s / 40 chunks / 595 frames with flat peak VRAM **13.825 GiB**).
- **Why T5-on-CPU + Chunked FP16 VAE fits comfortably on 24 GB RTX 4090**:
  - Keeping uMT5-XXL on host RAM (1 TB available) saves ~9.5 GB of GPU VRAM with negligible cost because prompts only re-encode on init or spell events.
  - Streaming FP16/BF16 chunked VAE decoding (`LINGBOT_VAE_STREAM=1`) avoids the 30.7 GB full-clip FP32 decode spike, holding peak allocated GPU memory to **13.83 GiB** (1-GPU) and **13.24 GiB** (2-GPU DiT+VAE split).
- **Ada Lovelace (`sm_89`) SageAttention Failure Diagnosis**:
  - Isolated eager tests proved the prebuilt/source-compiled SageAttention 2.2 `sm_89` INT8/FP8 kernel raises `CUDA error: unspecified launch failure` on RTX 4090 under the Wan2.2 NHD tensor layout, whereas PyTorch native BF16 SDPA succeeds deterministically with zero visual artifacts.
  - Testing eager `torchao` FP8 without `torch.compile` slowed steady-state throughput from 5.11 FPS down to 4.13 FPS due to per-op dynamic quantization overhead; instead, **2-GPU DiT + VAE pipeline splitting** (`--decoder-gpu`) delivered a clean **+18.4% speedup** (5.11 → **6.05 FPS**, p50 3133 ms → 2647 ms) without any precision loss.


---

## Additional Viva Q&A (Final Release Engineering)

### Q6: How did you resolve the RTX 4090 (`sm_89`) SageAttention crash and achieve 2.89× lower chunk latency?
- **Diagnosis**: Isolating SageAttention outside `torch.compile` proved that only its `FP8 CUDA PV` kernel raised `CUDA error: unspecified launch failure` on Ada `sm_89`.
- **Fix**: Switching `lingbot/layers/attention.py` to `sageattn_qk_int8_pv_fp16_triton` (`LINGBOT_ATTN=sage_triton`) runs deterministically on `sm_89` with **1.68×** faster self-attention than BF16 SDPA.
- **Combined Stack**: Pairing `sage_triton` + Fused FP16 VAE (`LINGBOT_VAE_FUSED=1`) + 2-GPU DiT/VAE pipeline split (`--decoder-gpu`) + `chunk_size=2` (8 frames/chunk) reduced median chunk interval from **3133.3 ms → 1085.6 ms (2.89×)** and raised native 4-step throughput from **5.11 → 7.55 FPS (+47.8%)** at **13.24 GiB** peak VRAM.

### Q7: Why did long aerial flights invert or drift, and how does the Zero-Roll Horizon Stabilizer work mathematically?
- **Root Cause**: Repeated local composition $R_{t+1} = R_t \Delta R$ over dozens of chunks accumulates parasitic roll around the viewing axis (non-commutativity of $SO(3)$ rotations), and flying past an isolated floating island into symmetric white sky/cloud space removes vertical horizon cues.
- **Mathematical Fix**: Instead of compounding arbitrary local incremental rotations, `_install_horizon_stabilizer()` tracks global Euler angles $(\psi_t, \phi_t)$ with zero roll and reconstructs an upright OpenCV camera-to-world rotation $R_{t+1} = R_y(\psi_{t+1}) R_x(-\phi_{t+1})$ with clamped pitch $|\phi| \le 16^\circ$ and $22\%$/latent auto-leveling, then emits the exact framewise relative transform $T_{	ext{rel}} = T_t^{-1} T_{t+1} \in SE(3)$. A 30-chunk stress test verified `max_roll = 0.0000°`.
- **Scene & Rollout Anchoring**: Paired with depth-layered floating island + mountain-valley seed worlds and disk-cached (`.vae_y_cache/`) stage **Rift Jumps** (1.50–1.72 s re-anchoring between stages), autoregressive drift is eliminated across the entire 3-stage run.

### Q8: How did you eliminate low-FPS stutter, camera snap-back, black border wedges, and the Chromium upside-down texture bug?
1. **Stutter**: Replaced 120 Hz burst draining with an adaptive `FramePacer` tracking live `engine_fps` around target buffer depth $d^*=5$, outputting fractional `blendAlpha` for dual-texture (`prevFrame`/`currFrame`) GLSL temporal cross-fading.
2. **Snap-back & Black Wedges**: Replaced hard $R_\Delta 	o I$ resets with exponential relaxation `decayDelta(dt, 0.38)`, bounded $|\Delta\psi|, |\Delta\phi| \le 0.10	ext{ rad}$, and applied a 4% zoom-in overscan (`(warpedUv - 0.5) * 0.94 + 0.5`).
3. **Orientation Bug**: Chromium/Edge WebGL2 ignores `UNPACK_FLIP_Y_WEBGL` for `ImageBitmap` uploads; explicitly mapping `texUv = vec2(c.x, 1.0 - c.y)` inside `sampleBlended()` guarantees upright rendering across all browsers.
