"""Generate publication-quality SIGGRAPH-style figures from real measured JSONs and assets."""
from __future__ import annotations

import json
from pathlib import Path
import numpy as np
from PIL import Image
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

ROOT = Path(__file__).resolve().parents[1]
RESULTS = ROOT / "bench" / "results"
FIGURES = ROOT / "docs" / "figures"
SEEDS = ROOT / "assets" / "seeds"
FIGURES.mkdir(parents=True, exist_ok=True)

plt.rcParams.update({
    "font.size": 10,
    "axes.titlesize": 11,
    "axes.labelsize": 10,
    "legend.fontsize": 9,
    "axes.spines.top": False,
    "axes.spines.right": False,
})

endurance = json.loads((RESULTS / "t8_real_benchmark.json").read_text())
two_gpu_sdpa = json.loads((RESULTS / "t8_two_gpu_benchmark.json").read_text())
fp8_run = json.loads((RESULTS / "t8_fp8_sdpa_benchmark.json").read_text())
steps2 = json.loads((RESULTS / "t8_steps2_benchmark.json").read_text())
steps3 = json.loads((RESULTS / "t8_steps3_benchmark.json").read_text())
final_2gpu = json.loads((RESULTS / "t13_final_sage_triton_2gpu.json").read_text())

# Figure 0: Clean vector-style System Architecture Diagram (full two-column width)
fig, ax = plt.subplots(figsize=(11.4, 3.95), dpi=220)
ax.set_xlim(0, 11.4)
ax.set_ylim(0, 3.95)
ax.axis("off")

def box(x, y, w, h, title, lines, fc, ec, tc="#0f172a"):
    rect = FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.05,rounding_size=0.12",
                          facecolor=fc, edgecolor=ec, linewidth=1.2)
    ax.add_patch(rect)
    ax.text(x + w / 2, y + h - 0.14, title, ha="center", va="top", fontsize=8.9, fontweight="bold", color=tc)
    ax.text(x + w / 2, y + h - 0.45, "\n".join(lines), ha="center", va="top", fontsize=7.4, color="#334155", linespacing=1.32)

ax.add_patch(FancyBboxPatch((0.12, 0.16), 4.92, 3.62, boxstyle="round,pad=0.04,rounding_size=0.14",
                            facecolor="#f8fafc", edgecolor="#94a3b8", linewidth=1.0, linestyle="--"))
ax.text(0.30, 3.56, "Remote Dual RTX 4090 Server (Ubuntu + CUDA 12.8)", fontsize=8.8, fontweight="bold", color="#334155")

ax.add_patch(FancyBboxPatch((6.16, 0.16), 5.12, 3.62, boxstyle="round,pad=0.04,rounding_size=0.14",
                            facecolor="#f8fafc", edgecolor="#94a3b8", linewidth=1.0, linestyle="--"))
ax.text(6.34, 3.56, "Local Browser Client (60/120 Hz via SSH -L 8765)", fontsize=8.8, fontweight="bold", color="#334155")

box(0.30, 1.78, 2.22, 1.50, "1. LingBot-World 2.0",
    ["1.3B DiT (GPU 0, SageTriton)", "Sliding KV (sink=6, win=24)", "Fused FP16 VAE (GPU 1, cs=2)", "Disk+RAM Prompt/VAE Cache"],
    "#eff6ff", "#2563eb", "#1e3a8a")

box(2.78, 1.78, 2.08, 1.50, "2. FastAPI WS Gateway",
    ["Bounded Queue (cap=16)", "WebP Q80 (13.9 KB, 4.6 ms)", "Live Chunk Prompt Inject", "1.5 s Stage Rift Jump"],
    "#f0fdfa", "#0d9488", "#134e4a")

box(0.30, 0.34, 4.56, 1.08, "Closed-Loop State, Horizon Lock & Referee",
    ["SE(3) Kinematics + Zero-Roll Horizon Stabilizer (|pitch|<=16 deg)", "3-Stage Combat State Machine  |  AsyncVisualReferee (SigLIP2 / CV)"],
    "#fefce8", "#ca8a04", "#713f12")

box(6.34, 1.78, 2.24, 1.50, "3. Pacer & WebGL2 Shader",
    ["FrameRingBuffer (cap=24)", "Adaptive Neural FramePacer", "Dual-Tex Cross-Fade + H Warp", "Smooth Decay & 1/2/3 FX"],
    "#f0fdfa", "#0d9488", "#134e4a")

box(8.86, 1.78, 2.24, 1.50, "4. Hybrid 3D & Cockpit",
    ["Three.js Sculpted Gauntlet", "3-Stage Multi-Part Targets", "Red Plasma Barrage & Spells", "Porter-Duff Over + Pause HUD"],
    "#eff6ff", "#2563eb", "#1e3a8a")

box(6.34, 0.34, 4.76, 1.08, "Controls & Adaptive Procedural Audio",
    ["WASD + Shift + Pointer-Lock Mouse  |  L-Click Bolt  |  1/2/3 Elemental", "P/H Pause Guide  |  F3 Warp Debug  |  D-Dorian 3-Stage BGM + Reverb SFX"],
    "#fdf2f8", "#db2777", "#831843")

arrow_kw = dict(arrowstyle="-|>,head_width=0.20,head_length=0.30", color="#334155", lw=1.2)
ax.annotate("", xy=(2.72, 2.53), xytext=(2.58, 2.53), arrowprops=arrow_kw)
ax.annotate("", xy=(6.28, 2.53), xytext=(4.92, 2.53), arrowprops=dict(arrowstyle="-|>,head_width=0.22,head_length=0.32", color="#0d9488", lw=1.5))
ax.text(5.60, 2.83, "WS Stream\n(WebP + JSON)", ha="center", va="center", fontsize=7.5, color="#0f766e", fontweight="bold")
ax.annotate("", xy=(8.80, 2.53), xytext=(8.64, 2.53), arrowprops=arrow_kw)
ax.annotate("", xy=(4.92, 0.88), xytext=(6.28, 0.88), arrowprops=dict(arrowstyle="-|>,head_width=0.22,head_length=0.32", color="#db2777", lw=1.4, linestyle="--"))
ax.text(5.60, 0.58, "Input, Spells\n& Hits", ha="center", va="center", fontsize=7.5, color="#9d174d", fontweight="bold")
ax.annotate("", xy=(1.41, 1.72), xytext=(1.41, 1.48), arrowprops=arrow_kw)
ax.annotate("", xy=(3.82, 1.72), xytext=(3.82, 1.48), arrowprops=arrow_kw)
ax.annotate("", xy=(7.46, 1.72), xytext=(7.46, 1.48), arrowprops=arrow_kw)
ax.annotate("", xy=(9.98, 1.72), xytext=(9.98, 1.48), arrowprops=arrow_kw)

fig.tight_layout(pad=0.2)
fig.savefig(FIGURES / "system_architecture.png", bbox_inches="tight")
plt.close(fig)

# Figure 0b: 3-Stage Depth-Anchored Seed Worlds Strip (updated photorealistic seeds)
seed_specs = [
    ("stage1_floating_ruins.png", "Stage 1: Sunlit Sky Sanctuary\n(Spell 1: Frost Beam)"),
    ("stage2_molten_canyon.png", "Stage 2: Tempest Archipelago\n(Spell 2: Storm Surge)"),
    ("stage3_aether_citadel.png", "Stage 3: Solar Sky Citadel\n(Spell 3: Solar Flare)"),
]
fig, axes = plt.subplots(1, 3, figsize=(10.2, 2.40), dpi=200)
for ax, (fname, title) in zip(axes, seed_specs):
    img = np.asarray(Image.open(SEEDS / fname).convert("RGB"))
    ax.imshow(img)
    ax.set_title(title, fontsize=9.1, pad=5)
    ax.set_xticks([])
    ax.set_yticks([])
    for sp in ax.spines.values():
        sp.set_visible(True)
        sp.set_edgecolor("#cbd5e1")
        sp.set_linewidth(0.8)
fig.tight_layout(w_pad=0.8)
fig.savefig(FIGURES / "seed_worlds_strip.png", bbox_inches="tight")
plt.close(fig)

# Figure 1: Steady-state inter-chunk latency across 1-GPU SDPA, 2-GPU SDPA, and Final 2-GPU SageTriton (cs=2)
fig, ax = plt.subplots(figsize=(7.2, 3.65), dpi=220)
s1 = endurance["steady_chunk_intervals_ms"]
s2 = two_gpu_sdpa["steady_chunk_intervals_ms"]
s3 = final_2gpu["steady_chunk_intervals_ms"]
ax.plot(np.arange(1, len(s1) + 1), s1, color="#2563eb", marker="o", markersize=3.0,
        linewidth=1.4, label=f"1-GPU SDPA cs=4 (p50={endurance['steady_interval_p50_ms']:.0f} ms, {endurance['steady_fps']:.2f} FPS)")
ax.plot(np.arange(1, len(s2) + 1), s2, color="#0d9488", marker="s", markersize=3.4,
        linewidth=1.5, label=f"2-GPU SDPA cs=4 (p50={two_gpu_sdpa['steady_interval_p50_ms']:.0f} ms, {two_gpu_sdpa['steady_fps']:.2f} FPS)")
ax.plot(np.arange(1, len(s3) + 1), s3, color="#e11d48", marker="^", markersize=4.2,
        linewidth=1.8, label=f"2-GPU SageTriton+FusedVAE cs=2 (p50={final_2gpu['steady_interval_p50_ms']:.0f} ms, {final_2gpu['steady_fps']:.2f} FPS)")
ax.axhline(final_2gpu["steady_interval_p50_ms"], color="#e11d48", linestyle="--", alpha=0.45, linewidth=1.0)
ax.set(
    xlabel="Steady-state chunk index (post-warmup)",
    ylabel="Inter-chunk interval (ms)",
    title="RTX 4090 Chunk Latency Evolution: 3.13 s -> 2.65 s -> 1.09 s (2.89x Faster Response)",
)
ax.set_ylim(500, 3650)
ax.grid(alpha=0.25)
ax.legend(loc="center right", frameon=True, fontsize=8.0)
fig.tight_layout()
fig.savefig(FIGURES / "t8_steady_chunk_intervals.png")
plt.close(fig)

# Figure 2: Multi-configuration throughput & chunk latency comparison (wide 2-col figure)
configs = [
    ("1-GPU\nFP8 Eager\n(4-step, cs=4)", fp8_run["steady_fps"], fp8_run["steady_interval_p50_ms"], fp8_run["peak_vram_gb"], "#94a3b8"),
    ("1-GPU\nSDPA Base\n(4-step, cs=4)", endurance["steady_fps"], endurance["steady_interval_p50_ms"], endurance["peak_vram_gb"], "#2563eb"),
    ("2-GPU\nSDPA Split\n(4-step, cs=4)", two_gpu_sdpa["steady_fps"], two_gpu_sdpa["steady_interval_p50_ms"], two_gpu_sdpa["peak_vram_gb"], "#0d9488"),
    ("1-GPU\nSDPA\n(3-step, cs=4)", steps3["steady_fps"], steps3["steady_interval_p50_ms"], steps3["peak_vram_gb"], "#d97706"),
    ("1-GPU\nSDPA\n(2-step, cs=4)", steps2["steady_fps"], steps2["steady_interval_p50_ms"], steps2["peak_vram_gb"], "#9333ea"),
    ("2-GPU Final\nSageTriton\n(4-step, cs=2)", final_2gpu["steady_fps"], final_2gpu["steady_interval_p50_ms"], final_2gpu["peak_vram_gb"], "#e11d48"),
]
fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10.4, 3.55), dpi=220)
labels = [c[0] for c in configs]
fps_vals = [c[1] for c in configs]
lat_vals = [c[2] / 1000.0 for c in configs]
vram_vals = [c[3] for c in configs]
colors = [c[4] for c in configs]
x = np.arange(len(labels))

bars1 = ax1.bar(x, fps_vals, color=colors, width=0.56)
ax1.set_xticks(x)
ax1.set_xticklabels(labels, fontsize=8.0)
ax1.set_ylabel("Steady-state engine FPS")
ax1.set_title("(a) Steady-State Throughput on RTX 4090 (Highest at Native 4-Step)")
ax1.set_ylim(0, 9.0)
ax1.grid(axis="y", alpha=0.25)
for b, v in zip(bars1, fps_vals):
    ax1.text(b.get_x() + b.get_width() / 2, v + 0.16, f"{v:.2f}", ha="center", va="bottom", fontsize=8.6, fontweight="bold")

bars2 = ax2.bar(x, lat_vals, color=colors, width=0.56)
ax2.set_xticks(x)
ax2.set_xticklabels(labels, fontsize=8.0)
ax2.set_ylabel("Median chunk latency (seconds)")
ax2.set_title("(b) Control-to-World Chunk Latency (All Runs <= 13.83 GiB VRAM)")
ax2.set_ylim(0, 4.55)
ax2.grid(axis="y", alpha=0.25)
for b, v, vr in zip(bars2, lat_vals, vram_vals):
    ax2.text(b.get_x() + b.get_width() / 2, v + 0.08, f"{v:.2f}s\n({vr:.1f}G)", ha="center", va="bottom", fontsize=7.6, fontweight="bold")

fig.tight_layout(w_pad=1.8)
fig.savefig(FIGURES / "t8_config_comparison.png")
plt.close(fig)

# Figure 3: WebP quality vs payload size & encode latency
webp = endurance["webp_ablation"]
fig, ax1 = plt.subplots(figsize=(6.4, 3.45), dpi=220)
q_labels = [f"Q={r['quality']}" for r in webp]
kb_vals = [r["bytes"] / 1024.0 for r in webp]
ms_vals = [r["encode_ms_median"] for r in webp]
x = np.arange(len(q_labels))
bars = ax1.bar(x, kb_vals, width=0.42, color="#3b82f6", alpha=0.88, label="Payload size (KB)")
ax1.set_xticks(x)
ax1.set_xticklabels(q_labels)
ax1.set_ylabel("Encoded frame size (KB)", color="#1d4ed8")
ax1.set_ylim(0, 30.0)
ax1.grid(axis="y", alpha=0.25)
for b, v in zip(bars, kb_vals):
    ax1.text(b.get_x() + b.get_width() / 2, v + 0.7, f"{v:.1f} KB", ha="center", va="bottom", fontsize=8.8, color="#1e3a8a", fontweight="bold")

ax2 = ax1.twinx()
ax2.spines["top"].set_visible(False)
ax2.plot(x, ms_vals, color="#ea580c", marker="o", linewidth=2.0, markersize=6, label="Median encode time (ms)")
ax2.set_ylabel("Encode latency (ms)", color="#c2410c")
ax2.set_ylim(0, 14.5)
offsets = [0.7, -1.25, 0.75]
for xi, v, dy in zip(x, ms_vals, offsets):
    ax2.text(xi, v + dy, f"{v:.2f} ms", ha="center", va="center", fontsize=8.5, color="#9a3412",
             bbox=dict(boxstyle="round,pad=0.18", facecolor="white", edgecolor="#fdba74", alpha=0.92))
ax1.set_title("WebP Transport Ablation (832x464 Decoded Neural Frame)")
fig.tight_layout()
fig.savefig(FIGURES / "t8_webp_quality.png")
plt.close(fig)

# Figure 4: Homography rotational view-warping MAE & valid pixel fraction
warp = endurance["homography_ablation"]
fig, ax1 = plt.subplots(figsize=(6.4, 3.45), dpi=220)
yaws = [r["yaw_deg"] for r in warp]
maes = [r["mae_rgb"] for r in warp]
valids = [r["valid_fraction"] * 100.0 for r in warp]
l1, = ax1.plot(yaws, maes, marker="o", color="#e11d48", linewidth=1.9, label="Mean Abs RGB Diff (MAE)")
ax1.set_xlabel("Inter-chunk rotational yaw delta (degrees)")
ax1.set_ylabel("Mean absolute RGB difference (0-255)", color="#be123c")
ax1.grid(alpha=0.25)
ax2 = ax1.twinx()
ax2.spines["top"].set_visible(False)
l2, = ax2.plot(yaws, valids, marker="s", linestyle="--", color="#0f766e", linewidth=1.7, label="Valid FOV coverage (%)")
ax2.set_ylabel("Valid warped pixel coverage (%)", color="#0f766e")
ax2.set_ylim(94.0, 100.8)
ax1.legend([l1, l2], [l1.get_label(), l2.get_label()], loc="center left", fontsize=8.2, frameon=True)
ax1.set_title(r"Homography Latency Masking ($H = K R_{\Delta} K^{-1}$) Sensitivity")
fig.tight_layout()
fig.savefig(FIGURES / "t8_homography_error.png")
plt.close(fig)

print("Regenerated all 6 updated figures in", FIGURES)
