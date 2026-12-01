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

# 0) màu xanh chủ đạo của logo: màu xanh dương xuất hiện nhiều nhất
from collections import Counter, deque
cnt = Counter()
for y in range(0, H, 4):
    for x in range(0, W, 4):
        r, g, b_, a = px[x, y]
        if a > 250 and b_ > r + 60 and b_ > 120: cnt[(r // 8 * 8, g // 8 * 8, b_ // 8 * 8)] += 1
bg = tuple(min(255, c + 4) for c in cnt.most_common(1)[0][0]) if cnt else (26, 115, 232)
hexbg = '#%02x%02x%02x' % bg

# 1) nền ngoài (trắng/xám nhạt/trong suốt nối với mép ảnh) → trong suốt
is_bg = lambda p: p[3] < 20 or (min(p[:3]) > 200 and max(p[:3]) - min(p[:3]) < 30)
seen = bytearray(W * H); q = deque()
for x in range(W): q.extend(((x, 0), (x, H - 1)))
for y in range(H): q.extend(((0, y), (W - 1, y)))
bgmask = bytearray(W * H)
while q:
    x, y = q.popleft(); i = y * W + x
    if seen[i]: continue
    seen[i] = 1
    if not is_bg(px[x, y]): continue
    bgmask[i] = 1
    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
        if 0 <= nx < W and 0 <= ny < H and not seen[ny * W + nx]: q.append((nx, ny))
# 2) mép khử răng cưa, không viền trắng: pixel trong dải 3px quanh nền được coi là pha trộn
#    p = a*xanh + (1-a)*trắng → a theo kênh khác biệt lớn nhất, màu đặt lại = xanh
ch = max(range(3), key=lambda k: 255 - bg[k])
band = set()
for y in range(H):
    for x in range(W):
        if bgmask[y * W + x]:
            px[x, y] = (bg[0], bg[1], bg[2], 0)
            continue
        near = False
        for dy in (-3, -2, -1, 0, 1, 2, 3):
            yy = y + dy
            if 0 <= yy < H:
                row = yy * W
                if any(0 <= x + dx < W and bgmask[row + x + dx] for dx in (-3, -2, -1, 0, 1, 2, 3)): near = True; break
        if near:
            p = px[x, y]
            a = max(0.0, min(1.0, (255 - p[ch]) / max(1, 255 - bg[ch])))
            if a < 0.98:
                col = bg if a < 0.05 else tuple(max(0, min(255, int(round((p[k] - (1 - a) * 255) / a)))) for k in range(3))
                px[x, y] = (col[0], col[1], col[2], int(round(a * p[3])))

# 3) cắt sát hình vuông bo xanh, đưa về vuông
bbox = im.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
logo = im.crop(bbox)
s = max(logo.size)
sq = Image.new('RGBA', (s, s), bg + (0,)); sq.paste(logo, ((s - logo.width) // 2, (s - logo.height) // 2))
master = os.environ.get('PICHAT_LOGO_MASTER')
if master: sq.save(master, optimize=True)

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
