"""生成全套图标：程序图标、favicon、快捷方式图标
小尺寸单独简化绘制（3 根粗波纹），避免 16px 糊成一团
"""
from PIL import Image, ImageDraw
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOP = (111, 140, 255)
BOT = (143, 107, 255)


def gradient(size, radius_ratio=0.22):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    grad = Image.new("RGB", (1, size))
    for y in range(size):
        t = y / max(1, size - 1)
        grad.putpixel((0, y), tuple(int(TOP[i] + (BOT[i] - TOP[i]) * t) for i in range(3)))
    grad = grad.resize((size, size))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size - 1, size - 1], radius=max(2, int(size * radius_ratio)), fill=255
    )
    img.paste(grad, (0, 0), mask)
    return img


def draw_bars(img, heights, bar_w_ratio=0.10, gap_ratio=0.055):
    size = img.size[0]
    d = ImageDraw.Draw(img)
    n = len(heights)
    w = max(1, int(size * bar_w_ratio))
    gap = max(1, int(size * gap_ratio))
    total = n * w + (n - 1) * gap
    x0 = (size - total) // 2
    cy = size // 2
    r = max(1, w // 2)
    for i, h in enumerate(heights):
        bh = max(2, int(size * h * 0.52))
        x = x0 + i * (w + gap)
        d.rounded_rectangle([x, cy - bh // 2, x + w - 1, cy + bh // 2], radius=r, fill=(255, 255, 255, 255))


def make(size):
    img = gradient(size)
    if size <= 20:
        # 小尺寸：3 根粗波纹
        draw_bars(img, [0.55, 0.95, 0.55], bar_w_ratio=0.13, gap_ratio=0.065)
    elif size <= 40:
        draw_bars(img, [0.5, 0.75, 1.0, 0.75, 0.5], bar_w_ratio=0.11, gap_ratio=0.06)
    else:
        draw_bars(img, [0.44, 0.62, 0.80, 0.62, 0.44], bar_w_ratio=0.10, gap_ratio=0.055)
    return img


sizes = [16, 24, 32, 48, 64, 128, 256]
frames = {s: make(s) for s in sizes}

# 程序图标（多尺寸 ico）
frames[256].save(os.path.join(ROOT, "build", "icon.ico"), sizes=[(s, s) for s in sizes])
frames[256].save(os.path.join(ROOT, "build", "icon.png"))
make(512).save(os.path.join(ROOT, "build", "icon-512.png"))

# favicon（16/32/48）
os.makedirs(os.path.join(ROOT, "web"), exist_ok=True)
frames[32].save(os.path.join(ROOT, "web", "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)])
frames[256].save(os.path.join(ROOT, "web", "favicon-256.png"))
frames[32].save(os.path.join(ROOT, "web", "icon.png"))

# 快捷方式用图标（独立文件，路径短）
frames[256].save(os.path.join(ROOT, "build", "logo.ico"), sizes=[(s, s) for s in sizes])

print("icons ok:", sizes)
