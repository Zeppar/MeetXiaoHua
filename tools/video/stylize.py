"""全家福背景：把 P 掉猫的老照片做成小屋那种手绘风（全尺寸 1080×1920，不拉伸小图）。
做法和 scripts/make-room-backhill.py 一样：Kuwahara 滤镜 + 往小屋配色靠。
用法：python tools/video/stylize.py
"""
import os
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(REPO, 'video-drafts', '空镜', '老照片_去掉猫.png')
OUT = os.path.join(HERE, 'build', 'family-bg.jpg')


def kuwahara(a, r):
    out = np.zeros_like(a)
    best = np.full(a.shape[:2], np.inf)
    lum = a @ np.array([0.299, 0.587, 0.114])
    k = r + 1
    h = r // 2
    mean = np.stack([ndimage.uniform_filter(a[..., c], k, mode='nearest') for c in range(3)], -1)
    lm = ndimage.uniform_filter(lum, k, mode='nearest')
    var = ndimage.uniform_filter(lum * lum, k, mode='nearest') - lm * lm
    for dy in (-h, h):
        for dx in (-h, h):
            v = np.roll(var, (-dy, -dx), (0, 1))
            mm = np.roll(mean, (-dy, -dx), (0, 1))
            pick = v < best
            best[pick] = v[pick]
            out[pick] = mm[pick]
    return out


im = Image.open(SRC).convert('RGB').resize((1080, 1920), Image.LANCZOS)
a = np.pad(np.asarray(im, dtype=np.float64), ((10, 10), (10, 10), (0, 0)), mode='reflect')
a = kuwahara(a, 6)
a = kuwahara(a, 6)[10:-10, 10:-10]
a = np.stack([ndimage.gaussian_filter(a[..., c], 0.9) for c in range(3)], -1)
gray = (a @ np.array([0.299, 0.587, 0.114]))[..., None]
a = gray + (a - gray) * 1.18
a = 255 * (np.clip(a, 0, 255) / 255) ** 0.8
a[..., 0] *= 1.03
a[..., 2] *= 0.96
a = a * 0.86 + np.array([255, 250, 240]) * 0.14
os.makedirs(os.path.dirname(OUT), exist_ok=True)
Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(OUT, quality=88)
print('  全家福背景 →', OUT)
