"""
常驻 rembg 抠图服务（替代 `rembg s` 7000 + Node 代理 7001 两层）

为什么更快：
  1. 模型 session 启动时加载一次并常驻（`rembg s` 每个请求都会 new_session 重新加载 ONNX）
  2. 启动即预热，第一张图不再额外慢
  3. 主区域清理 + 白边在这里用 numpy/scipy 做，小程序端不再跑 canvas 逐像素
  4. 少一跳 HTTP：小程序直接打这里

依赖：
  CPU：pip install "rembg[cpu]" pillow numpy scipy
  GPU（推荐，RTX + 驱动 CUDA≤12.7）：
    pip install "onnxruntime-gpu[cuda,cudnn]==1.26.0" pillow numpy scipy rembg
    # 1.27+ 默认 CUDA 13，需更新驱动；本机用 1.26 + cu12 即可
  也可用：scripts/start-rembg-cpu.bat / scripts/start-rembg-gpu.bat
  环境变量：REMBG_DEVICE、REMBG_MODEL、REMBG_TOKEN、CAT_REID_MODEL

用法：
  python scripts/rembg-server.py --device cpu        # 强制 CPU
  python scripts/rembg-server.py --device gpu        # 强制 GPU（优先 CUDA，其次 DirectML）
  python scripts/rembg-server.py --device auto       # 有 GPU EP 用 GPU，否则 CPU（默认）

接口：
  GET  /health
  POST /api/remove?model=u2net&border=1&alpha=0
       body：multipart（字段 file）或原始图片字节
       返回：JSON {ok, mime, imageBase64, bordered, upstreamMs, timing}
             请求头 Accept: image/png（且不含 json）时直接返回 PNG 字节（兼容云函数 provider）
"""
import argparse
import base64
import io
import json
import os
import sys
import threading
import time
from email.parser import BytesParser
from email.policy import default as email_policy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import numpy as np
from PIL import Image, ImageFilter
from rembg import new_session, remove
from rembg.sessions import sessions_names
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cat_stylize import stylize  # noqa: E402  小屋画风化（方案 A）

# Windows 控制台默认 cp1252，打印中文会直接抛 UnicodeEncodeError
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:  # noqa: BLE001
        pass

# 旧配置里写的名字 → 当前 rembg 实际存在的模型（u2net_animal 在 rembg 2.x 里并不存在）
MODEL_ALIASES = {"u2net_animal": "u2net"}
# 只放行本机 rembg 真正支持、且适合猫贴纸的模型（大模型如 birefnet/sam 太慢，不开放）
ALLOWED_MODELS = {"u2net", "u2netp", "isnet-general-use", "silueta", "bria-rmbg", "birefnet-general-lite"} & set(sessions_names)


def resolve_model(name):
    name = MODEL_ALIASES.get(name, name)
    return name if name in ALLOWED_MODELS else None


def _prepend_nvidia_bin_path():
    """Windows：把 site-packages/nvidia/*/bin 提前进 PATH，否则 cuDNN 子库加载失败会静默回退 CPU。"""
    try:
        import site
        from pathlib import Path

        roots = []
        try:
            roots.extend(site.getsitepackages())
        except Exception:  # noqa: BLE001
            pass
        try:
            u = site.getusersitepackages()
            if u:
                roots.append(u)
        except Exception:  # noqa: BLE001
            pass
        bins = []
        for root in roots:
            nvidia = Path(root) / "nvidia"
            if not nvidia.is_dir():
                continue
            for child in nvidia.iterdir():
                b = child / "bin"
                if b.is_dir():
                    bins.append(str(b))
        if not bins:
            return
        path = os.environ.get("PATH", "")
        parts = [p for p in path.split(os.pathsep) if p]
        merged = bins + [p for p in parts if p not in bins]
        os.environ["PATH"] = os.pathsep.join(merged)
        print(f"[rembg-server] PATH += nvidia bins ({len(bins)})", flush=True)
    except Exception as e:  # noqa: BLE001
        print(f"[rembg-server] nvidia PATH skip: {e}", flush=True)


def preload_cuda_dlls():
    """把 pip 装的 nvidia-cuda/cudnn DLL 预加载进进程（Windows 必需，否则常看不到 CUDA EP）。"""
    _prepend_nvidia_bin_path()
    try:
        import onnxruntime as ort

        if not hasattr(ort, "preload_dlls"):
            return
        # directory="" → 从 site-packages/nvidia 加载
        ort.preload_dlls(cuda=True, cudnn=True, msvc=True, directory="")
        print("[rembg-server] preload_dlls(cuda/cudnn) ok", flush=True)
    except Exception as e:  # noqa: BLE001
        print(f"[rembg-server] preload_dlls skip: {e}", flush=True)


def available_ort_providers():
    try:
        import onnxruntime as ort

        return list(ort.get_available_providers())
    except Exception:  # noqa: BLE001
        return ["CPUExecutionProvider"]


def resolve_device(raw):
    name = str(raw or "auto").strip().lower()
    if name in ("cpu", "gpu", "auto"):
        return name
    return "auto"


def resolve_providers(device):
    """按 --device / REMBG_DEVICE 选择 ONNX providers。gpu 不可用时回退 cpu 并打印警告。

    优先 CUDA（onnxruntime-gpu），其次 ROCm，再次 DirectML（onnxruntime-directml）。
    """
    device = resolve_device(device)
    available = available_ort_providers()
    has_cuda = "CUDAExecutionProvider" in available
    has_rocm = "ROCMExecutionProvider" in available
    has_dml = "DmlExecutionProvider" in available

    def gpu_providers():
        if has_cuda:
            return ["CUDAExecutionProvider", "CPUExecutionProvider"]
        if has_rocm:
            return ["ROCMExecutionProvider", "CPUExecutionProvider"]
        if has_dml:
            return ["DmlExecutionProvider", "CPUExecutionProvider"]
        return None

    if device == "cpu":
        return "cpu", ["CPUExecutionProvider"], available
    if device == "gpu":
        providers = gpu_providers()
        if providers:
            return "gpu", providers, available
        print(
            "[rembg-server] 警告：请求 GPU，但当前无 CUDA/ROCm/DirectML。\n"
            "  CUDA：pip install \"onnxruntime-gpu[cuda,cudnn]==1.26.0\"\n"
            "  或 DirectML：pip install onnxruntime-directml\n"
            "本次回退 CPU。",
            flush=True,
        )
        return "cpu", ["CPUExecutionProvider"], available
    # auto
    providers = gpu_providers()
    if providers:
        return "gpu", providers, available
    return "cpu", ["CPUExecutionProvider"], available


DEFAULT_MODEL = resolve_model(os.environ.get("REMBG_MODEL", "u2net")) or "u2net"
TOKEN = os.environ.get("REMBG_TOKEN", "")
REID_MODEL = os.environ.get("CAT_REID_MODEL", "")
MAX_SIDE = 640  # 与小程序上传尺寸一致；模型内部本来就缩到 320
MAX_BODY = 12 * 1024 * 1024
DEBUG_DIR = None  # --debug 时为 Path
# 快模型没把握时自动改用的精细模型；设 REMBG_FALLBACK= （空）可关闭
FALLBACK_MODEL = os.environ.get("REMBG_FALLBACK", "birefnet-general-lite")
# 0.25 会漏掉白猫/浅底：u2netp 常给出「实体很多但身体烂」的自信错掩码（faint≈0.1~0.2）
FALLBACK_RATIO = float(os.environ.get("REMBG_FALLBACK_RATIO", "0.12"))
# 运行时由 main() 写入：cpu|gpu + providers 列表
DEVICE = "cpu"
PROVIDERS = ["CPUExecutionProvider"]
AVAILABLE_PROVIDERS = available_ort_providers()
# DirectML 上精修大模型容易 OOM（8007000E），仅 DML 时强制 CPU；CUDA 上精修走 GPU
HEAVY_DML_CPU_MODELS = {"birefnet-general-lite", "bria-rmbg", "isnet-general-use"}

# 白边参数：与 miniprogram/utils/cat-sticker.js 对齐（那边在 480 边长上 3~8px）
STROKE_RATIO = 0.012
MIN_STROKE = 3
MAX_STROKE = 11

_sessions = {}
_reid_session = None
_session_lock = threading.Lock()
# ONNX 本身多线程吃满 CPU，并发推理只会互相拖慢 → 串行
_infer_lock = threading.Lock()

# 排队上限：推理是串行的，排太长的请求等到云函数超时也白算，不如直接回 503 让云函数换兜底。
# 后台精修（prio=low）只能占一半名额，高峰时先保证「拍完能出贴纸」。
MAX_PENDING = max(1, int(os.environ.get("REMBG_MAX_PENDING", "6")))
_pending = 0
_pending_lock = threading.Lock()


def try_admit(low_priority=False):
    global _pending
    cap = max(1, MAX_PENDING // 2) if low_priority else MAX_PENDING
    with _pending_lock:
        if _pending >= cap:
            return False
        _pending += 1
        return True


def release_slot():
    global _pending
    with _pending_lock:
        _pending = max(0, _pending - 1)


def safe_err(exc):
    """ORT/DirectML 异常信息常含本地编码字节，避免 str(e)/JSON 再炸一次。"""
    try:
        text = str(exc)
    except Exception:  # noqa: BLE001
        try:
            text = repr(exc)
        except Exception:  # noqa: BLE001
            text = type(exc).__name__
    if isinstance(text, bytes):
        text = text.decode("utf-8", "replace")
    return text.encode("utf-8", "replace").decode("utf-8")


def providers_for_model(model):
    primary = list(PROVIDERS) if PROVIDERS else ["CPUExecutionProvider"]
    if (
        model in HEAVY_DML_CPU_MODELS
        and primary
        and primary[0] == "DmlExecutionProvider"
    ):
        return ["CPUExecutionProvider"]
    return primary


def get_session(model):
    with _session_lock:
        sess = _sessions.get(model)
        if sess is None:
            t = time.time()
            providers = providers_for_model(model)
            device_tag = "cpu" if providers == ["CPUExecutionProvider"] else DEVICE
            sess = new_session(model, providers=providers)
            _sessions[model] = sess
            used = []
            try:
                used = list(sess.inner_session.get_providers())
            except Exception:  # noqa: BLE001
                used = providers
            print(
                f"[rembg-server] loaded {model} in {int((time.time() - t) * 1000)}ms"
                f" device={device_tag} providers={used}",
                flush=True,
            )
        return sess


def get_reid_session():
    global _reid_session
    with _session_lock:
        if _reid_session is None:
            from onnxruntime import InferenceSession

            _reid_session = InferenceSession(REID_MODEL, providers=list(PROVIDERS))
        return _reid_session


def embed_photo(raw):
    img = load_image(raw).resize((224, 224), Image.BICUBIC)
    pixels = np.asarray(img, dtype=np.float32) / 255
    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
    tensor = ((pixels - mean) / std).transpose(2, 0, 1)[None]
    session = get_reid_session()
    with _infer_lock:
        outputs = session.run(None, {session.get_inputs()[0].name: tensor})
    for output in outputs:
        if output.shape == (1, 384):
            vector = output[0]
        elif output.ndim == 3 and output.shape[0] == 1 and output.shape[2] == 384:
            vector = output[0, 0]
        else:
            continue
        peak = np.max(np.abs(vector))
        if np.isfinite(peak) and peak > 0:
            quantized = np.rint(vector / peak * 127).astype(np.int8)
            return base64.b64encode(quantized.tobytes()).decode("ascii")
    raise ValueError("expected 384-dimensional DINOv2 features")


def load_image(raw):
    img = Image.open(io.BytesIO(raw))
    img.load()
    img = img.convert("RGB")
    w, h = img.size
    scale = min(1.0, MAX_SIDE / max(w, h))
    if scale < 1.0:
        img = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.BILINEAR)
    return img


SOLID_ALPHA = 128  # 实体阈值，与 scripts/cat-sticker.py 一致
EDGE_BAND = 6  # 白猫毛边更软，多留一圈半透明
# 连通前先膨胀，把被模型撕开的头/身/腿重新粘成一只猫
BRIDGE_ITERS = 5
# 最大块已占全部实体的这么多 → 猫没被撕碎，不桥接（免得把旁边的手、别的猫粘进来）
BRIDGE_SKIP_SHARE = 0.85
# 补洞：这么小的洞直接补（眼睛反光、胡须缝）
HOLE_SMALL_SHARE = 0.004
# 再大一点（白猫身上被判半透明的肤色斑）：洞里原本有一定 alpha 才补；
# 腿间、尾巴圈这类背景空隙 alpha≈0，保留镂空
HOLE_SOFT_SHARE = 0.015
HOLE_SOFT_MIN_ALPHA = 24


def keep_main_region(rgba):
    """
    只留主区域：在「实体」(alpha>=128) 上找最大连通块；若它贴底又矮，改选上方次大块（脸）。
    返回 (清理后的 rgba, solid)。solid 只含主区域实体，用来生成白边；
    实体外只保留紧贴它的一圈半透明毛边，更远的低 alpha 残影（背景没抠干净的部分）清零。
    """
    alpha = rgba[..., 3]
    solid0 = alpha >= SOLID_ALPHA
    if not solid0.any():
        return None
    # 先桥接近邻碎片再连通，避免白猫身体被拆成多块后只剩最大块。
    # 但最大块已占绝大部分时说明没撕碎，直接用原连通域，别把旁边的东西粘进来
    labels, count = ndimage.label(solid0)
    if count > 1:
        plain_areas = ndimage.sum(np.ones_like(alpha, dtype=np.int32), labels, np.arange(1, count + 1))
        if plain_areas.max() < solid0.sum() * BRIDGE_SKIP_SHARE:
            labels, count = ndimage.label(ndimage.binary_dilation(solid0, iterations=BRIDGE_ITERS))
    if count < 1:
        return None
    ids = np.arange(1, count + 1)
    areas = ndimage.sum(np.ones_like(alpha, dtype=np.int32), labels, ids)
    boxes = ndimage.find_objects(labels)
    h = alpha.shape[0]
    main = int(np.argmax(areas))
    ys = boxes[main][0]
    main_h = ys.stop - ys.start
    if ys.start > h * 0.55 and main_h < h * 0.35:
        main_cy = (ys.start + ys.stop) / 2
        alt = -1
        for i in range(count):
            if i == main:
                continue
            b = boxes[i][0]
            if (b.start + b.stop) / 2 >= main_cy:
                continue
            if alt < 0 or areas[i] > areas[alt]:
                alt = i
        if alt >= 0 and areas[alt] >= areas[main] * 0.35:
            main = alt
    solid = solid0 & (labels == (main + 1))
    if not solid.any():
        solid = solid0
    # 填主体内部洞：很小的直接补；稍大的只补「模型半信半疑」的（白猫肤色斑），背景空隙保留
    holes = ndimage.binary_fill_holes(solid) & ~solid
    if holes.any():
        hl, hn = ndimage.label(holes)
        hids = np.arange(1, hn + 1)
        hareas = ndimage.sum(np.ones_like(hl, dtype=np.int32), hl, hids)
        halpha = ndimage.mean(alpha.astype(np.float32), hl, hids)
        total = solid.sum()
        fill = (hareas < max(16, total * HOLE_SMALL_SHARE)) | (
            (hareas < max(48, total * HOLE_SOFT_SHARE)) & (halpha >= HOLE_SOFT_MIN_ALPHA)
        )
        solid = solid | np.isin(hl, hids[fill])
    soft = ndimage.binary_dilation(solid, iterations=EDGE_BAND) & (alpha > 8)
    out = rgba.copy()
    out[~(solid | soft)] = 0
    return out, solid


def add_white_border(rgba, solid):
    ys, xs = np.where(solid)
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    # 把毛边带一起裁进来，白边下面才有柔和过渡
    y0, x0 = max(0, y0 - EDGE_BAND), max(0, x0 - EDGE_BAND)
    y1, x1 = min(rgba.shape[0], y1 + EDGE_BAND), min(rgba.shape[1], x1 + EDGE_BAND)
    cat = rgba[y0:y1, x0:x1]
    hard = solid[y0:y1, x0:x1]
    h, w = hard.shape
    r = int(min(MAX_STROKE, max(MIN_STROKE, round(min(h, w) * STROKE_RATIO))))
    pad = r + 3

    hard_pad = np.zeros((h + pad * 2, w + pad * 2), dtype=bool)
    hard_pad[pad : pad + h, pad : pad + w] = hard
    yy, xx = np.ogrid[-r : r + 1, -r : r + 1]
    disk = xx * xx + yy * yy <= r * r
    dilated = ndimage.binary_dilation(hard_pad, structure=disk)
    stroke = Image.fromarray(dilated.astype(np.uint8) * 255, "L").filter(ImageFilter.GaussianBlur(0.6))
    sa = np.asarray(stroke, dtype=np.float32) / 255.0

    oh, ow = sa.shape
    cat_rgb = np.zeros((oh, ow, 3), dtype=np.float32)
    ca = np.zeros((oh, ow), dtype=np.float32)
    cat_rgb[pad : pad + h, pad : pad + w] = cat[..., :3]
    # 只把「实体」内部 alpha 抬到不透明（补模型留下的小透洞）；
    # 实体外的半透明毛边保持原 alpha，叠在白边上自然过渡，不会把背景残影变成实心
    ca[pad : pad + h, pad : pad + w] = np.where(hard, 255, cat[..., 3]) / 255.0

    out_a = ca + sa * (1.0 - ca)
    out_rgb = cat_rgb * ca[..., None] + 255.0 * sa[..., None] * (1.0 - ca[..., None])
    safe_a = np.where(out_a > 0, out_a, 1.0)
    out_rgb = out_rgb / safe_a[..., None]  # 存为非预乘 RGBA
    result = np.dstack([np.clip(out_rgb, 0, 255), np.clip(out_a * 255.0, 0, 255)]).astype(np.uint8)
    img = Image.fromarray(result, "RGBA")
    bbox = img.getbbox()
    return img.crop(bbox) if bbox else img


def run_model(img, model, alpha_matting):
    sess = get_session(model)
    with _infer_lock:
        return remove(
            img,
            session=sess,
            alpha_matting=alpha_matting,
            alpha_matting_foreground_threshold=200,
            alpha_matting_background_threshold=15,
            alpha_matting_erode_size=4,
        )


def faint_ratio(cut):
    """
    半透明像素占「前景」的比例 = 模型的没把握程度。
    实测：u2net 抠得好的图约 0.02~0.05；把猫身体判成半透明（只剩个头）的图约 0.6。
    """
    a = np.asarray(cut)[..., 3]
    solid = int((a >= SOLID_ALPHA).sum())
    faint = int(((a > 8) & (a < SOLID_ALPHA)).sum())
    return faint / max(1, solid + faint)


def mask_looks_bad(cut):
    """
    faint 之外的「自信但抠烂」启发式：白猫/浅底常见。
    - 实体占比过小/过大
    - 多块大连通域（身体被撕碎）
    - 外接框极端扁长（断成细条）
    """
    a = np.asarray(cut)[..., 3]
    h, w = a.shape
    solid = a >= SOLID_ALPHA
    solid_n = int(solid.sum())
    if solid_n < 1:
        return True
    cover = solid_n / float(h * w)
    if cover < 0.04 or cover > 0.88:
        return True
    labels, count = ndimage.label(solid)
    if count >= 2:
        areas = ndimage.sum(np.ones_like(a, dtype=np.int32), labels, np.arange(1, count + 1))
        big = int(np.sum(areas >= max(80, solid_n * 0.08)))
        if big >= 2:
            return True
    ys, xs = np.where(solid)
    bh = int(ys.max() - ys.min()) + 1
    bw = int(xs.max() - xs.min()) + 1
    aspect = bw / max(1, bh)
    if aspect > 2.8 or aspect < 0.35:
        return True
    return False


def process(raw, model, border, alpha_matting, allow_fallback=True, style=""):
    timing = []
    t0 = time.time()
    img = load_image(raw)
    timing.append(f"decode: {int((time.time() - t0) * 1000)}ms {img.size[0]}x{img.size[1]}")

    t1 = time.time()
    cut = run_model(img, model, alpha_matting)
    infer_ms = int((time.time() - t1) * 1000)
    ratio = faint_ratio(cut)
    bad = mask_looks_bad(cut) if (FALLBACK_MODEL and model != FALLBACK_MODEL) else False
    timing.append(f"rembg({model}): {infer_ms}ms faint={ratio:.2f} bad={int(bad)}")

    # 快模型没把握 / 掩码形态可疑 → 用 BiRefNet 重抠
    need_fb = bool(
        allow_fallback
        and FALLBACK_MODEL
        and model != FALLBACK_MODEL
        and (ratio > FALLBACK_RATIO or bad)
    )
    if need_fb:
        t_fb = time.time()
        cut = run_model(img, FALLBACK_MODEL, False)
        fb_ms = int((time.time() - t_fb) * 1000)
        infer_ms += fb_ms
        model = FALLBACK_MODEL
        timing.append(f"fallback({FALLBACK_MODEL}): {fb_ms}ms faint={faint_ratio(cut):.2f}")

    t2 = time.time()
    rgba = np.asarray(cut.convert("RGBA"))
    bordered = False
    out_img = cut
    if style == "doodle":
        # 小屋画风：扁平填色 + 暖墨描边（自带描边，调用方不用再加白边）
        kept = keep_main_region(rgba)
        out_img = stylize(kept[0] if kept is not None else rgba)
        bordered = True
        timing.append("style: doodle")
    elif border:
        kept = keep_main_region(rgba)
        if kept is not None:
            out_img = add_white_border(*kept)
            bordered = True
    buf = io.BytesIO()
    # compress_level=1：PNG 压缩最耗时的那部分几乎省掉，体积只略大
    out_img.save(buf, "PNG", compress_level=1)
    timing.append(f"border+encode: {int((time.time() - t2) * 1000)}ms")
    if DEBUG_DIR:
        # 调试：留存 输入 / rembg 原始透明图 / 最终贴纸，方便对照边缘问题
        stem = DEBUG_DIR / f"{int(time.time() * 1000)}_{model}"
        img.save(f"{stem}_in.jpg", quality=92)
        cut.save(f"{stem}_raw.png")
        out_img.save(f"{stem}_out.png")
    # uncertain：建议客户端后台精修。异步路径（fallback=0）对快模型一律建议精修
    #（白猫浅底常「faint 低但身体烂」）；同步路径仍按 faint/形态启发。
    if model != FALLBACK_MODEL and FALLBACK_MODEL:
        uncertain = (not allow_fallback) or ratio > FALLBACK_RATIO or bad
    else:
        uncertain = False
    return buf.getvalue(), bordered, infer_ms, timing, uncertain


def read_upload(handler):
    length = int(handler.headers.get("Content-Length") or 0)
    if length <= 0 or length > MAX_BODY:
        raise ValueError("bad body size")
    body = handler.rfile.read(length)
    ctype = handler.headers.get("Content-Type", "")
    if ctype.startswith("multipart/form-data"):
        msg = BytesParser(policy=email_policy).parsebytes(
            f"Content-Type: {ctype}\r\nMIME-Version: 1.0\r\n\r\n".encode() + body
        )
        for part in msg.iter_parts():
            if part.get_param("name", header="content-disposition") == "file":
                return part.get_payload(decode=True)
        raise ValueError("multipart 缺少 file 字段")
    return body


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        # 访问日志：确认小程序到底有没有连到这里（含 /health）
        print(f"[rembg-server] {self.client_address[0]} {fmt % args}", flush=True)

    def send_json(self, status, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(data)

    def authorized(self, qs):
        if not TOKEN:
            return True
        got = self.headers.get("X-Rembg-Token") or (qs.get("token") or [""])[0]
        return got == TOKEN

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/", "/health"):
            self.send_json(
                200,
                {
                    "ok": True,
                    "models": sorted(_sessions.keys()),
                    "default": DEFAULT_MODEL,
                    "device": DEVICE,
                    "providers": list(PROVIDERS),
                    "availableProviders": list(AVAILABLE_PROVIDERS),
                    # 未配 CAT_REID_MODEL 时 /api/embed 会 503；告诉客户端别请求、别为 embed 导出 JPEG
                    "embed": bool(REID_MODEL),
                    "pending": _pending,
                    "maxPending": MAX_PENDING,
                },
            )
            return
        self.send_json(404, {"ok": False, "message": "not found"})

    def do_embed(self):
        if not REID_MODEL:
            self.send_json(503, {"ok": False, "message": "cat embedding disabled"})
            return
        try:
            if not 0 < int(self.headers.get("Content-Length") or 0) <= 262500:
                raise ValueError("bad body size")
            raw = read_upload(self)
        except ValueError:
            self.send_json(400, {"ok": False, "message": "invalid image request"})
            return
        try:
            embedding = embed_photo(raw)
        except Exception as e:  # noqa: BLE001
            print("[rembg-server] embed fail", repr(e), flush=True)
            self.send_json(500, {"ok": False, "message": "cat embedding failed"})
            return
        self.send_json(200, {"ok": True, "embedding": embedding})

    def do_POST(self):
        u = urlparse(self.path)
        if u.path not in ("/api/remove", "/api/embed"):
            self.send_json(404, {"ok": False, "message": "not found"})
            return
        qs = parse_qs(u.query)
        if not self.authorized(qs):
            self.send_json(401, {"ok": False, "message": "bad token"})
            return
        low = (qs.get("prio") or [""])[0] == "low"
        if not try_admit(low_priority=low):
            self.send_busy()
            return
        try:
            if u.path == "/api/embed":
                self.do_embed()
            else:
                self.do_remove(qs)
        finally:
            release_slot()

    def send_busy(self):
        data = json.dumps({"ok": False, "busy": True, "message": "rembg busy"}).encode("utf-8")
        self.send_response(503)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Retry-After", "5")
        self.end_headers()
        self.wfile.write(data)

    def do_remove(self, qs):
        asked = (qs.get("model") or [DEFAULT_MODEL])[0]
        model = resolve_model(asked)
        if not model:
            self.send_json(400, {"ok": False, "message": f"unsupported model {asked}，可用：{sorted(ALLOWED_MODELS)}"})
            return
        border = (qs.get("border") or ["0"])[0] in ("1", "true")
        alpha = (qs.get("a") or qs.get("alpha") or ["0"])[0] in ("1", "true")
        allow_fallback = (qs.get("fallback") or ["1"])[0] not in ("0", "false")
        style = (qs.get("style") or [""])[0]
        started = time.time()
        try:
            raw = read_upload(self)
            png, bordered, infer_ms, timing, uncertain = process(raw, model, border, alpha, allow_fallback, style)
        except Exception as e:  # noqa: BLE001
            msg = safe_err(e) or "rembg fail"
            print("[rembg-server] fail", msg, flush=True)
            self.send_json(500, {"ok": False, "message": msg})
            return
        total = int((time.time() - started) * 1000)
        print(f"[rembg-server] {model} border={int(bordered)} {len(png)}B total={total}ms | " + " | ".join(timing), flush=True)

        accept = self.headers.get("Accept", "")
        if "image/png" in accept and "json" not in accept:
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(png)))
            self.send_header("X-Rembg-Bordered", "1" if bordered else "0")
            self.send_header("X-Rembg-Uncertain", "1" if uncertain else "0")
            self.end_headers()
            self.wfile.write(png)
            return
        self.send_json(
            200,
            {
                "ok": True,
                "mime": "image/png",
                "imageBase64": base64.b64encode(png).decode("ascii"),
                "bordered": bordered,
                "uncertain": uncertain,
                "refineModel": FALLBACK_MODEL if uncertain else "",
                "upstreamMs": total,
                "timing": timing,
            },
        )


def warmup(model):
    try:
        sess = get_session(model)
        sample = Path(__file__).with_name(".warmup.jpg")
        img = Image.open(sample).convert("RGB") if sample.exists() else Image.new("RGB", (320, 320), (200, 180, 160))
        t = time.time()
        remove(img, session=sess)
        print(f"[rembg-server] warmup {model} {int((time.time() - t) * 1000)}ms", flush=True)
    except Exception as e:  # noqa: BLE001
        print(f"[rembg-server] warmup {model} fail: {safe_err(e)}", flush=True)
        # DirectML OOM 时清掉坏 session，下次按 providers_for_model 重载
        with _session_lock:
            _sessions.pop(model, None)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=int(os.environ.get("REMBG_PORT", 7001)))
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument(
        "--device",
        default=os.environ.get("REMBG_DEVICE", "auto"),
        choices=["auto", "cpu", "gpu"],
        help="推理设备：cpu / gpu / auto（有 CUDA 用 GPU）。也可用环境变量 REMBG_DEVICE",
    )
    ap.add_argument("--debug", action="store_true", help="把每次的输入/原始抠图/贴纸存到 scripts/.rembg-out/")
    args = ap.parse_args()
    global DEBUG_DIR, DEVICE, PROVIDERS, AVAILABLE_PROVIDERS, FALLBACK_MODEL
    preload_cuda_dlls()
    DEVICE, PROVIDERS, AVAILABLE_PROVIDERS = resolve_providers(args.device)
    print(
        f"[rembg-server] device={DEVICE} providers={PROVIDERS} available={AVAILABLE_PROVIDERS}",
        flush=True,
    )
    if args.debug:
        DEBUG_DIR = Path(__file__).with_name(".rembg-out")
        DEBUG_DIR.mkdir(exist_ok=True)
        print(f"[rembg-server] debug dump → {DEBUG_DIR}", flush=True)
    model = resolve_model(args.model)
    if not model:
        raise SystemExit(f"不支持的模型 {args.model}，可用：{sorted(ALLOWED_MODELS)}")
    args.model = model
    if args.host not in ("127.0.0.1", "localhost") and not TOKEN:
        print("[rembg-server] 警告：对外监听但未设置 REMBG_TOKEN，任何人都能刷你的算力", flush=True)
    warmup(args.model)
    if FALLBACK_MODEL and FALLBACK_MODEL not in sessions_names:
        print(f"[rembg-server] 兜底模型 {FALLBACK_MODEL} 不存在，已关闭兜底", flush=True)
        FALLBACK_MODEL = ""
    if FALLBACK_MODEL and FALLBACK_MODEL != args.model:
        # 后台预加载 + 预热兜底模型，第一次兜底不用再等加载；不阻塞服务启动
        threading.Thread(target=warmup, args=(FALLBACK_MODEL,), daemon=True).start()
        print(f"[rembg-server] fallback={FALLBACK_MODEL} when faint>{FALLBACK_RATIO}", flush=True)
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(
        f"[rembg-server] http://{args.host}:{args.port}  model={args.model}  device={DEVICE}",
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
