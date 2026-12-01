#!/usr/bin/env python3
"""Sinh bộ icon PiChat từ logo gốc (PNG vuông, có thể có viền trắng).
Dùng: python3 scripts/gen-icons.py ../brand/logo-source.png
- Cắt viền trắng ngoài, biến phần trắng nối với mép (góc bo) thành trong suốt → icon "any"
- maskable-512: logo ~80% vùng an toàn trên nền xanh lấy mẫu từ chính logo
- favicon 16/32 + favicon.ico, apple-touch-icon 180, icon 192/512, brand/theme-color.txt
"""
import sys, json, os
from PIL import Image, ImageDraw

src = sys.argv[1]
out = os.path.join(os.path.dirname(__file__), '..', 'public', 'icons')
os.makedirs(out, exist_ok=True)
im = Image.open(src).convert('RGBA')
W, H = im.size
px = im.load()
near_white = lambda p: p[3] < 20 or (p[0] > 235 and p[1] > 235 and p[2] > 235)

# 1) flood-fill trắng/trong suốt nối với mép ảnh → trong suốt
from collections import deque
seen = bytearray(W * H); q = deque()
for x in range(W):
    q.append((x, 0)); q.append((x, H - 1))
for y in range(H):
    q.append((0, y)); q.append((W - 1, y))
while q:
    x, y = q.popleft()
    i = y * W + x
    if seen[i]: continue
    seen[i] = 1
    if not near_white(px[x, y]): continue
    px[x, y] = (255, 255, 255, 0)
    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
        if 0 <= nx < W and 0 <= ny < H and not seen[ny * W + nx]: q.append((nx, ny))
# khử răng cưa mép: pixel gần trắng sát vùng trong suốt → giảm alpha theo độ trắng
alpha = im.getchannel('A')
im.putalpha(alpha)

# 2) cắt sát nội dung, đưa về vuông
bbox = im.getchannel('A').point(lambda a: 255 if a > 10 else 0).getbbox()
logo = im.crop(bbox)
s = max(logo.size)
sq = Image.new('RGBA', (s, s), (0, 0, 0, 0)); sq.paste(logo, ((s - logo.width) // 2, (s - logo.height) // 2))

# 3) màu nền: lấy mẫu dải trên-trái bên trong logo (thân xanh), bỏ pixel trong suốt/trắng
samples = []
for fx in (0.12, 0.2, 0.5, 0.8, 0.88):
    for fy in (0.1, 0.14, 0.86, 0.9):
        p = sq.getpixel((int(s * fx), int(s * fy)))
        if p[3] > 250 and not near_white(p): samples.append(p[:3])
samples.sort(key=lambda c: c[2] - c[0], reverse=True)  # ưu tiên màu xanh dương nhất
bg = samples[len(samples) // 4] if samples else (26, 115, 232)
hexbg = '#%02x%02x%02x' % bg

def save(img, size, name):
    img.resize((size, size), Image.LANCZOS).save(os.path.join(out, name), optimize=True)
for size, name in ((16, 'favicon-16.png'), (32, 'favicon-32.png'), (192, 'icon-192.png'), (512, 'icon-512.png')):
    save(sq, size, name)
# apple-touch: iOS không hỗ trợ trong suốt → nền màu logo, logo phủ kín
apple = Image.new('RGBA', (s, s), bg + (255,)); apple.alpha_composite(sq); save(apple.convert('RGB'), 180, 'apple-touch-icon.png')
# maskable: logo 80% trên nền xanh
M = 1024; mask = Image.new('RGBA', (M, M), bg + (255,))
inner = sq.resize((int(M * 0.8), int(M * 0.8)), Image.LANCZOS); mask.alpha_composite(inner, ((M - inner.width) // 2, (M - inner.height) // 2))
save(mask.convert('RGB'), 512, 'maskable-512.png')
sq.resize((64, 64), Image.LANCZOS).save(os.path.join(out, '..', 'favicon.ico'), sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
# cập nhật theme-color trong manifest + index.html
root = os.path.join(os.path.dirname(__file__), '..')
mf = os.path.join(root, 'public', 'manifest.webmanifest'); m = json.load(open(mf, encoding='utf-8')); m['theme_color'] = hexbg; json.dump(m, open(mf, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
ix = os.path.join(root, 'index.html'); t = open(ix, encoding='utf-8').read()
import re; t = re.sub(r'<meta name="theme-color" content="[^"]*"', f'<meta name="theme-color" content="{hexbg}"', t); open(ix, 'w', encoding='utf-8').write(t)
print(json.dumps({'trimmed_bbox': bbox, 'theme_color': hexbg}))
