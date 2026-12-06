# Draws the app icons (a speech bubble with a heart). Run: python3 scripts/make-icons.py   (needs Pillow)
import math
from PIL import Image, ImageDraw

def draw(size, maskable=False):
    S = 4 * size
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    # background gradient (warm teal)
    bg = Image.new("RGBA", (S, S))
    px = bg.load()
    for y in range(S):
        for x in range(S):
            t = (x + y) / (2 * S)
            px[x, y] = (int(63 - 25 * t), int(160 - 40 * t), int(148 - 30 * t), 255)
    if maskable or size == 180:
        img = bg  # full bleed: iOS/Android round the corners themselves
    else:
        mask = Image.new("L", (S, S), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=255)
        img.paste(bg, (0, 0), mask)
    d = ImageDraw.Draw(img)
    k = 0.70 if maskable else 0.82  # keep the art inside the safe zone for maskable icons
    cx, cy = S / 2, S / 2 - S * 0.02
    w, h = S * 0.56 * k / 0.82, S * 0.44 * k / 0.82
    box = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]
    d.rounded_rectangle(box, radius=h * 0.38, fill=(255, 255, 255, 255))
    # tail
    tx = cx - w * 0.22
    d.polygon([(tx, box[3] - 4), (tx - w * 0.05, box[3] + h * 0.28), (tx + w * 0.16, box[3] - 4)], fill=(255, 255, 255, 255))
    # heart
    hr = h * 0.2
    hx, hy = cx, cy - h * 0.02
    col = (232, 98, 98, 255)
    d.ellipse([hx - hr * 1.05, hy - hr * 1.05, hx, hy + hr * 0.0 - hr * 0.05 + hr * 0.0], fill=col)
    d.ellipse([hx, hy - hr * 1.05, hx + hr * 1.05, hy - hr * 0.0], fill=col)
    d.polygon([(hx - hr * 1.0, hy - hr * 0.35), (hx + hr * 1.0, hy - hr * 0.35), (hx, hy + hr * 1.15)], fill=col)
    return img.resize((size, size), Image.LANCZOS)

import os
os.makedirs("icons", exist_ok=True)
draw(180).convert("RGB").save("icons/apple-touch-icon.png")
draw(192).save("icons/icon-192.png")
draw(512).save("icons/icon-512.png")
draw(512, maskable=True).convert("RGB").save("icons/icon-maskable-512.png")
print("icons written")
