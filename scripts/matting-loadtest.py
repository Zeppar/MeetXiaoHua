"""
抠图服务压测：推广前确认 rembg-server 扛得住多少人同时拍猫。

直接打 rembg-server（不经过云函数，不耗云开发额度）：

    python scripts/matting-loadtest.py --url http://你的服务器:7001 --token 你的REMBG_TOKEN \
        --image 一张猫的照片.jpg --users 10 --requests 60

--users     同时在拍猫的人数（并发数）
--requests  总共发多少张
--model     粗抠模型，和云函数 REMBG_MODEL 一样（默认 u2netp）

看结果：
- p95 要明显小于 25 秒（云函数给粗抠的等待时间），否则高峰时用户会看到「服务有点忙」
- 503（busy）是服务主动拒绝排太长的队，云函数会转给兜底厂商（MATTING_OVERFLOW_PROVIDER）
- 逐步加大 --users，找到 p95 开始飙升或 503 变多的点，就是这台机器的容量
"""
import argparse
import io
import statistics
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from PIL import Image


def load_jpeg(path):
    img = Image.open(path).convert("RGB")
    img.thumbnail((640, 640))  # 和小程序上传尺寸一致
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=90)
    return buf.getvalue()


def build_body(jpeg):
    boundary = "----mxhloadtest"
    head = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"cat.jpg\"\r\n"
        "Content-Type: image/jpeg\r\n\r\n"
    ).encode()
    return boundary, head + jpeg + f"\r\n--{boundary}--\r\n".encode()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--token", default="")
    ap.add_argument("--image", required=True)
    ap.add_argument("--users", type=int, default=5)
    ap.add_argument("--requests", type=int, default=30)
    ap.add_argument("--model", default="u2netp")
    ap.add_argument("--timeout", type=float, default=25)
    args = ap.parse_args()

    boundary, body = build_body(load_jpeg(args.image))
    endpoint = f"{args.url.rstrip('/')}/api/remove?model={args.model}&border=1&fallback=0"
    headers = {"Content-Type": f"multipart/form-data; boundary={boundary}", "Accept": "image/png"}
    if args.token:
        headers["X-Rembg-Token"] = args.token

    lock = threading.Lock()
    ok_ms, busy, timeout, errors = [], 0, 0, {}

    def one(_):
        nonlocal busy, timeout
        started = time.time()
        req = urllib.request.Request(endpoint, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=args.timeout) as res:
                res.read()
            with lock:
                ok_ms.append((time.time() - started) * 1000)
        except urllib.error.HTTPError as e:
            with lock:
                if e.code == 503:
                    busy += 1
                else:
                    errors[e.code] = errors.get(e.code, 0) + 1
        except Exception as e:  # noqa: BLE001
            with lock:
                if "timed out" in str(e):
                    timeout += 1
                else:
                    errors[type(e).__name__] = errors.get(type(e).__name__, 0) + 1

    t0 = time.time()
    with ThreadPoolExecutor(max_workers=args.users) as pool:
        list(pool.map(one, range(args.requests)))
    wall = time.time() - t0

    print(f"并发 {args.users}，共 {args.requests} 张，用时 {wall:.1f}s，吞吐 {len(ok_ms) / wall:.2f} 张/秒")
    print(f"成功 {len(ok_ms)}   忙(503) {busy}   超时(>{args.timeout:.0f}s) {timeout}   其他错误 {errors or 0}")
    if ok_ms:
        ok_ms.sort()
        p = lambda q: ok_ms[min(len(ok_ms) - 1, int(len(ok_ms) * q))]  # noqa: E731
        print(f"耗时 p50 {p(0.5):.0f}ms   p95 {p(0.95):.0f}ms   最慢 {ok_ms[-1]:.0f}ms   平均 {statistics.mean(ok_ms):.0f}ms")
        if p(0.95) > args.timeout * 1000 * 0.6:
            print("⚠ p95 接近云函数等待上限：高峰时会有用户等不到贴纸，考虑加机器或换 GPU")


if __name__ == "__main__":
    main()
