"""截图后处理：猫卡裁掉黑边；图鉴长图裁到内容底部。用法：python crop.py <build/shots 目录>"""
import glob
import os
import sys

import numpy as np
from PIL import Image

shots = sys.argv[1]

# 猫卡：黑底，裁到卡片边缘
for f in glob.glob(os.path.join(shots, 'name-*.png')):
    a = np.asarray(Image.open(f).convert('RGB')).astype(int)
    mask = a.max(axis=2) > 18
    ys, xs = np.where(mask)
    if len(ys):
        Image.open(f).crop((max(0, xs.min() - 4), max(0, ys.min() - 4), min(a.shape[1], xs.max() + 5), min(a.shape[0], ys.max() + 5))).save(f)

# 图鉴长图：页面底色是带点点的米白，按「一行里有多少像素明显不是底色」找内容的最后一行
f = os.path.join(shots, 'album-tall.png')
if os.path.exists(f):
    a = np.asarray(Image.open(f).convert('RGB')).astype(int)
    diff = np.abs(a - np.array([251, 247, 240])).sum(axis=2) > 30
    rows = np.where(diff.mean(axis=1) > 0.25)[0]
    if len(rows):
        bottom = min(a.shape[0], int(rows.max()) + 60)
        Image.open(f).crop((0, 0, a.shape[1], max(bottom, 1624))).save(f)
print('crop ok')
