"""Sinh biểu tượng cho app Windows từ logo PiChat: khay (xanh/vàng/đỏ + khung trống để nháy), overlay taskbar có số, icon.ico."""
from PIL import Image, ImageDraw, ImageFont
import os
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..')
SRC = os.path.join(ROOT, '..', 'qa-shots', 'logo-clean.png')
FALLBACK = os.path.join(ROOT, '..', 'web', 'public', 'icons', 'icon-512.png')
COL = {'red': (229, 57, 53, 255), 'yellow': (251, 192, 45, 255), 'green': (67, 160, 71, 255)}
A = os.path.join(ROOT, 'assets'); os.makedirs(A, exist_ok=True)
logo = Image.open(SRC if os.path.exists(SRC) else FALLBACK).convert('RGBA')
def font(sz):
    for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf']:
        if os.path.exists(f): return ImageFont.truetype(f, sz)
    return ImageFont.load_default()
def tray(level, size):
    big = 256; im = logo.resize((big, big), Image.LANCZOS); d = ImageDraw.Draw(im)
    if level:
        r = 62; cx = cy = big - r - 4
        d.ellipse((cx - r - 14, cy - r - 14, cx + r + 14, cy + r + 14), fill=(255, 255, 255, 255))
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=COL[level])
    return im.resize((size, size), Image.LANCZOS)
for lv in ['green', 'yellow', 'red', None]:
    name = 'tray-' + (lv or 'plain')
    tray(lv, 16).save(os.path.join(A, name + '.png')); tray(lv, 32).save(os.path.join(A, name + '@2x.png'))
blank = Image.new('RGBA', (16, 16), (0, 0, 0, 0)); blank.save(os.path.join(A, 'tray-blank.png')); Image.new('RGBA', (32, 32), (0, 0, 0, 0)).save(os.path.join(A, 'tray-blank@2x.png'))
def overlay(level, label, size):
    big = 64; im = Image.new('RGBA', (big, big), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.ellipse((0, 0, big - 1, big - 1), fill=(255, 255, 255, 255)); d.ellipse((4, 4, big - 5, big - 5), fill=COL[level])
    if label:
        f = font(40 if len(label) == 1 else 30)
        d.text((big / 2, big / 2 + 1), label, fill=(62, 47, 0, 255) if level == 'yellow' else (255, 255, 255, 255), font=f, anchor='mm')
    return im.resize((size, size), Image.LANCZOS)
for lv in ['yellow', 'red']:
    for n in list(range(1, 10)) + ['9p']:
        lab = '9+' if n == '9p' else str(n)
        overlay(lv, lab, 16).save(os.path.join(A, f'overlay-{lv}-{n}.png')); overlay(lv, lab, 32).save(os.path.join(A, f'overlay-{lv}-{n}@2x.png'))
logo.resize((256, 256), Image.LANCZOS).save(os.path.join(ROOT, 'build', 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
logo.resize((512, 512), Image.LANCZOS).save(os.path.join(ROOT, 'build', 'icon.png'))
logo.resize((256, 256), Image.LANCZOS).save(os.path.join(A, 'app.png'))
print('ok', len(os.listdir(A)))
