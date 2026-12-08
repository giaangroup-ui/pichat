# Ảnh minh hoạ khay hệ thống Windows: ghép các biểu tượng thật trong desktop/assets (xanh / vàng / đỏ / khung nháy trống + biểu tượng phủ taskbar).
from PIL import Image, ImageDraw, ImageFont
import os
A = os.path.join(os.path.dirname(__file__), '..', 'assets')
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'qa-shots', 'desktop-tray-states.png')
def font(sz):
    for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf']:
        if os.path.exists(f): return ImageFont.truetype(f, sz)
    return ImageFont.load_default()
F, FB = font(15), font(18)
cards = [('tray-green@2x', None, 'Xanh — bình an', 'không có tin chưa đọc'), ('tray-yellow@2x', 'overlay-yellow-3@2x', 'Vàng — tin thường', 'nháy 550 ms'),
         ('tray-red@2x', 'overlay-red-2@2x', 'Đỏ — gấp', 'nháy nhanh 300 ms'), ('tray-blank@2x', None, 'Khung nháy (trống)', 'xen kẽ với logo')]
W, H = 4 * 230 + 40, 330
im = Image.new('RGB', (W, H), '#f3f3f3'); d = ImageDraw.Draw(im)
d.text((20, 14), 'PiChat cho Windows — biểu tượng khay hệ thống (ảnh thật từ desktop/assets)', fill='#111', font=FB)
app = Image.open(os.path.join(A, 'app.png')).convert('RGBA').resize((48, 48))
for i, (tray, ov, t1, t2) in enumerate(cards):
    x = 20 + i * 230; y = 50
    d.rounded_rectangle((x, y, x + 210, y + 260), 12, fill='#ffffff', outline='#ddd')
    bar = Image.new('RGBA', (190, 48), (32, 32, 32, 255)); ti = Image.open(os.path.join(A, tray + '.png')).convert('RGBA')
    big = ti.resize((96, 96), Image.LANCZOS)
    chk = Image.new('RGBA', (110, 110), (255, 255, 255, 255)); cd = ImageDraw.Draw(chk)
    for yy in range(0, 110, 10):
        for xx in range(0, 110, 10):
            if (xx + yy) // 10 % 2: cd.rectangle((xx, yy, xx + 9, yy + 9), fill=(230, 230, 230, 255))
    chk.alpha_composite(big, (7, 7)); im.paste(chk.convert('RGB'), (x + 50, y + 12))
    small = ti.resize((32, 32), Image.LANCZOS); bar.alpha_composite(small, (150, 8))
    a2 = app.copy()
    if ov: o = Image.open(os.path.join(A, ov + '.png')).convert('RGBA').resize((26, 26), Image.LANCZOS); a2.alpha_composite(o, (22, 22))
    bar.alpha_composite(a2.resize((40, 40), Image.LANCZOS), (10, 4))
    im.paste(bar.convert('RGB'), (x + 10, y + 135))
    d.text((x + 14, y + 190), t1, fill='#111', font=FB); d.text((x + 14, y + 218), t2, fill='#555', font=F)
    d.text((x + 12, y + 122), 'taskbar', fill='#888', font=font(11)); d.text((x + 160, y + 122), 'khay', fill='#888', font=font(11))
im.save(OUT); print(OUT)
