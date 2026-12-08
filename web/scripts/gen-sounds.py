"""Sinh âm báo PiChat (tự tổng hợp, không bản quyền) → web/public/sounds/*.wav (22.05 kHz, mono, 16-bit)."""
import math, struct, wave, os, random
SR = 22050
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'sounds')
def env(t, a, d, total):
    if t < a: return t / a
    return max(0.0, math.exp(-(t - a) / d)) if t < total else 0.0
def note(buf, start, freq, dur, amp=0.5, shape='sine', a=0.005, d=None, harm=(1.0,)):
    d = d or dur / 3
    s0 = int(start * SR)
    for i in range(int(dur * SR)):
        t = i / SR
        v = 0.0
        for k, h in enumerate(harm, 1):
            ph = 2 * math.pi * freq * k * t
            v += h * (math.sin(ph) if shape == 'sine' else (1 if math.sin(ph) > 0 else -1) * 0.6 if shape == 'square' else 2 / math.pi * math.asin(math.sin(ph)))
        idx = s0 + i
        if idx >= len(buf): break
        buf[idx] += amp * env(t, a, d, dur) * v
def save(name, buf):
    peak = max(1e-9, max(abs(x) for x in buf)); g = 0.85 / peak
    with wave.open(os.path.join(OUT, name + '.wav'), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, x * g)) * 32767)) for x in buf))
def mk(sec): return [0.0] * int(sec * SR)
# Tin thường
b = mk(0.6); note(b, 0, 1318.5, 0.5, harm=(1, .3, .1), d=0.12); save('ting', b)
b = mk(0.25); 
for i in range(int(0.12 * SR)):
    t = i / SR; f = 400 + 900 * (t / 0.12); b[i] += 0.8 * math.sin(2 * math.pi * f * t) * math.exp(-t / 0.04)
save('pop', b)
b = mk(0.5)
for i in range(int(0.35 * SR)):
    t = i / SR; f = 900 * math.exp(-t * 6) + 500; b[i] += math.sin(2 * math.pi * f * t) * math.exp(-t / 0.08)
save('giot-nuoc', b)
b = mk(1.3)
for j, f in enumerate([1046.5, 1318.5, 1568, 2093]): note(b, j * 0.11, f, 1.0, 0.35, harm=(1, .5, .2), d=0.3)
save('chuong-gio', b)
b = mk(0.7); note(b, 0, 659.25, 0.35, 0.5, 'tri', d=0.1); note(b, 0.16, 987.77, 0.5, 0.5, 'tri', d=0.14); save('hai-not', b)
# Tin gấp
b = mk(1.0)
for k in range(3):
    for i in range(int(0.22 * SR)):
        t = i / SR; f = 880 + 600 * (t / 0.22); idx = int((k * 0.3) * SR) + i
        b[idx] += 0.6 * (1 if math.sin(2 * math.pi * f * t) > 0 else -1) * min(1, t / 0.01) * min(1, (0.22 - t) / 0.02)
save('bao-dong', b)
b = mk(0.9)
for k in range(5): note(b, k * 0.15, 1760 if k % 2 == 0 else 1396.9, 0.12, 0.5, 'square', d=0.05)
save('don-dap', b)
b = mk(1.0); note(b, 0, 740, 0.4, 0.5, 'tri', a=0.02, d=0.5, harm=(1, .4)); note(b, 0.45, 587.3, 0.5, 0.5, 'tri', a=0.02, d=0.5, harm=(1, .4)); save('coi', b)
b = mk(1.2)
for k in range(2):
    for j, f in enumerate([1568, 1975.5, 2349.3]): note(b, k * 0.5 + j * 0.08, f, 0.35, 0.4, harm=(1, .6, .3), d=0.1)
save('chuong-gap', b)
# Cuộc gọi
b = mk(2.2)
for k in range(2):
    for i in range(int(0.8 * SR)):
        t = i / SR; idx = int(k * 1.1 * SR) + i
        b[idx] += 0.45 * (math.sin(2 * math.pi * 440 * t) + math.sin(2 * math.pi * 480 * t)) * (1 if math.sin(2 * math.pi * 20 * t) > -0.2 else 0.2)
save('reo-co-dien', b)
b = mk(1.8)
for j, f in enumerate([523.25, 659.25, 783.99, 1046.5, 783.99, 659.25]): note(b, j * 0.2, f, 0.5, 0.5, harm=(1, .25, .1), d=0.15)
save('marimba', b)
print('ok', sorted(os.listdir(OUT)))
