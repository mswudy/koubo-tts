"""生成应用图标 build/icon.ico（多尺寸）"""
from PIL import Image, ImageDraw

S = 256
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

# 垂直渐变底色
grad = Image.new("RGB", (1, S))
top = (111, 140, 255)
bot = (143, 107, 255)
for y in range(S):
    t = y / (S - 1)
    grad.putpixel((0, y), tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3)))
grad = grad.resize((S, S))

mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=58, fill=255)
img.paste(grad, (0, 0), mask)

d = ImageDraw.Draw(img)
bars = [0.44, 0.62, 0.80, 0.62, 0.44]
w = 14
gap = 10
total = len(bars) * w + (len(bars) - 1) * gap
x0 = (S - total) // 2
cy = S // 2
for i, h in enumerate(bars):
    bh = int(S * h * 0.52)
    x = x0 + i * (w + gap)
    d.rounded_rectangle([x, cy - bh // 2, x + w - 1, cy + bh // 2], radius=7, fill=(255, 255, 255, 255))

img.save("build/icon.png")
img.save("build/icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
img.resize((512, 512), Image.LANCZOS).save("web/icon.png")
print("icon ok")
