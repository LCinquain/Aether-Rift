"""Launch the Aether Rift FastAPI + WebSocket game server (mock or real RTX 4090)."""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VENDOR = ROOT / "vendor" / "lingbot-world-v2-realtime"
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(VENDOR))

STAGES = {
    1: (
        ROOT / "assets" / "seeds" / "stage1_floating_ruins.png",
        "Aerial flight through spaced sunlit sandstone floating ruin islands with pale glowing blue crystals above a vast sunlit mountain valley and drifting clouds, crisp blue sky above, stable level horizon",
    ),
    2: (
        ROOT / "assets" / "seeds" / "stage2_molten_canyon.png",
        "Aerial flight through spaced ancient stone floating ruin islands crackling with cyan lightning arcs beneath dramatic slate-blue storm clouds above a rugged misty mountain valley, stable level horizon",
    ),
    3: (
        ROOT / "assets" / "seeds" / "stage3_aether_citadel.png",
        "Aerial flight through spaced golden sandstone floating sanctuary islands toward a distant sunlit sky citadel above warm golden clouds and rugged mountain ridges, bright blue sky zenith, stable level horizon",
    ),
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=("mock", "real"), default="real")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--gpu", type=int, default=4, help="Physical GPU for DiT inference")
    parser.add_argument("--decoder-gpu", type=int, default=None, help="Optional 2nd GPU for VAE decoding")
    parser.add_argument("--stage", type=int, choices=(1, 2, 3), default=1)
    parser.add_argument("--denoising-steps", type=int, choices=(2, 3, 4), default=4)
    parser.add_argument("--chunk-size", type=int, choices=(2, 3, 4), default=2, help="Latents per chunk (2=8 frames ~0.9s latency, 4=16 frames)")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--frame-num", type=int, default=721)
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    os.environ.setdefault("TMPDIR", str(ROOT.parent / "tmp"))
    os.environ.setdefault("TORCHINDUCTOR_CACHE_DIR", str(ROOT / ".inductor_cache"))
    os.environ.setdefault("TRITON_CACHE_DIR", str(ROOT / ".triton_cache"))
    os.environ.setdefault("HF_HOME", str(ROOT / ".hf_cache"))
    os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")

    if args.mode == "real":
        os.environ["CUDA_VISIBLE_DEVICES"] = (
            str(args.gpu) if args.decoder_gpu is None else f"{args.gpu},{args.decoder_gpu}"
        )

    import uvicorn
    from backend.server import SPELL_PROMPTS, STAGE_PROMPTS, create_app, real_engine_factory

    if args.mode == "mock":
        app = create_app()
    else:
        seed_img, prompt = STAGES[args.stage]
        action_path = VENDOR / "examples" / "00"
        ckpt_dir = VENDOR / "weights" / "lingbot-world-v2-1.3b-causal-fast"
        assets_dir = VENDOR / "weights" / "lingbot-world-v2-14b-causal-fast"

        shared_engine = {"instance": None}

        def factory():
            inst = shared_engine["instance"]
            if inst is None:
                from PIL import Image
                stage_imgs = [Image.open(p).convert("RGB") for p, _ in STAGES.values() if p.exists()]
                inst = real_engine_factory(
                    seed_img,
                    prompt,
                    action_path,
                    ckpt_dir,
                    assets_dir,
                    device=0,
                    decoder_gpu=1 if args.decoder_gpu is not None else None,
                    seed=args.seed,
                    chunk_size=args.chunk_size,
                    frame_num=args.frame_num,
                    denoising_steps=args.denoising_steps,
                    loop=True,
                    prewarm_prompts=[prompt, *SPELL_PROMPTS.values(), *STAGE_PROMPTS.values()],
                    prewarm_images=stage_imgs,
                )
                shared_engine["instance"] = inst
            else:
                from PIL import Image
                inst.reset(seed=args.seed, prompt=prompt, image=Image.open(seed_img).convert("RGB"))
            return inst

        factory.mode = "real"
        app = create_app(factory)

    print(
        f"[Aether Rift] Starting {args.mode} server on http://{args.host}:{args.port} "
        f"(CUDA_VISIBLE_DEVICES={os.environ.get('CUDA_VISIBLE_DEVICES', 'none')})"
    )
    uvicorn.run(app, host=args.host, port=args.port, log_level="info")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
