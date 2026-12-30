"""Create deterministic 832x480 first-frame artwork for the three Aether Rift stages.

The source canvas is rendered at 2x resolution and reduced with Lanczos filtering so
thin architectural edges remain crisp at the model's input resolution. No external
assets or network downloads are needed.
"""
from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

WIDTH, HEIGHT = 832, 480
SCALE = 2
ROOT = Path(__file__).resolve().parents[1] / "assets" / "seeds"


def gradient(draw: ImageDraw.ImageDraw, top: tuple[int, int, int], bottom: tuple[int, int, int]) -> None:
    for y in range(HEIGHT * SCALE):
        t = y / (HEIGHT * SCALE - 1)
        color = tuple(round(top[i] * (1 - t) + bottom[i] * t) for i in range(3))
        draw.line((0, y, WIDTH * SCALE, y), fill=color)


def poly(draw: ImageDraw.ImageDraw, points, fill, outline=None, width=1) -> None:
    points = [(int(x * SCALE), int(y * SCALE)) for x, y in points]
    draw.polygon(points, fill=fill)
    if outline:
        draw.line(points + [points[0]], fill=outline, width=width * SCALE, joint="curve")


def line(draw: ImageDraw.ImageDraw, points, fill, width=1) -> None:
    draw.line([(int(x * SCALE), int(y * SCALE)) for x, y in points], fill=fill, width=width * SCALE, joint="curve")


def floating_ruins() -> Image.Image:
    image = Image.new("RGB", (WIDTH * SCALE, HEIGHT * SCALE))
    draw = ImageDraw.Draw(image)
    gradient(draw, (17, 37, 82), (126, 190, 211))
    # Moonlit cloud bands and distant islands.
    for i in range(7):
        y = 92 + i * 22
        draw.ellipse(((-100 + i * 47) * SCALE, y * SCALE, (320 + i * 47) * SCALE, (y + 34) * SCALE), fill=(112, 176, 202))
    poly(draw, [(0, 335), (116, 286), (238, 306), (357, 265), (505, 311), (642, 279), (832, 321), (832, 480), (0, 480)], (23, 47, 70))
    # Suspended rune-islands.
    islands = [((110, 250), 70, (55, 87, 98)), ((375, 205), 92, (62, 91, 96)), ((668, 254), 76, (46, 77, 89))]
    for (cx, cy), radius, color in islands:
        poly(draw, [(cx - radius, cy), (cx - radius * .55, cy - 24), (cx + radius * .52, cy - 18), (cx + radius, cy + 4),
                    (cx + radius * .35, cy + 24), (cx - radius * .55, cy + 20)], color, (111, 157, 167), 2)
        poly(draw, [(cx - radius * .55, cy + 20), (cx + radius * .35, cy + 24), (cx + radius * .08, cy + 72), (cx - radius * .25, cy + 49)], (35, 57, 69))
        for j in range(3):
            line(draw, [(cx - radius * .45 + j * radius * .35, cy - 6), (cx - radius * .22 + j * radius * .35, cy + 10)], (135, 225, 216), 2)
    # Central ancient arch and rune glow.
    poly(draw, [(322, 251), (337, 135), (361, 116), (383, 135), (399, 251)], (75, 102, 108), (179, 210, 203), 2)
    draw.ellipse((347 * SCALE, 152 * SCALE, 376 * SCALE, 199 * SCALE), fill=(28, 226, 218), outline=(198, 255, 241), width=2 * SCALE)
    line(draw, [(359, 216), (359, 154)], (203, 255, 240), 2)
    # Foreground skiff rails.
    poly(draw, [(0, 480), (178, 480), (311, 373), (270, 352), (122, 405)], (18, 26, 43), (69, 166, 180), 3)
    poly(draw, [(832, 480), (654, 480), (521, 373), (562, 352), (710, 405)], (18, 26, 43), (69, 166, 180), 3)
    line(draw, [(245, 480), (342, 365), (416, 351), (490, 365), (587, 480)], (115, 239, 222), 2)
    return image.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)


def molten_canyon() -> Image.Image:
    image = Image.new("RGB", (WIDTH * SCALE, HEIGHT * SCALE))
    draw = ImageDraw.Draw(image)
    gradient(draw, (41, 12, 24), (235, 88, 25))
    # Ember-speckled smoky sky.
    for i in range(90):
        x = (i * 97 + 31) % WIDTH
        y = (i * 53 + 17) % 270
        r = 1 + i % 3
        draw.ellipse(((x-r) * SCALE, (y-r) * SCALE, (x+r) * SCALE, (y+r) * SCALE), fill=(255, 176 + i % 60, 68))
    # Canyon walls converge to a bridge at the horizon.
    poly(draw, [(0, 104), (180, 151), (292, 263), (328, 480), (0, 480)], (75, 25, 27), (191, 63, 28), 3)
    poly(draw, [(832, 98), (658, 151), (536, 263), (500, 480), (832, 480)], (61, 20, 27), (183, 56, 26), 3)
    for x in range(25, 270, 46):
        line(draw, [(x, 135 + (x % 3) * 9), (x + 70, 410)], (142, 45, 29), 3)
    for x in range(565, 820, 46):
        line(draw, [(x, 135 + (x % 3) * 9), (x - 70, 410)], (135, 41, 28), 3)
    # Lava river, cooled banks and crystal fissures.
    poly(draw, [(0, 480), (253, 420), (370, 329), (454, 329), (578, 420), (832, 480)], (255, 76, 13), (255, 183, 42), 4)
    poly(draw, [(0, 480), (255, 430), (320, 380), (388, 401), (290, 480)], (29, 27, 32), (122, 50, 33), 2)
    poly(draw, [(832, 480), (577, 430), (512, 380), (444, 401), (542, 480)], (25, 24, 31), (115, 48, 31), 2)
    # Obsidian monolith and aether portal.
    poly(draw, [(374, 332), (381, 176), (409, 141), (437, 176), (447, 332)], (23, 27, 39), (255, 113, 38), 3)
    draw.ellipse((391 * SCALE, 188 * SCALE, 430 * SCALE, 257 * SCALE), fill=(72, 213, 255), outline=(198, 245, 255), width=3 * SCALE)
    line(draw, [(410, 186), (410, 260)], (218, 255, 255), 2)
    # Heat haze.
    haze = Image.new("RGBA", image.size, (0, 0, 0, 0))
    hd = ImageDraw.Draw(haze)
    for y in range(310, 470, 24):
        hd.arc((230 * SCALE, y * SCALE, 602 * SCALE, (y + 30) * SCALE), 180, 360, fill=(255, 209, 116, 70), width=2 * SCALE)
    image = Image.alpha_composite(image.convert("RGBA"), haze.filter(ImageFilter.GaussianBlur(2 * SCALE))).convert("RGB")
    return image.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)


def aether_citadel() -> Image.Image:
    image = Image.new("RGB", (WIDTH * SCALE, HEIGHT * SCALE))
    draw = ImageDraw.Draw(image)
    gradient(draw, (10, 20, 62), (111, 61, 143))
    # Stars and aurora.
    for i in range(110):
        x = (i * 149 + 11) % WIDTH
        y = (i * 71 + 23) % 235
        r = 1 if i % 4 else 2
        draw.ellipse(((x-r) * SCALE, (y-r) * SCALE, (x+r) * SCALE, (y+r) * SCALE), fill=(175, 220, 255))
    for band in range(4):
        pts = []
        for x in range(0, WIDTH + 16, 16):
            y = 110 + band * 25 + 16 * math.sin(x / 88 + band)
            pts.append((x, y))
        line(draw, pts, (74, 205, 232), 3)
    # Citadel towers and luminous buttresses.
    poly(draw, [(0, 480), (84, 350), (176, 324), (226, 357), (271, 290), (338, 273), (388, 310),
                (430, 235), (494, 273), (546, 310), (605, 268), (675, 304), (747, 331), (832, 360), (832, 480)],
         (24, 24, 57), (115, 121, 217), 3)
    towers = [(155, 201, 47), (319, 165, 58), (430, 107, 73), (548, 179, 54), (693, 209, 42)]
    for cx, top, radius in towers:
        base = 390 if cx != 430 else 365
        poly(draw, [(cx-radius, base), (cx-radius*.72, top+45), (cx, top), (cx+radius*.72, top+45), (cx+radius, base)],
             (37, 39, 84), (170, 157, 247), 2)
        line(draw, [(cx, top + 5), (cx, base)], (108, 244, 255), 2)
        draw.ellipse(((cx-11) * SCALE, (top+40) * SCALE, (cx+11) * SCALE, (top+70) * SCALE), fill=(92, 241, 255), outline=(229, 255, 255), width=2 * SCALE)
    # Central aether gate.
    draw.ellipse((350 * SCALE, 207 * SCALE, 493 * SCALE, 388 * SCALE), outline=(166, 255, 250), width=5 * SCALE)
    draw.ellipse((370 * SCALE, 226 * SCALE, 473 * SCALE, 369 * SCALE), fill=(38, 201, 215), outline=(212, 255, 255), width=3 * SCALE)
    # Cockpit rails and glowing rune deck.
    poly(draw, [(0, 480), (183, 480), (323, 392), (354, 368), (288, 480)], (13, 18, 42), (72, 191, 222), 3)
    poly(draw, [(832, 480), (649, 480), (509, 392), (478, 368), (544, 480)], (13, 18, 42), (72, 191, 222), 3)
    for x in (348, 382, 416, 450, 484):
        line(draw, [(x, 477), (416, 405)], (125, 240, 255), 2)
    return image.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)


def main() -> None:
    ROOT.mkdir(parents=True, exist_ok=True)
    stages = {"stage1_floating_ruins": floating_ruins(), "stage2_molten_canyon": molten_canyon(), "stage3_aether_citadel": aether_citadel()}
    for name, image in stages.items():
        path = ROOT / f"{name}.png"
        image.save(path, format="PNG", optimize=True)
        print(f"{path} {image.size} {path.stat().st_size} bytes")


if __name__ == "__main__":
    main()
