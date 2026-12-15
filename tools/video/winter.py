"""「现在」的画面：把 P 掉猫的照片做成「冬雾」（去色、偏冷、罩一层雾）；另外做小花的手机相册。
回忆是有颜色的照片，现在是褪了色的冬雾：猫走了，颜色也跟着走了。

用法：python tools/video/winter.py      （先运行 decat.py 生成 build/empty/ 里的空镜）
结果放在 video-drafts/空镜/
"""
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
EMPTY = os.path.join(HERE, 'build', 'empty')
OUT = os.path.join(REPO, 'video-drafts', '空镜')
rng = np.random.default_rng(11)


def load(path):
    return np.asarray(ImageOps.exif_transpose(Image.open(path)).convert('RGB'), dtype=np.float64)


def crop916(a, cx=0.5, cy=0.5, box=None):
    """裁成 9:16 竖图；box=(x0, y0, x1, y1) 时先裁这一块"""
    if box:
        a = a[box[1]:box[3], box[0]:box[2]]
    h, w = a.shape[:2]
    if w / h > 9 / 16:
        nw = int(h * 9 / 16)
        x0 = int(min(max(cx * w - nw / 2, 0), w - nw))
        return a[:, x0:x0 + nw]
    nh = int(w * 16 / 9)
    y0 = int(min(max(cy * h - nh / 2, 0), h - nh))
    return a[y0:y0 + nh]


def sketch(a, out_w=1080):
    """冬雾：去色、偏冷，罩一层上浓下淡的雾，只留一丝原来的颜色（比铅笔素描干净）"""
    up = out_w / a.shape[1]  # 原图越小，先抹掉越多的噪点
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    im = im.resize((out_w, round(im.height * out_w / im.width)), Image.LANCZOS)
    a = np.asarray(im, dtype=np.float64)
    g = ndimage.gaussian_filter(a @ np.array([0.299, 0.587, 0.114]), max(1.2, up * 0.9))
    fog = np.linspace(0.55, 0.2, a.shape[0])[:, None]
    rgb = (g * (1 - fog) + 235 * fog)[..., None] * np.array([0.88, 0.94, 1.04]) + (a - a.mean(axis=2, keepdims=True)) * 0.08
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


def phone_album(files):
    """小花的手机相册：三列方格，底下写「N 张照片」，一眼看出没几张"""
    W = 750
    font = lambda n, bold=False: ImageFont.truetype('C:/Windows/Fonts/msyhbd.ttc' if bold else 'C:/Windows/Fonts/msyh.ttc', n)
    cell, gap = 248, 3
    rows = (len(files) + 2) // 3
    top = 300
    H = max(1900, top + rows * (cell + gap) + 260)
    img = Image.new('RGB', (W, H), (255, 255, 255))
    d = ImageDraw.Draw(img)
    d.text((36, 120), '小花', font=font(64, True), fill=(20, 20, 20))
    d.text((38, 210), f'{len(files)} 张照片 · 1 个月', font=font(30), fill=(140, 140, 140))
    for i, f in enumerate(files):
        im = ImageOps.exif_transpose(Image.open(os.path.join(REPO, 'video-drafts', 'Cats', f))).convert('RGB')
        im = ImageOps.fit(im, (cell, cell), Image.LANCZOS)
        img.paste(im, ((i % 3) * (cell + gap), top + (i // 3) * (cell + gap)))
    y = top + rows * (cell + gap) + 80
    t = f'{len(files)} 张照片'
    w = d.textlength(t, font=font(32, True))
    d.text(((W - w) / 2, y), t, font=font(32, True), fill=(40, 40, 40))
    t2 = '没有更多了'
    w2 = d.textlength(t2, font=font(28))
    d.text(((W - w2) / 2, y + 56), t2, font=font(28), fill=(160, 160, 160))
    return img


os.makedirs(OUT, exist_ok=True)
jobs = [
    ('冬天_后山.jpg', crop916(load(os.path.join(REPO, 'video-drafts', '空镜', '开场最后一帧_去掉猫.png')))),
    ('冬天_后山2.jpg', crop916(load(os.path.join(REPO, 'video-drafts', '空镜', '老照片_去掉猫.png')))),
    ('冬天_台阶.jpg', crop916(load(os.path.join(EMPTY, 'steps.png')), box=(200, 0, 1280, 1707))),
    ('冬天_饭盆.jpg', crop916(load(os.path.join(EMPTY, 'bowl.png')), box=(0, 420, 714, 1269), cx=0.42)),
]
for name, a in jobs:
    sketch(a).save(os.path.join(OUT, name), quality=90)
    print('  冬雾 →', name)
g = load(os.path.join(EMPTY, 'grave.png'))
Image.fromarray(g.astype(np.uint8)).save(os.path.join(OUT, '埋小花的地方.jpg'), quality=90)
print('  → 埋小花的地方.jpg')
XH = ['午睡的小花.jpg', '小花休息.jpg', '开心的小花.jpg', '小花看你.jpg', '小花的美照.JPG', '小花开心的吃猫条.png', '小花开心的吃猫条2.jpg',
      '小花开心的吃猫条3.png', '小花和小白变成了好朋友.jpg', '小花困了.jpg', '小花在树上玩.png', '小花藏起来了.jpg', '小花踩着饭盆吃饭.png',
      '小花踩着饭盆吃饭2.png', '小白小黑和小花在吃饭.jpg']
phone_album(XH).save(os.path.join(OUT, '手机相册_小花.png'))
print('  → 手机相册_小花.png')
