"""Generate simple music note icons for the Chrome extension."""
from PIL import Image, ImageDraw
import os

OUT_DIR = r"D:\temp\opencode\music-sync\icons"
SIZES = [16, 48, 128]
GREEN = (29, 185, 84)  # Spotify green
DARK = (18, 18, 18)    # Background
WHITE = (255, 255, 255)


def make_icon(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), DARK + (0,))
    d = ImageDraw.Draw(img)

    # Draw rounded square background
    radius = int(size * 0.22)
    d.rounded_rectangle([(0, 0), (size - 1, size - 1)], radius=radius, fill=GREEN)

    # Draw two eighth notes (♪ ♫) — simple, bold, white
    # We use a Bezier-style path made of filled shapes.
    s = size / 128.0  # scale factor (base design at 128)

    # Note 1 (left, lower)
    # Head (filled ellipse) + stem + flag
    head_w = 22 * s
    head_h = 16 * s
    cx1, cy1 = 44 * s, 86 * s
    d.ellipse(
        [(cx1 - head_w / 2, cy1 - head_h / 2), (cx1 + head_w / 2, cy1 + head_h / 2)],
        fill=WHITE,
    )
    # Stem
    stem_x = cx1 + head_w / 2 - 2 * s
    stem_top = 30 * s
    stem_bot = cy1
    stem_w = 4 * s
    d.rectangle([(stem_x - stem_w / 2, stem_top), (stem_x + stem_w / 2, stem_bot)], fill=WHITE)
    # Flag
    flag = [
        (stem_x + stem_w / 2, stem_top),
        (stem_x + stem_w / 2 + 22 * s, stem_top + 18 * s),
        (stem_x + stem_w / 2 + 18 * s, stem_top + 36 * s),
        (stem_x + stem_w / 2, stem_top + 24 * s),
    ]
    d.polygon(flag, fill=WHITE)

    # Note 2 (right, higher)
    cx2, cy2 = 86 * s, 70 * s
    d.ellipse(
        [(cx2 - head_w / 2, cy2 - head_h / 2), (cx2 + head_w / 2, cy2 + head_h / 2)],
        fill=WHITE,
    )
    stem_x2 = cx2 + head_w / 2 - 2 * s
    stem_top2 = 14 * s
    stem_bot2 = cy2
    d.rectangle(
        [(stem_x2 - stem_w / 2, stem_top2), (stem_x2 + stem_w / 2, stem_bot2)], fill=WHITE
    )
    flag2 = [
        (stem_x2 + stem_w / 2, stem_top2),
        (stem_x2 + stem_w / 2 + 22 * s, stem_top2 + 18 * s),
        (stem_x2 + stem_w / 2 + 18 * s, stem_top2 + 36 * s),
        (stem_x2 + stem_w / 2, stem_top2 + 24 * s),
    ]
    d.polygon(flag2, fill=WHITE)

    return img


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for sz in SIZES:
        out = os.path.join(OUT_DIR, f"icon{sz}.png")
        img = make_icon(sz)
        img.save(out, "PNG")
        print(f"Wrote {out} ({img.size})")


if __name__ == "__main__":
    main()
