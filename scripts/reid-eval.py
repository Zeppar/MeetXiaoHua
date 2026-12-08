"""
熟面孔识别评测：用真实照片量一下「认得出同一只猫」和「不把别的猫认错」各有多准，
并给出 miniprogram/constants/reid.js 里 THRESHOLD 的建议值。

准备照片（建议 30~50 只猫，每只 3~5 张不同角度 / 不同天的照片）：

    reid-photos/
      小花/  1.jpg 2.jpg 3.jpg
      大橘/  a.jpg b.jpg
      ...

一个文件夹就是一只猫。照片可以是原图，也可以是抠好的贴纸 PNG。

运行（rembg-server.py 需配好 CAT_REID_MODEL 并在跑）：

    python scripts/reid-eval.py reid-photos --url http://127.0.0.1:7001 [--token 你的REMBG_TOKEN]

两种场景都会算：
  1. 再遇见：这张照片的猫在图鉴里 → 第一名是不是它（Top-1 / Top-3）
  2. 新猫：图鉴里没有它 → 有没有被误认成别的猫（误认率）
"""
import argparse
import base64
import io
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def to_jpeg(path):
    img = Image.open(path)
    if img.mode in ("RGBA", "LA"):
        bg = Image.new("RGB", img.size, (255, 255, 255))
        bg.paste(img, mask=img.getchannel("A"))
        img = bg
    img = img.convert("RGB")
    img.thumbnail((448, 448))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85)
    return buf.getvalue()


def embed(url, token, path):
    req = urllib.request.Request(
        url.rstrip("/") + "/api/embed",
        data=to_jpeg(path),
        headers={"Content-Type": "image/jpeg", **({"X-Rembg-Token": token} if token else {})},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as res:
        import json

        body = json.loads(res.read().decode("utf-8"))
    vec = np.frombuffer(base64.b64decode(body["embedding"]), dtype=np.int8).astype(np.float32)
    return vec / (np.linalg.norm(vec) or 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("--url", default="http://127.0.0.1:7001")
    ap.add_argument("--token", default="")
    ap.add_argument("--max-false", type=float, default=0.05, help="能接受的新猫误认率，默认 5%%")
    args = ap.parse_args()

    root = Path(args.folder)
    cats = {}
    for d in sorted(p for p in root.iterdir() if p.is_dir()):
        files = sorted(f for f in d.iterdir() if f.suffix.lower() in EXTS)
        if files:
            cats[d.name] = files
    if len(cats) < 2:
        sys.exit("至少要两只猫的照片")

    items = []
    for name, files in cats.items():
        for f in files:
            try:
                items.append((name, embed(args.url, args.token, f)))
            except Exception as e:  # noqa: BLE001
                print(f"跳过 {f}: {e}")
    names = np.array([n for n, _ in items])
    vecs = np.stack([v for _, v in items])
    sims = vecs @ vecs.T
    print(f"{len(cats)} 只猫，{len(items)} 张照片\n")

    # 场景 1：再遇见。图鉴里每只猫取和这张照片最像的一张（排除这张自己）
    top1 = top3 = queries = 0
    genuine = []
    for i in range(len(items)):
        best = {}
        for j in range(len(items)):
            if i == j:
                continue
            best[names[j]] = max(best.get(names[j], -1.0), float(sims[i, j]))
        if names[i] not in best:
            continue  # 这只猫只有一张照片，没法测再遇见
        queries += 1
        ranked = sorted(best.items(), key=lambda kv: -kv[1])
        order = [n for n, _ in ranked]
        top1 += order[0] == names[i]
        top3 += names[i] in order[:3]
        genuine.append((best[names[i]], order[0] == names[i]))

    # 场景 2：新猫。把这只猫整个从图鉴里拿掉，看最像的别的猫有多像
    impostor = []
    for i in range(len(items)):
        others = [float(sims[i, j]) for j in range(len(items)) if names[j] != names[i]]
        impostor.append(max(others))

    print(f"再遇见 Top-1：{top1 / max(queries, 1):.1%}   Top-3：{top3 / max(queries, 1):.1%}   （{queries} 次查询）\n")
    print("门槛   认出它（且排第一）   新猫被误认")
    rows = []
    for t in np.arange(0.70, 0.95, 0.02):
        hit = sum(1 for s, first in genuine if s >= t and first) / max(len(genuine), 1)
        false = sum(1 for s in impostor if s >= t) / max(len(impostor), 1)
        rows.append((t, hit, false))
        print(f"{t:.2f}   {hit:>8.1%}            {false:>8.1%}")

    ok = [r for r in rows if r[2] <= args.max_false]
    if ok:
        t, hit, false = max(ok, key=lambda r: r[1])
        print(f"\n建议 THRESHOLD = {t:.2f}（误认 {false:.1%}，认出 {hit:.1%}）")
        print(f"建议 NEAR_THRESHOLD ≈ {max(0.7, t - 0.06):.2f}，FAR_THRESHOLD ≈ {min(0.95, t + 0.06):.2f}")
        print("改在 miniprogram/constants/reid.js")
    else:
        print(f"\n所有门槛的误认率都高于 {args.max_false:.0%}：特征区分不开这些猫，先别靠特征自动认猫")


if __name__ == "__main__":
    main()
