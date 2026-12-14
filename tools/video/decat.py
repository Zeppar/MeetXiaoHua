"""把猫从照片里去掉，做「山空了」的空镜。
做法：手工圈出猫（多边形），在附近找一块纹理最接近的干净地面盖上去，按边缘一圈对齐颜色、羽化。
只用 Pillow / numpy / scipy，不调外部接口、不用模型。

用法：python tools/video/decat.py            处理下面 JOBS 里的全部
      python tools/video/decat.py v1-end      只处理一张
结果在 tools/video/build/empty/，同时出一张前后对比图 *_compare.jpg
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageOps
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(HERE, 'build', 'empty')

# 每张图：来源、要去掉的区域（多边形，原图像素坐标），以及从哪个方向找补丁（search：dx 范围、dy 范围）
JOBS = {
    # 开场「三只猫又在吃饭」最后一帧：去掉三只猫和它们压着的两个食盒、黑猫脚下的托盘，留下远处的黑碗和白碟
    'v1-end': {
        'src': 'tools/video/build/review/grab/三只猫又在吃饭_14.5.png',
        'regions': [
            [(358, 744), (392, 734), (480, 736), (502, 748), (550, 750), (552, 774), (504, 776), (484, 802), (450, 806), (402, 814), (352, 812), (344, 786)],
            [(286, 850), (308, 822), (346, 806), (384, 810), (390, 846), (384, 888), (346, 900), (300, 910), (282, 892)],
            [(182, 852), (208, 832), (252, 838), (292, 852), (344, 848), (350, 918), (306, 960), (258, 970), (202, 962), (190, 922), (180, 884)],
        ],
        'search': ((-260, 260), (-120, 330)),
    },
    # 小白常待的石台阶：去掉小白、你的手和小棍（镜 49b、49c）
    'steps': {
        'src': 'video-drafts/Cats/小白玩小棍2.jpg',
        'regions': [
            [(232, 760), (300, 712), (420, 735), (560, 715), (760, 765), (900, 722), (1040, 705), (1050, 760), (905, 835), (795, 865), (765, 935), (640, 968), (470, 968), (330, 962), (245, 925), (225, 850)],
            [(0, 585), (75, 598), (135, 700), (192, 760), (198, 885), (145, 968), (60, 972), (0, 955)],
            [(178, 786), (445, 866), (445, 900), (178, 836)],
        ],
        'search': ((-120, 260), (230, 460)),
    },
    # 饭盆：去掉正在偷吃的日本猫，留下饭盆和食盒（镜 50、57b）
    'bowl': {
        'src': 'video-drafts/Cats/老日本偷饭吃.png',
        'regions': [
            [(266, 690), (298, 636), (362, 616), (420, 598), (520, 596), (622, 586), (714, 612), (714, 762), (640, 748), (560, 742), (444, 738), (404, 792), (330, 804), (278, 772)],
        ],
        'search': ((-60, 60), (-400, -200)),
    },
    # 埋小花的地方：后山墙根，去掉墙头那只小白（镜 36）
    'grave': {
        'src': 'video-drafts/Cats/年轻的小白2.jpg',
        'regions': [
            [(1022, 600), (1060, 576), (1120, 580), (1150, 620), (1146, 690), (1090, 705), (1030, 690)],
        ],
        'search': ((-420, -140), (-50, 60)),
    },
    # 小屋背景用的那张老照片：同样去掉三只猫、食盒和玩具鱼
    'mountain': {
        'src': 'miniprogram/assets/art/mountain.jpg',
        'regions': [
            [(344, 1128), (424, 1128), (424, 1254), (344, 1254)],
            [(396, 1126), (572, 1126), (572, 1262), (396, 1262)],
            [(374, 1258), (456, 1258), (456, 1342), (374, 1342)],
            [(452, 1230), (542, 1230), (542, 1376), (452, 1376)],
            [(404, 1314), (582, 1314), (582, 1456), (404, 1456)],
        ],
        'search': ((-90, 90), (240, 430)),  # 只从正下方那段干净泥路取
    },
}


def load(path):
    return np.asarray(ImageOps.exif_transpose(Image.open(os.path.join(REPO, path))).convert('RGB'), dtype=np.float64)


def polymask(shape, polys):
    m = Image.new('L', (shape[1], shape[0]), 0)
    d = ImageDraw.Draw(m)
    for p in polys:
        d.polygon(p, fill=255)
    return np.asarray(m) > 0


def poisson(target, source, region):
    """无缝融合：区域里保留 source 的纹理（梯度），边界和 target 完全接上。region 是要改的像素。"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import spsolve
    idx = -np.ones(region.shape, int)
    ys, xs = np.where(region)
    idx[ys, xs] = np.arange(len(ys))
    n = len(ys)
    rows, cols, vals = [np.arange(n)], [np.arange(n)], [np.full(n, 4.0)]
    out = target.copy()
    b = np.zeros((n, 3))
    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        ny, nx = ys + dy, xs + dx
        b += source[ys, xs] - source[ny, nx]  # 来源的拉普拉斯
        inside = idx[ny, nx] >= 0
        rows.append(np.arange(n)[inside]); cols.append(idx[ny, nx][inside]); vals.append(np.full(inside.sum(), -1.0))
        b[~inside] += target[ny[~inside], nx[~inside]]  # 边界上用原图
    A = coo_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n)).tocsr()
    for c in range(3):
        out[ys, xs, c] = spsolve(A, b[:, c])
    return out


def fill(im, mask, search, step=4):
    """对每一块连通区域：在 search 范围里找一块整块干净的地面，边缘像、纹理粗细像、不带显眼的东西；再无缝融合进去。"""
    out = im.copy()
    H, W = mask.shape
    grow = ndimage.binary_dilation(mask, iterations=4)
    lab, n = ndimage.label(grow)
    forbid = ndimage.binary_dilation(mask, iterations=12)
    lum = im @ np.array([0.299, 0.587, 0.114])
    detail = np.abs(lum - ndimage.gaussian_filter(lum, 2))  # 纹理细节
    for k in range(1, n + 1):
        m = lab == k
        ys, xs = np.where(m)
        y0, y1, x0, x1 = max(1, ys.min() - 16), min(H - 1, ys.max() + 17), max(1, xs.min() - 16), min(W - 1, xs.max() + 17)
        mm = m[y0:y1, x0:x1]
        ring = ndimage.binary_dilation(mm, iterations=14) & ~mm
        tgt = im[y0:y1, x0:x1]
        t_det = detail[y0:y1, x0:x1][ring].mean()
        t_dev = np.percentile(np.abs(lum[y0:y1, x0:x1][ring] - lum[y0:y1, x0:x1][ring].mean()), 98)
        big = ndimage.binary_dilation(mm, iterations=14)
        best = None
        for dy in range(search[1][0], search[1][1] + 1, step):
            for dx in range(search[0][0], search[0][1] + 1, step):
                if abs(dx) < 40 and abs(dy) < 40:
                    continue
                sy, sx = y0 + dy, x0 + dx
                if sy < 1 or sx < 1 or sy + (y1 - y0) > H - 1 or sx + (x1 - x0) > W - 1:
                    continue
                if forbid[sy:sy + (y1 - y0), sx:sx + (x1 - x0)][big].any():
                    continue
                src = im[sy:sy + (y1 - y0), sx:sx + (x1 - x0)]
                sl = lum[sy:sy + (y1 - y0), sx:sx + (x1 - x0)]
                d = (src[ring] - src[ring].mean(0)) - (tgt[ring] - tgt[ring].mean(0))
                s_det = detail[sy:sy + (y1 - y0), sx:sx + (x1 - x0)][mm].mean()
                s_dev = np.percentile(np.abs(sl[mm] - sl[mm].mean()), 98)
                score = (d ** 2).mean() + 40 * (s_det - t_det) ** 2 + 2.0 * max(0, s_dev - t_dev * 1.15) ** 2
                if best is None or score < best[0]:
                    best = (score, dy, dx)
        _, dy, dx = best
        src_full = np.roll(np.roll(im, -dy, 0), -dx, 1)  # 让 src_full[y, x] = im[y+dy, x+dx]
        sub = poisson(im[y0 - 1:y1 + 1, x0 - 1:x1 + 1], src_full[y0 - 1:y1 + 1, x0 - 1:x1 + 1], np.pad(mm, 1))
        out[y0:y1, x0:x1][mm] = sub[1:-1, 1:-1][mm]
        print(f'  区域 {k}：从 ({dx:+d}, {dy:+d}) 取补丁')
    return out


def run(name):
    job = JOBS[name]
    im = load(job['src'])
    mask = polymask(im.shape, job['regions'])
    res = fill(im, mask, job.get('search'))
    os.makedirs(OUT, exist_ok=True)
    out = Image.fromarray(np.clip(res, 0, 255).astype(np.uint8))
    out.save(os.path.join(OUT, name + '.png'))
    a = Image.fromarray(im.astype(np.uint8))
    s = 600 / a.height
    a, b = a.resize((round(a.width * s), 600)), out.resize((round(a.width * s), 600))
    cmp = Image.new('RGB', (a.width * 2 + 10, 600), (30, 30, 30))
    cmp.paste(a, (0, 0))
    cmp.paste(b, (a.width + 10, 0))
    cmp.save(os.path.join(OUT, name + '_compare.jpg'), quality=85)
    print(name, '→', os.path.join(OUT, name + '.png'))


if __name__ == '__main__':
    for n in (sys.argv[1:] or JOBS):
        run(n)
