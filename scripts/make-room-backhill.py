"""把 mountain.jpg（后山实拍）做成小屋背景：裁出小路那段 → 去掉照片里的三只猫 → 手绘风 → 压缩
只用 Pillow / numpy / scipy，不调外部接口。
用法：python scripts/make-room-backhill.py miniprogram/assets/art/mountain.jpg miniprogram/assets/art/room-backhill.jpg
"""
import sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

src, out = sys.argv[1], sys.argv[2]
im = np.asarray(Image.open(src).convert("RGB"), dtype=np.float64)

# ---- 1) 在原图上去猫：用正下方一段纯泥路盖上去，再按边缘一圈对齐颜色、羽化 ----
mask_img = Image.new("L", (im.shape[1], im.shape[0]), 0)
d = ImageDraw.Draw(mask_img)
# 三只猫 + 被猫挡掉一半的食盒、玩具鱼（只剩半截看着乱）
for box in [(348, 1132, 420, 1250), (398, 1130, 568, 1258), (456, 1234, 538, 1372), (408, 1318, 578, 1452), (378, 1262, 452, 1338)]:
    d.rounded_rectangle(box, radius=24, fill=255)
mask = ndimage.binary_dilation(np.asarray(mask_img) > 0, iterations=6)
DY = 330  # 往下 330px 是一段没有东西的泥路
ys, xs = np.where(mask)
y0, y1, x0, x1 = ys.min() - 16, ys.max() + 17, xs.min() - 16, xs.max() + 17
tgt = im[y0:y1, x0:x1]
srcp = im[y0 + DY:y1 + DY, x0:x1].copy()
m = mask[y0:y1, x0:x1]
ring = ndimage.binary_dilation(m, iterations=14) & ~m
srcp += tgt[ring].mean(0) - srcp[ring].mean(0)
w = ndimage.gaussian_filter(m.astype(float), 5)[..., None]
w = np.clip(w * 1.4, 0, 1)
im[y0:y1, x0:x1] = tgt * (1 - w) + srcp * w

# ---- 2) 只要下半段：树干 + 小路 + 草地，缩到 750 宽 ----
TOP = 640
crop = Image.fromarray(np.clip(im[TOP:], 0, 255).astype(np.uint8))
W = 750
H = round(crop.height * W / crop.width)
small = crop.resize((W, H), Image.LANCZOS)
if len(sys.argv) > 3:
    small.save(sys.argv[3])


# ---- 3) 手绘风：Kuwahara 滤镜（油画 / 水彩感，保留树干、路边这些边缘） ----
def kuwahara(a, r):
    """r 为偶数；每个像素取左上 / 右上 / 左下 / 右下四个 (r+1)² 象限里方差最小那块的均值"""
    out = np.zeros_like(a)
    best = np.full(a.shape[:2], np.inf)
    lum = a @ np.array([0.299, 0.587, 0.114])
    k = r + 1
    h = r // 2
    mean = np.stack([ndimage.uniform_filter(a[..., c], k, mode="nearest") for c in range(3)], -1)
    lm = ndimage.uniform_filter(lum, k, mode="nearest")
    var = ndimage.uniform_filter(lum * lum, k, mode="nearest") - lm * lm
    for dy in (-h, h):
        for dx in (-h, h):
            v = np.roll(var, (-dy, -dx), (0, 1))
            mm = np.roll(mean, (-dy, -dx), (0, 1))
            pick = v < best
            best[pick] = v[pick]
            out[pick] = mm[pick]
    return out


a = np.pad(np.asarray(small, dtype=np.float64), ((8, 8), (8, 8), (0, 0)), mode='reflect')  # 防止滤镜在边缘卷绕出黑线
a = kuwahara(a, 4)
a = kuwahara(a, 4)[8:-8, 8:-8]
a = np.stack([ndimage.gaussian_filter(a[..., c], 0.7) for c in range(3)], -1)
# ---- 4) 往小屋配色靠：提亮、绿色更鲜一点、整体偏暖，叠一层纸色 ----
gray = (a @ np.array([0.299, 0.587, 0.114]))[..., None]
a = gray + (a - gray) * 1.18
a = 255 * (np.clip(a, 0, 255) / 255) ** 0.8
a[..., 0] *= 1.03
a[..., 2] *= 0.96
paper = np.array([255, 250, 240], dtype=np.float64)
a = a * 0.86 + paper * 0.14
result = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
result.save(out, "JPEG", quality=80, optimize=True, progressive=True)
print(result.size)
